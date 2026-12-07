-- ============================================================================
-- Migration 005: Phase 2 Financial & Security Remediation
-- Addresses Confirmed Audit Findings #1 and #2:
--   1. HIGH — process_return_atomic:
--      * Enforces strict Option A cash-refund cap against actual paid cash
--        (eligible = GREATEST(0, paid_piasters - prior_cash_refunded)).
--      * Rejects cash_refund when invoice is unpaid or refund exceeds net paid.
--      * Distinguishes credit_to_account vs cash_refund when updating
--        invoices.remaining_piasters so cash refunds never erase collectible debt.
--      * Never marks an invoice status='returned' while remaining_piasters > 0.
--   2. MEDIUM — Least-privilege hardening for service_role:
--      * Revokes direct INSERT/UPDATE/DELETE/TRUNCATE from service_role on
--        authoritative financial, ledger, inventory, cash, delivery & audit tables.
--      * Removes delivery_status from direct service_role UPDATE on public.invoices
--        and enforces erp_ledger_writer ownership on delivery_status transitions.
--      * Adds write_audit_log_atomic() SECURITY DEFINER RPC replacement for
--        server audit logging while enforcing audit_logs immutability.
--      * Adds BEFORE TRUNCATE triggers and explicit TRUNCATE revocations.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Finding #1: Remediate public.process_return_atomic(...)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.process_return_atomic(
  p_actor_uid uuid,
  p_invoice_id text,
  p_items jsonb,
  p_refund_mode text,
  p_reason text,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing public.returns%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_inv_item public.invoice_items%ROWTYPE;
  v_unit public.product_units%ROWTYPE;
  v_prod public.products%ROWTYPE;
  v_item jsonb;
  v_return_id text;
  v_return_number text;
  v_qty integer;
  v_conv integer;
  v_ret_base_qty bigint;
  v_is_damaged boolean;
  v_restore_stock boolean;
  v_goods_total bigint;
  v_max_returnable_money bigint;
  v_prior_cash_refunded bigint := 0;
  v_prior_credit_returned bigint := 0;
  v_eligible_cash_refund bigint := 0;
  v_new_credit_returned bigint := 0;
  v_item_sub_share bigint;
  v_line_refund bigint;
  v_unit_refund bigint;
  v_total_refund bigint := 0;
  v_has_damaged boolean := false;
  v_has_restorable boolean := false;
  v_return_type text;
  v_prev_qty bigint;
  v_new_qty bigint;
  v_unreturned_count integer;
  v_auth_balance bigint;
  v_new_remaining bigint;
  v_new_inv_status text;
  v_ret_lines jsonb := '[]'::jsonb;
  v_ret_line jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT * INTO v_existing
  FROM public.returns
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'returnId', v_existing.id,
      'returnNumber', v_existing.return_number,
      'totalReturnPiasters', v_existing.total_return_piasters,
      'returnType', v_existing.return_type
    );
  END IF;

  PERFORM public.assert_inventory_owned_by_wholesale();

  IF p_refund_mode NOT IN ('credit_to_account', 'cash_refund') THEN
    RAISE EXCEPTION 'INVALID_REFUND_MODE';
  END IF;
  IF p_refund_mode = 'cash_refund' AND v_actor.role NOT IN ('OWNER', 'MANAGER', 'ACCOUNTANT') THEN
    RAISE EXCEPTION 'CASH_REFUND_APPROVAL_REQUIRED';
  END IF;
  IF COALESCE(trim(p_reason), '') = '' OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'INVALID_RETURN_INPUT';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND:%', p_invoice_id;
  END IF;
  IF v_invoice.status IN ('cancelled', 'returned') THEN
    RAISE EXCEPTION 'INVOICE_NOT_RETURNABLE:%', v_invoice.status;
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = v_invoice.customer_id FOR UPDATE;

  SELECT
    COALESCE(SUM(CASE WHEN refund_mode = 'cash_refund' THEN total_return_piasters ELSE 0 END), 0)::bigint,
    COALESCE(SUM(CASE WHEN refund_mode = 'credit_to_account' THEN total_return_piasters ELSE 0 END), 0)::bigint
  INTO v_prior_cash_refunded, v_prior_credit_returned
  FROM public.returns
  WHERE invoice_id = v_invoice.id;

  v_goods_total := GREATEST(0, v_invoice.total_piasters - v_invoice.delivery_fee_piasters);
  v_max_returnable_money := GREATEST(0, v_goods_total - v_invoice.returned_piasters);

  v_return_id := 'ret-' || gen_random_uuid()::text;
  v_return_number := 'RET-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.return_number_seq')::text, 6, '0');

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    SELECT * INTO v_inv_item
    FROM public.invoice_items
    WHERE id = (v_item->>'invoiceItemId') AND invoice_id = v_invoice.id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVOICE_ITEM_NOT_FOUND:%', (v_item->>'invoiceItemId');
    END IF;

    v_qty := (v_item->>'quantity')::integer;
    IF v_qty IS NULL OR v_qty < 1 THEN
      RAISE EXCEPTION 'INVALID_RETURN_QUANTITY';
    END IF;

    v_conv := 1;
    IF COALESCE(v_item->>'unitId', '') <> '' THEN
      SELECT * INTO v_unit
      FROM public.product_units
      WHERE id = (v_item->>'unitId') AND product_id = v_inv_item.product_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND';
      END IF;
      v_conv := v_unit.conversion_factor;
    ELSIF COALESCE((v_item->>'useInvoiceUnit')::boolean, false) = true THEN
      v_conv := v_inv_item.conversion_factor;
    END IF;

    v_ret_base_qty := v_qty::bigint * v_conv::bigint;
    IF (v_inv_item.returned_base_quantity + v_ret_base_qty) > v_inv_item.base_quantity THEN
      RAISE EXCEPTION 'RETURN_QUANTITY_EXCEEDS_PURCHASED';
    END IF;

    v_is_damaged := COALESCE((v_item->>'isDamaged')::boolean, false);
    v_restore_stock := NOT v_is_damaged;
    IF v_is_damaged THEN
      v_has_damaged := true;
    ELSE
      v_has_restorable := true;
    END IF;

    UPDATE public.invoice_items
    SET returned_base_quantity = returned_base_quantity + v_ret_base_qty
    WHERE id = v_inv_item.id;

    SELECT * INTO v_prod FROM public.products WHERE id = v_inv_item.product_id FOR UPDATE;
    IF v_prod.track_stock = true THEN
      v_prev_qty := v_prod.base_stock_quantity;
      IF v_restore_stock THEN
        v_new_qty := v_prev_qty + v_ret_base_qty;
        PERFORM public.erp_apply_product_stock_update(
          v_prod.id,
          v_new_qty,
          (v_new_qty > 0),
          NULL
        );

        INSERT INTO public.stock_movements (
          id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty,
          unit_cost_piasters, reference_type, reference_id, reason, actor_uid
        ) VALUES (
          'stk-' || gen_random_uuid()::text, v_prod.id, 'return_restore',
          v_ret_base_qty, v_prev_qty, v_new_qty, v_prod.purchase_cost_piasters,
          'return', v_return_id,
          format('Return %s (%s)', v_return_number, trim(p_reason)),
          v_actor.uid::text
        );
      ELSE
        -- Damaged goods write-off: stock is NOT restored to sellable inventory
        INSERT INTO public.stock_movements (
          id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty,
          unit_cost_piasters, reference_type, reference_id, reason, actor_uid
        ) VALUES (
          'stk-' || gen_random_uuid()::text, v_prod.id, 'damaged_write_off',
          0, v_prev_qty, v_prev_qty, v_prod.purchase_cost_piasters,
          'return', v_return_id,
          format('Damaged goods return %s (not restored): %s', v_return_number, trim(p_reason)),
          v_actor.uid::text
        );
      END IF;
    END IF;

    -- Exact proportional integer refund accounting for invoice-level discount & tax
    v_item_sub_share := ((v_inv_item.line_total_piasters * v_ret_base_qty) + (v_inv_item.base_quantity / 2)) / v_inv_item.base_quantity;
    IF v_invoice.subtotal_piasters > 0 THEN
      v_line_refund := ((v_item_sub_share * v_goods_total) + (v_invoice.subtotal_piasters / 2)) / v_invoice.subtotal_piasters;
    ELSE
      v_line_refund := v_item_sub_share;
    END IF;
    v_unit_refund := v_line_refund / v_qty;
    v_total_refund := v_total_refund + v_line_refund;

    v_ret_lines := v_ret_lines || jsonb_build_array(jsonb_build_object(
      'id', 'reti-' || gen_random_uuid()::text,
      'invItemId', v_inv_item.id,
      'productId', v_inv_item.product_id,
      'unitId', v_item->>'unitId',
      'conv', v_conv,
      'qty', v_qty,
      'baseQty', v_ret_base_qty,
      'isDamaged', v_is_damaged,
      'restoreStock', v_restore_stock,
      'unitRefund', v_unit_refund,
      'lineRefund', v_line_refund
    ));
  END LOOP;

  SELECT COUNT(*) INTO v_unreturned_count
  FROM public.invoice_items
  WHERE invoice_id = v_invoice.id AND returned_base_quantity < base_quantity;

  -- If all goods on invoice are now returned, snap refund to exact remaining goods total to prevent rounding drift
  IF v_unreturned_count = 0 THEN
    v_total_refund := v_max_returnable_money;
  ELSE
    v_total_refund := LEAST(v_total_refund, v_max_returnable_money);
  END IF;

  IF v_total_refund <= 0 THEN
    RAISE EXCEPTION 'RETURN_VALUE_ZERO';
  END IF;

  -- Option A (Strict Cash-Refund Cap):
  -- Cash refunds cannot exceed net cash actually paid against this invoice
  -- (paid_piasters minus any prior cash refunds already issued on this invoice).
  IF p_refund_mode = 'cash_refund' THEN
    v_eligible_cash_refund := GREATEST(0, v_invoice.paid_piasters - v_prior_cash_refunded);
    IF v_total_refund > v_eligible_cash_refund THEN
      RAISE EXCEPTION 'CASH_REFUND_EXCEEDS_PAID_AMOUNT: requested=% eligible=%', v_total_refund, v_eligible_cash_refund;
    END IF;
  END IF;

  v_return_type := CASE
    WHEN v_has_damaged AND NOT v_has_restorable THEN 'damaged_goods'
    WHEN v_unreturned_count = 0 THEN 'full_return'
    ELSE 'partial_return'
  END;

  INSERT INTO public.returns (
    id, return_number, invoice_id, customer_id, return_type, refund_mode,
    total_return_piasters, reason, created_by_uid, approved_by_uid, idempotency_key
  ) VALUES (
    v_return_id, v_return_number, v_invoice.id, v_invoice.customer_id, v_return_type,
    p_refund_mode, v_total_refund, trim(p_reason), v_actor.uid::text, v_actor.uid::text,
    p_idempotency_key
  );

  FOR v_ret_line IN SELECT value FROM jsonb_array_elements(v_ret_lines) AS t(value)
  LOOP
    INSERT INTO public.return_items (
      id, return_id, invoice_item_id, product_id, unit_id, conversion_factor,
      quantity, base_quantity, is_damaged, restore_stock, unit_refund_piasters, line_refund_piasters
    ) VALUES (
      v_ret_line->>'id', v_return_id, v_ret_line->>'invItemId', v_ret_line->>'productId',
      NULLIF(v_ret_line->>'unitId', ''), (v_ret_line->>'conv')::integer,
      (v_ret_line->>'qty')::integer, (v_ret_line->>'baseQty')::bigint,
      (v_ret_line->>'isDamaged')::boolean, (v_ret_line->>'restoreStock')::boolean,
      (v_ret_line->>'unitRefund')::bigint, (v_ret_line->>'lineRefund')::bigint
    );
  END LOOP;

  -- Credit customer ledger for returned merchandise
  INSERT INTO public.customer_ledger_transactions (
    id, customer_id, entry_type, debit_piasters, credit_piasters,
    reference_type, reference_id, description, actor_uid, idempotency_key
  ) VALUES (
    'led-' || gen_random_uuid()::text, v_invoice.customer_id, 'return_credit',
    0, v_total_refund, 'return', v_return_id,
    format('Return %s (%s) on %s', v_return_number, v_return_type, v_invoice.invoice_number),
    v_actor.uid::text, 'ret-cred-' || p_idempotency_key
  );

  -- If physical cash refund was issued, post offsetting cash_refund_debit + cash register outflow
  IF p_refund_mode = 'cash_refund' THEN
    INSERT INTO public.customer_ledger_transactions (
      id, customer_id, entry_type, debit_piasters, credit_piasters,
      reference_type, reference_id, description, actor_uid, idempotency_key
    ) VALUES (
      'led-' || gen_random_uuid()::text, v_invoice.customer_id, 'cash_refund_debit',
      v_total_refund, 0, 'return', v_return_id,
      format('Cash refund paid for %s', v_return_number),
      v_actor.uid::text, 'ret-deb-' || p_idempotency_key
    );

    INSERT INTO public.cash_register_entries (
      id, entry_type, direction, amount_piasters, reference_type, reference_id,
      description, actor_uid, idempotency_key
    ) VALUES (
      'cash-' || gen_random_uuid()::text, 'cash_refund_outflow', 'out', v_total_refund,
      'return', v_return_id,
      format('Cash refund outflow for %s', v_return_number),
      v_actor.uid::text, 'ret-cash-' || p_idempotency_key
    );
  END IF;

  -- Collectible invoice remaining balance ONLY decreases for credit_to_account returns;
  -- cash_refund settles the return in cash rather than reducing unpaid receivables.
  v_new_credit_returned := v_prior_credit_returned + CASE
    WHEN p_refund_mode = 'credit_to_account' THEN v_total_refund
    ELSE 0
  END;
  v_new_remaining := GREATEST(0, v_invoice.total_piasters - v_invoice.paid_piasters - v_new_credit_returned);

  -- Never mark an invoice fully 'returned' while a collectible remaining balance exists
  v_new_inv_status := CASE
    WHEN v_unreturned_count = 0 AND v_new_remaining = 0 THEN 'returned'
    ELSE 'partially_returned'
  END;

  PERFORM public.erp_apply_invoice_financial_update(
    v_invoice.id,
    v_new_inv_status,
    NULL,
    v_invoice.returned_piasters + v_total_refund,
    v_new_remaining,
    NULL,
    NULL,
    NULL
  );

  SELECT COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint
  INTO v_auth_balance
  FROM public.customer_ledger_transactions
  WHERE customer_id = v_invoice.customer_id;

  PERFORM public.erp_apply_customer_ledger_update(
    v_invoice.customer_id,
    v_auth_balance,
    NULL,
    NULL,
    v_customer.total_returns_piasters + v_total_refund
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'RETURN_PROCESSED', 'return', v_return_id,
    format('Processed %s %s (%s piasters, mode=%s)', v_return_type, v_return_number, v_total_refund, p_refund_mode),
    jsonb_build_object(
      'invoiceId', v_invoice.id,
      'totalReturnPiasters', v_total_refund,
      'refundMode', p_refund_mode,
      'hasDamaged', v_has_damaged,
      'newRemainingPiasters', v_new_remaining
    )
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'returnId', v_return_id,
    'returnNumber', v_return_number,
    'returnType', v_return_type,
    'refundMode', p_refund_mode,
    'totalReturnPiasters', v_total_refund,
    'invoiceStatus', v_new_inv_status,
    'invoiceRemainingPiasters', v_new_remaining,
    'newCustomerBalancePiasters', v_auth_balance
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Finding #2: Keep stock_purchases 100% Immutable in receive_stock_purchase_atomic
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.receive_stock_purchase_atomic(
  p_actor_uid uuid,
  p_supplier_name text,
  p_supplier_invoice_ref text,
  p_items jsonb,
  p_notes text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing_resp jsonb;
  v_purchase_id text;
  v_purchase_number text;
  v_item jsonb;
  v_prod public.products%ROWTYPE;
  v_unit public.product_units%ROWTYPE;
  v_conv integer;
  v_qty integer;
  v_base_qty bigint;
  v_unit_cost bigint;
  v_line_cost bigint;
  v_total_cost bigint := 0;
  v_prev_base bigint;
  v_new_base bigint;
  v_lock_pid text;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT response INTO v_existing_resp
  FROM public.erp_idempotency_keys
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
  END IF;

  PERFORM public.assert_inventory_owned_by_wholesale();

  IF COALESCE(trim(p_supplier_name), '') = '' OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'INVALID_PURCHASE_INPUT';
  END IF;

  FOR v_lock_pid IN
    SELECT DISTINCT (elem->>'productId') AS pid
    FROM jsonb_array_elements(p_items) AS t(elem)
    ORDER BY pid
  LOOP
    PERFORM 1 FROM public.products WHERE id = v_lock_pid FOR UPDATE;
  END LOOP;

  -- Pre-validate quantities/costs and compute exact total_cost_piasters upfront
  -- so stock_purchases is inserted once and remains strictly immutable.
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    v_qty := (v_item->>'quantity')::integer;
    v_unit_cost := (v_item->>'unitCostPiasters')::bigint;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 100000 THEN
      RAISE EXCEPTION 'INVALID_PURCHASE_QUANTITY';
    END IF;
    IF v_unit_cost IS NULL OR v_unit_cost < 0 OR v_unit_cost > 100000000000 THEN
      RAISE EXCEPTION 'INVALID_UNIT_COST';
    END IF;
    v_total_cost := v_total_cost + (v_qty::bigint * v_unit_cost);
  END LOOP;

  v_purchase_id := 'pur-' || gen_random_uuid()::text;
  v_purchase_number := 'PUR-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.purchase_number_seq')::text, 6, '0');

  INSERT INTO public.stock_purchases (
    id, purchase_number, supplier_name, supplier_invoice_ref, total_cost_piasters,
    notes, received_by_uid, idempotency_key
  ) VALUES (
    v_purchase_id, v_purchase_number, trim(p_supplier_name), COALESCE(trim(p_supplier_invoice_ref), ''),
    v_total_cost, COALESCE(p_notes, ''), v_actor.uid::text, p_idempotency_key
  );

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = (v_item->>'productId') FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', (v_item->>'productId');
    END IF;

    v_qty := (v_item->>'quantity')::integer;
    v_unit_cost := (v_item->>'unitCostPiasters')::bigint;

    v_conv := 1;
    v_unit := NULL;
    IF COALESCE(v_item->>'unitId', '') <> '' THEN
      SELECT * INTO v_unit
      FROM public.product_units
      WHERE id = (v_item->>'unitId') AND product_id = v_prod.id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND:%', (v_item->>'unitId');
      END IF;
      v_conv := v_unit.conversion_factor;
    END IF;

    v_base_qty := v_qty::bigint * v_conv::bigint;
    v_line_cost := v_qty::bigint * v_unit_cost;

    v_prev_base := v_prod.base_stock_quantity;
    v_new_base := v_prev_base + v_base_qty;

    INSERT INTO public.stock_purchase_items (
      id, purchase_id, product_id, unit_id, unit_name_snapshot, conversion_factor,
      quantity, base_quantity, unit_cost_piasters, line_total_cost_piasters
    ) VALUES (
      'puri-' || gen_random_uuid()::text, v_purchase_id, v_prod.id,
      NULLIF(v_item->>'unitId', ''), COALESCE(v_unit.unit_name, v_prod.base_unit), v_conv,
      v_qty, v_base_qty, v_unit_cost, v_line_cost
    );

    PERFORM public.erp_apply_product_stock_update(
      v_prod.id,
      v_new_base,
      (v_new_base > 0),
      CASE WHEN v_conv = 1 THEN v_unit_cost ELSE GREATEST(0, ROUND(v_unit_cost::numeric / v_conv)::bigint) END
    );

    INSERT INTO public.stock_movements (
      id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty,
      unit_cost_piasters, reference_type, reference_id, reason, actor_uid
    ) VALUES (
      'stk-' || gen_random_uuid()::text, v_prod.id, 'purchase_receive', v_base_qty,
      v_prev_base, v_new_base,
      CASE WHEN v_conv = 1 THEN v_unit_cost ELSE ROUND(v_unit_cost::numeric / v_conv)::bigint END,
      'stock_purchase', v_purchase_id,
      format('Supplier purchase %s', v_purchase_number),
      v_actor.uid::text
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'STOCK_PURCHASE_RECEIVED', 'stock_purchase', v_purchase_id,
    format('Received purchase %s from %s', v_purchase_number, trim(p_supplier_name)),
    jsonb_build_object('purchaseNumber', v_purchase_number, 'totalCostPiasters', v_total_cost)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'purchaseId', v_purchase_id,
    'purchaseNumber', v_purchase_number,
    'totalCostPiasters', v_total_cost
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'receive_stock_purchase_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Finding #2: Protect invoices.delivery_status & Route Delivery RPCs Through
--    erp_apply_invoice_financial_update (erp_ledger_writer)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.erp_guard_invoice_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'INVOICE_DELETE_FORBIDDEN: use cancellation or return RPCs';
  END IF;

  IF (
    NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.subtotal_piasters IS DISTINCT FROM OLD.subtotal_piasters
    OR NEW.discount_bps IS DISTINCT FROM OLD.discount_bps
    OR NEW.discount_total_piasters IS DISTINCT FROM OLD.discount_total_piasters
    OR NEW.tax_rate_bps IS DISTINCT FROM OLD.tax_rate_bps
    OR NEW.tax_total_piasters IS DISTINCT FROM OLD.tax_total_piasters
    OR NEW.delivery_fee_piasters IS DISTINCT FROM OLD.delivery_fee_piasters
    OR NEW.total_piasters IS DISTINCT FROM OLD.total_piasters
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  ) THEN
    RAISE EXCEPTION 'INVOICE_FINANCIAL_SNAPSHOT_IMMUTABLE';
  END IF;

  IF (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.paid_piasters IS DISTINCT FROM OLD.paid_piasters
    OR NEW.returned_piasters IS DISTINCT FROM OLD.returned_piasters
    OR NEW.remaining_piasters IS DISTINCT FROM OLD.remaining_piasters
    OR NEW.delivery_status IS DISTINCT FROM OLD.delivery_status
    OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at
    OR NEW.cancelled_by_uid IS DISTINCT FROM OLD.cancelled_by_uid
    OR NEW.cancellation_reason IS DISTINCT FROM OLD.cancellation_reason
  ) AND current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'INVOICE_DIRECT_FINANCIAL_UPDATE_FORBIDDEN';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_driver_delivery_atomic(
  p_actor_uid uuid,
  p_invoice_id text,
  p_driver_id text,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing_del public.deliveries%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_driver public.drivers%ROWTYPE;
  v_delivery_id text;
  v_delivery_number text;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'SALES_EMPLOYEE']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT * INTO v_existing_del
  FROM public.deliveries
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'deliveryId', v_existing_del.id,
      'deliveryNumber', v_existing_del.delivery_number,
      'amountToCollectPiasters', v_existing_del.amount_to_collect_piasters
    );
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND:%', p_invoice_id;
  END IF;
  IF v_invoice.status IN ('cancelled', 'returned') THEN
    RAISE EXCEPTION 'CANNOT_DELIVER_CANCELLED_INVOICE';
  END IF;
  IF v_invoice.delivery_status <> 'pending' THEN
    RAISE EXCEPTION 'DELIVERY_ALREADY_ASSIGNED';
  END IF;

  SELECT * INTO v_driver FROM public.drivers WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND OR v_driver.is_active = false THEN
    RAISE EXCEPTION 'DRIVER_UNAVAILABLE:%', p_driver_id;
  END IF;

  v_delivery_id := 'del-' || gen_random_uuid()::text;
  v_delivery_number := 'DEL-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.delivery_number_seq')::text, 6, '0');

  INSERT INTO public.deliveries (
    id, delivery_number, invoice_id, customer_id, driver_id, status,
    amount_to_collect_piasters, assigned_by_uid, idempotency_key
  ) VALUES (
    v_delivery_id, v_delivery_number, v_invoice.id, v_invoice.customer_id, v_driver.id, 'assigned',
    v_invoice.remaining_piasters, v_actor.uid::text, p_idempotency_key
  );

  INSERT INTO public.delivery_items (
    id, delivery_id, invoice_item_id, product_id, product_name_snapshot,
    unit_name_snapshot, ordered_quantity, delivered_quantity
  )
  SELECT
    'deli-' || gen_random_uuid()::text, v_delivery_id, ii.id, ii.product_id,
    ii.product_name_snapshot, ii.unit_name_snapshot, ii.quantity, 0
  FROM public.invoice_items ii
  WHERE ii.invoice_id = v_invoice.id;

  PERFORM public.erp_apply_invoice_financial_update(
    v_invoice.id,
    v_invoice.status,
    NULL,
    NULL,
    NULL,
    'assigned',
    NULL,
    NULL
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'DELIVERY_ASSIGNED', 'delivery', v_delivery_id,
    format('Assigned delivery %s for invoice %s to driver %s', v_delivery_number, v_invoice.invoice_number, v_driver.full_name),
    jsonb_build_object('deliveryNumber', v_delivery_number, 'invoiceId', v_invoice.id, 'driverId', v_driver.id, 'amountToCollect', v_invoice.remaining_piasters)
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'deliveryId', v_delivery_id,
    'deliveryNumber', v_delivery_number,
    'amountToCollectPiasters', v_invoice.remaining_piasters
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_delivery_status_atomic(
  p_actor_uid uuid,
  p_delivery_id text,
  p_next_status text,
  p_collected_piasters bigint DEFAULT 0,
  p_proof_notes text DEFAULT '',
  p_failure_reason text DEFAULT '',
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing_resp jsonb;
  v_delivery public.deliveries%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_driver public.drivers%ROWTYPE;
  v_collected bigint;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'WAREHOUSE_EMPLOYEE', 'DRIVER']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT response INTO v_existing_resp
  FROM public.erp_idempotency_keys
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
  END IF;

  IF p_next_status NOT IN ('out_for_delivery', 'delivered', 'failed') THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_STATUS';
  END IF;

  SELECT * INTO v_delivery FROM public.deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DELIVERY_NOT_FOUND:%', p_delivery_id;
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE id = v_delivery.invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND:%', v_delivery.invoice_id;
  END IF;

  SELECT * INTO v_driver FROM public.drivers WHERE id = v_delivery.driver_id FOR UPDATE;

  IF v_actor.role = 'DRIVER' AND v_driver.user_uid IS DISTINCT FROM v_actor.uid THEN
    RAISE EXCEPTION 'FORBIDDEN_OTHER_DRIVER_DELIVERY';
  END IF;

  IF v_delivery.status IN ('delivered', 'cancelled') THEN
    RAISE EXCEPTION 'DELIVERY_ALREADY_FINALIZED';
  END IF;

  v_collected := GREATEST(0, COALESCE(p_collected_piasters, 0));

  IF p_next_status = 'delivered' THEN
    IF v_collected > v_delivery.amount_to_collect_piasters THEN
      RAISE EXCEPTION 'COLLECTED_EXCEEDS_DUE';
    END IF;

    UPDATE public.deliveries
    SET
      status = 'delivered',
      collected_by_driver_piasters = v_collected,
      delivered_at = now(),
      proof_notes = COALESCE(p_proof_notes, ''),
      updated_at = now()
    WHERE id = v_delivery.id;

    UPDATE public.delivery_items
    SET delivered_quantity = ordered_quantity
    WHERE delivery_id = v_delivery.id;

    PERFORM public.erp_apply_invoice_financial_update(
      v_invoice.id,
      v_invoice.status,
      NULL,
      NULL,
      NULL,
      'delivered',
      NULL,
      NULL
    );

    IF v_collected > 0 THEN
      UPDATE public.drivers
      SET
        held_cash_piasters = held_cash_piasters + v_collected,
        total_collected_piasters = total_collected_piasters + v_collected,
        updated_at = now()
      WHERE id = v_driver.id;
    END IF;
  ELSIF p_next_status = 'out_for_delivery' THEN
    UPDATE public.deliveries
    SET status = 'out_for_delivery', dispatched_at = now(), updated_at = now()
    WHERE id = v_delivery.id;

    PERFORM public.erp_apply_invoice_financial_update(
      v_invoice.id,
      v_invoice.status,
      NULL,
      NULL,
      NULL,
      'out_for_delivery',
      NULL,
      NULL
    );
  ELSE
    IF COALESCE(trim(p_failure_reason), '') = '' THEN
      RAISE EXCEPTION 'FAILURE_REASON_REQUIRED';
    END IF;
    UPDATE public.deliveries
    SET status = 'failed', failure_reason = trim(p_failure_reason), updated_at = now()
    WHERE id = v_delivery.id;

    PERFORM public.erp_apply_invoice_financial_update(
      v_invoice.id,
      v_invoice.status,
      NULL,
      NULL,
      NULL,
      'failed',
      NULL,
      NULL
    );
  END IF;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'DELIVERY_STATUS_UPDATED', 'delivery', v_delivery.id,
    format('Delivery %s -> %s (driver collected %s piasters)', v_delivery.delivery_number, p_next_status, v_collected),
    jsonb_build_object('status', p_next_status, 'collectedByDriverPiasters', v_collected)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'deliveryId', v_delivery.id,
    'status', p_next_status,
    'collectedByDriverPiasters', CASE WHEN p_next_status = 'delivered' THEN v_collected ELSE 0 END,
    'driverHeldCashPiasters', CASE WHEN p_next_status = 'delivered' THEN v_driver.held_cash_piasters + v_collected ELSE v_driver.held_cash_piasters END
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'update_delivery_status_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Controlled Append-Only Audit Log RPC (Replaces Direct service_role INSERT)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.write_audit_log_atomic(
  p_actor_uid text,
  p_actor_email text,
  p_actor_role text,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_summary text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id text;
BEGIN
  IF COALESCE(trim(p_actor_uid), '') = ''
     OR COALESCE(trim(p_actor_email), '') = ''
     OR COALESCE(trim(p_actor_role), '') = ''
     OR COALESCE(trim(p_action), '') = ''
     OR COALESCE(trim(p_target_type), '') = ''
     OR COALESCE(trim(p_target_id), '') = ''
     OR COALESCE(trim(p_summary), '') = '' THEN
    RAISE EXCEPTION 'INVALID_AUDIT_LOG_INPUT';
  END IF;

  v_id := 'aud-' || gen_random_uuid()::text;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    v_id,
    trim(p_actor_uid),
    trim(p_actor_email),
    trim(p_actor_role),
    trim(p_action),
    trim(p_target_type),
    trim(p_target_id),
    left(trim(p_summary), 300),
    COALESCE(p_metadata, '{}'::jsonb)
  );

  RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Immutability & TRUNCATE Protection Triggers on Authoritative Tables
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.erp_forbid_truncate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE_FORBIDDEN:% cannot be truncated', TG_TABLE_NAME;
END;
$$;

-- Additional BEFORE UPDATE OR DELETE immutability triggers
DROP TRIGGER IF EXISTS trg_return_items_immutable ON public.return_items;
CREATE TRIGGER trg_return_items_immutable
  BEFORE UPDATE OR DELETE ON public.return_items
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_stock_purchases_immutable ON public.stock_purchases;
CREATE TRIGGER trg_stock_purchases_immutable
  BEFORE UPDATE OR DELETE ON public.stock_purchases
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_stock_purchase_items_immutable ON public.stock_purchase_items;
CREATE TRIGGER trg_stock_purchase_items_immutable
  BEFORE UPDATE OR DELETE ON public.stock_purchase_items
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_expenses_immutable ON public.expenses;
CREATE TRIGGER trg_expenses_immutable
  BEFORE UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_cash_register_closings_immutable ON public.cash_register_closings;
CREATE TRIGGER trg_cash_register_closings_immutable
  BEFORE UPDATE OR DELETE ON public.cash_register_closings
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

-- BEFORE TRUNCATE FOR EACH STATEMENT triggers across all protected tables
DROP TRIGGER IF EXISTS trg_customer_ledger_no_truncate ON public.customer_ledger_transactions;
CREATE TRIGGER trg_customer_ledger_no_truncate
  BEFORE TRUNCATE ON public.customer_ledger_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_payments_no_truncate ON public.payments;
CREATE TRIGGER trg_payments_no_truncate
  BEFORE TRUNCATE ON public.payments
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_returns_no_truncate ON public.returns;
CREATE TRIGGER trg_returns_no_truncate
  BEFORE TRUNCATE ON public.returns
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_return_items_no_truncate ON public.return_items;
CREATE TRIGGER trg_return_items_no_truncate
  BEFORE TRUNCATE ON public.return_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_stock_movements_no_truncate ON public.stock_movements;
CREATE TRIGGER trg_stock_movements_no_truncate
  BEFORE TRUNCATE ON public.stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_stock_purchases_no_truncate ON public.stock_purchases;
CREATE TRIGGER trg_stock_purchases_no_truncate
  BEFORE TRUNCATE ON public.stock_purchases
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_stock_purchase_items_no_truncate ON public.stock_purchase_items;
CREATE TRIGGER trg_stock_purchase_items_no_truncate
  BEFORE TRUNCATE ON public.stock_purchase_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_cash_register_entries_no_truncate ON public.cash_register_entries;
CREATE TRIGGER trg_cash_register_entries_no_truncate
  BEFORE TRUNCATE ON public.cash_register_entries
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_cash_register_closings_no_truncate ON public.cash_register_closings;
CREATE TRIGGER trg_cash_register_closings_no_truncate
  BEFORE TRUNCATE ON public.cash_register_closings
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_driver_cash_handovers_no_truncate ON public.driver_cash_handovers;
CREATE TRIGGER trg_driver_cash_handovers_no_truncate
  BEFORE TRUNCATE ON public.driver_cash_handovers
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_expenses_no_truncate ON public.expenses;
CREATE TRIGGER trg_expenses_no_truncate
  BEFORE TRUNCATE ON public.expenses
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_deliveries_no_truncate ON public.deliveries;
CREATE TRIGGER trg_deliveries_no_truncate
  BEFORE TRUNCATE ON public.deliveries
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_delivery_items_no_truncate ON public.delivery_items;
CREATE TRIGGER trg_delivery_items_no_truncate
  BEFORE TRUNCATE ON public.delivery_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_invoices_no_truncate ON public.invoices;
CREATE TRIGGER trg_invoices_no_truncate
  BEFORE TRUNCATE ON public.invoices
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_invoice_items_no_truncate ON public.invoice_items;
CREATE TRIGGER trg_invoice_items_no_truncate
  BEFORE TRUNCATE ON public.invoice_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_customers_no_truncate ON public.customers;
CREATE TRIGGER trg_customers_no_truncate
  BEFORE TRUNCATE ON public.customers
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_drivers_no_truncate ON public.drivers;
CREATE TRIGGER trg_drivers_no_truncate
  BEFORE TRUNCATE ON public.drivers
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_erp_idempotency_keys_no_truncate ON public.erp_idempotency_keys;
CREATE TRIGGER trg_erp_idempotency_keys_no_truncate
  BEFORE TRUNCATE ON public.erp_idempotency_keys
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_sales_orders_no_truncate ON public.sales_orders;
CREATE TRIGGER trg_sales_orders_no_truncate
  BEFORE TRUNCATE ON public.sales_orders
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_sales_order_items_no_truncate ON public.sales_order_items;
CREATE TRIGGER trg_sales_order_items_no_truncate
  BEFORE TRUNCATE ON public.sales_order_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_truncate
  BEFORE TRUNCATE ON public.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

-- ----------------------------------------------------------------------------
-- 5. Least-Privilege Table Grants for service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, anon, authenticated;

-- Authoritative append-only / RPC-only tables: service_role has SELECT only
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
  public.customer_ledger_transactions,
  public.payments,
  public.returns,
  public.return_items,
  public.stock_movements,
  public.stock_purchases,
  public.stock_purchase_items,
  public.cash_register_entries,
  public.cash_register_closings,
  public.driver_cash_handovers,
  public.expenses,
  public.deliveries,
  public.delivery_items,
  public.invoice_items,
  public.erp_idempotency_keys,
  public.audit_logs
FROM service_role;

GRANT SELECT ON TABLE
  public.customer_ledger_transactions,
  public.payments,
  public.returns,
  public.return_items,
  public.stock_movements,
  public.stock_purchases,
  public.stock_purchase_items,
  public.cash_register_entries,
  public.cash_register_closings,
  public.driver_cash_handovers,
  public.expenses,
  public.deliveries,
  public.delivery_items,
  public.invoice_items,
  public.erp_idempotency_keys,
  public.audit_logs
TO service_role;

-- Invoices: remove delivery_status from service_role UPDATE; notes & updated_at only
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.invoices FROM service_role;
GRANT SELECT, UPDATE (notes, updated_at) ON TABLE public.invoices TO service_role;

-- Customers: re-assert narrow non-financial UPDATE columns only
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.customers FROM service_role;
GRANT SELECT, UPDATE (
  shop_name, owner_name, phone, whatsapp, address, delivery_area, tax_number,
  credit_limit_piasters, payment_terms_days, is_active, notes, updated_at
) ON TABLE public.customers TO service_role;

-- Drivers: protect held_cash_piasters, total_collected_piasters, total_handed_over_piasters
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.drivers FROM service_role;
GRANT SELECT,
  INSERT (id, user_uid, full_name, phone, vehicle_info, is_active),
  UPDATE (user_uid, full_name, phone, vehicle_info, is_active, updated_at)
ON TABLE public.drivers TO service_role;

-- Revoke TRUNCATE across all tables in schema public from non-owner roles
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. Function Execute Privileges
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.receive_stock_purchase_atomic(uuid, text, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.process_return_atomic(uuid, text, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_driver_delivery_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_delivery_status_atomic(uuid, text, text, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.write_audit_log_atomic(text, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.receive_stock_purchase_atomic(uuid, text, text, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.process_return_atomic(uuid, text, jsonb, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.assign_driver_delivery_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_delivery_status_atomic(uuid, text, text, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.write_audit_log_atomic(text, text, text, text, text, text, text, jsonb) TO service_role;

COMMIT;
