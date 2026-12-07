-- ============================================================================
-- Migration 002: Authoritative Wholesale PostgreSQL RPCs (SECURITY DEFINER)
-- Safety:
--   - Explicit SET search_path = public, pg_temp on every SECURITY DEFINER RPC
--   - REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role
--   - Actor UID & active role validated directly against public.admin_users
--   - Client-submitted prices, costs, totals, and roles are NEVER trusted
--   - All monetary values in BIGINT piasters; percentages in integer bps (0..10000)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.erp_idempotency_keys (
  idempotency_key text PRIMARY KEY,
  operation text NOT NULL,
  actor_uid text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- Helper 1: Authorize Actor & Role against public.admin_users
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_erp_actor_permission(
  p_actor_uid uuid,
  p_allowed_roles text[]
)
RETURNS public.admin_users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
BEGIN
  IF p_actor_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACTOR: actor uid required';
  END IF;

  SELECT * INTO v_actor
  FROM public.admin_users
  WHERE uid = p_actor_uid
  LIMIT 1;

  IF NOT FOUND OR v_actor.status <> 'active' THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACTOR: inactive or unknown user';
  END IF;

  IF NOT (v_actor.role = ANY(p_allowed_roles)) THEN
    RAISE EXCEPTION 'FORBIDDEN_ROLE:%', v_actor.role;
  END IF;

  RETURN v_actor;
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_inventory_owned_by_wholesale()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner text;
BEGIN
  SELECT to_jsonb(s)->>'inventory_write_owner' INTO v_owner
  FROM public.store_settings s
  WHERE s.id = 'main'
  FOR SHARE;

  IF v_owner IS NOT NULL AND v_owner <> 'wholesale_erp' THEN
    RAISE EXCEPTION 'INVENTORY_OWNED_BY_LEGACY_OR_FROZEN:%', v_owner;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- Helper 1b: Narrow Trusted Inventory Writer Role & Internal Update Gate
-- Eliminates caller-controlled custom GUC (app.erp_stock_write) bypasses.
-- Only SECURITY DEFINER RPCs owned by the migration role can call
-- erp_apply_product_stock_update; public/anon/authenticated/service_role cannot.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_inventory_writer') THEN
    CREATE ROLE erp_inventory_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF current_user <> 'erp_inventory_writer' THEN
    EXECUTE format('GRANT erp_inventory_writer TO %I', current_user);
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO erp_inventory_writer;
GRANT SELECT, UPDATE (base_stock_quantity, stock_quantity, is_available, purchase_cost_piasters, updated_at)
  ON TABLE public.products TO erp_inventory_writer;

DROP POLICY IF EXISTS erp_writer_select_products ON public.products;
CREATE POLICY erp_writer_select_products
  ON public.products FOR SELECT TO erp_inventory_writer
  USING (true);

DROP POLICY IF EXISTS erp_writer_update_products ON public.products;
CREATE POLICY erp_writer_update_products
  ON public.products FOR UPDATE TO erp_inventory_writer
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.erp_apply_product_stock_update(
  p_product_id text,
  p_next_base_stock bigint,
  p_is_available boolean,
  p_purchase_cost_piasters bigint DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.assert_inventory_owned_by_wholesale();

  UPDATE public.products
  SET
    base_stock_quantity = p_next_base_stock,
    stock_quantity = GREATEST(0, LEAST(2147483647, p_next_base_stock))::integer,
    is_available = p_is_available,
    purchase_cost_piasters = COALESCE(p_purchase_cost_piasters, purchase_cost_piasters),
    updated_at = now()
  WHERE id = p_product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;
END;
$$;

ALTER FUNCTION public.erp_apply_product_stock_update(text, bigint, boolean, bigint)
  OWNER TO erp_inventory_writer;

-- ----------------------------------------------------------------------------
-- Helper 1c: Narrow Trusted Ledger Writer Role & Internal Update Gates
-- Eliminates caller-controlled custom GUC (app.erp_ledger_write) bypasses.
-- Only SECURITY DEFINER RPCs owned by the migration role can call
-- erp_apply_customer_ledger_update or erp_apply_invoice_financial_update;
-- public/anon/authenticated/service_role cannot.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_ledger_writer') THEN
    CREATE ROLE erp_ledger_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF current_user <> 'erp_ledger_writer' THEN
    EXECUTE format('GRANT erp_ledger_writer TO %I', current_user);
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO erp_ledger_writer;
GRANT SELECT, UPDATE (
  cached_balance_piasters,
  total_purchases_piasters,
  total_payments_piasters,
  total_returns_piasters,
  updated_at
) ON TABLE public.customers TO erp_ledger_writer;

GRANT SELECT, UPDATE (
  status,
  paid_piasters,
  returned_piasters,
  remaining_piasters,
  delivery_status,
  cancelled_at,
  cancelled_by_uid,
  cancellation_reason,
  updated_at
) ON TABLE public.invoices TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_customer_ledger_update(
  p_customer_id text,
  p_cached_balance_piasters bigint,
  p_total_purchases_piasters bigint DEFAULT NULL,
  p_total_payments_piasters bigint DEFAULT NULL,
  p_total_returns_piasters bigint DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(trim(p_customer_id), '') = '' THEN
    RAISE EXCEPTION 'INVALID_CUSTOMER_ID';
  END IF;
  IF p_cached_balance_piasters IS NULL
     OR p_cached_balance_piasters < -100000000000
     OR p_cached_balance_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_CUSTOMER_BALANCE_RANGE';
  END IF;
  IF p_total_purchases_piasters IS NOT NULL AND p_total_purchases_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_TOTAL_PURCHASES';
  END IF;
  IF p_total_payments_piasters IS NOT NULL AND p_total_payments_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_TOTAL_PAYMENTS';
  END IF;
  IF p_total_returns_piasters IS NOT NULL AND p_total_returns_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_TOTAL_RETURNS';
  END IF;

  UPDATE public.customers
  SET
    cached_balance_piasters = p_cached_balance_piasters,
    total_purchases_piasters = COALESCE(p_total_purchases_piasters, total_purchases_piasters),
    total_payments_piasters = COALESCE(p_total_payments_piasters, total_payments_piasters),
    total_returns_piasters = COALESCE(p_total_returns_piasters, total_returns_piasters),
    updated_at = now()
  WHERE id = p_customer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;
END;
$$;

ALTER FUNCTION public.erp_apply_customer_ledger_update(text, bigint, bigint, bigint, bigint)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_invoice_financial_update(
  p_invoice_id text,
  p_status text,
  p_paid_piasters bigint DEFAULT NULL,
  p_returned_piasters bigint DEFAULT NULL,
  p_remaining_piasters bigint DEFAULT NULL,
  p_delivery_status text DEFAULT NULL,
  p_cancelled_by_uid text DEFAULT NULL,
  p_cancellation_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(trim(p_invoice_id), '') = '' THEN
    RAISE EXCEPTION 'INVALID_INVOICE_ID';
  END IF;
  IF p_status NOT IN ('confirmed', 'partially_paid', 'paid', 'cancelled', 'partially_returned', 'returned') THEN
    RAISE EXCEPTION 'INVALID_INVOICE_STATUS:%', COALESCE(p_status, '<null>');
  END IF;
  IF p_paid_piasters IS NOT NULL AND p_paid_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_INVOICE_PAID_AMOUNT';
  END IF;
  IF p_returned_piasters IS NOT NULL AND p_returned_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_INVOICE_RETURNED_AMOUNT';
  END IF;
  IF p_remaining_piasters IS NOT NULL AND p_remaining_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_INVOICE_REMAINING_AMOUNT';
  END IF;
  IF p_delivery_status IS NOT NULL AND p_delivery_status NOT IN ('pending', 'assigned', 'out_for_delivery', 'delivered', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_INVOICE_DELIVERY_STATUS';
  END IF;
  IF p_status = 'cancelled' AND (
    COALESCE(trim(p_cancelled_by_uid), '') = ''
    OR COALESCE(trim(p_cancellation_reason), '') = ''
  ) THEN
    RAISE EXCEPTION 'INVOICE_CANCELLATION_METADATA_REQUIRED';
  END IF;

  UPDATE public.invoices
  SET
    status = p_status,
    paid_piasters = COALESCE(p_paid_piasters, paid_piasters),
    returned_piasters = COALESCE(p_returned_piasters, returned_piasters),
    remaining_piasters = COALESCE(p_remaining_piasters, remaining_piasters),
    delivery_status = COALESCE(p_delivery_status, delivery_status),
    cancelled_at = CASE WHEN p_status = 'cancelled' THEN now() ELSE cancelled_at END,
    cancelled_by_uid = COALESCE(NULLIF(trim(p_cancelled_by_uid), ''), cancelled_by_uid),
    cancellation_reason = COALESCE(NULLIF(trim(p_cancellation_reason), ''), cancellation_reason),
    updated_at = now()
  WHERE id = p_invoice_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND:%', p_invoice_id;
  END IF;
END;
$$;

ALTER FUNCTION public.erp_apply_invoice_financial_update(text, text, bigint, bigint, bigint, text, text, text)
  OWNER TO erp_ledger_writer;

-- ----------------------------------------------------------------------------
-- Helper 2: Reconcile Cached Customer Balance from Immutable Sub-Ledger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_customer_balance(
  p_actor_uid uuid,
  p_customer_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_auth_balance bigint;
  v_total_purchases bigint;
  v_total_payments bigint;
  v_total_returns bigint;
  v_drift bigint;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT']
  );

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;

  SELECT
    COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint,
    COALESCE(SUM(CASE WHEN entry_type = 'invoice_debit' THEN debit_piasters WHEN entry_type = 'invoice_cancel_credit' THEN -credit_piasters ELSE 0 END), 0)::bigint,
    COALESCE(SUM(CASE WHEN entry_type = 'payment_credit' THEN credit_piasters ELSE 0 END), 0)::bigint,
    COALESCE(SUM(CASE WHEN entry_type = 'return_credit' THEN credit_piasters ELSE 0 END), 0)::bigint
  INTO v_auth_balance, v_total_purchases, v_total_payments, v_total_returns
  FROM public.customer_ledger_transactions
  WHERE customer_id = p_customer_id;

  v_drift := v_customer.cached_balance_piasters - v_auth_balance;

  PERFORM public.erp_apply_customer_ledger_update(
    p_customer_id,
    v_auth_balance,
    GREATEST(0, v_total_purchases),
    GREATEST(0, v_total_payments),
    GREATEST(0, v_total_returns)
  );

  IF v_drift <> 0 THEN
    INSERT INTO public.audit_logs (
      id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
    ) VALUES (
      'aud-' || gen_random_uuid()::text,
      v_actor.uid::text,
      v_actor.email,
      v_actor.role,
      'CUSTOMER_BALANCE_RECONCILED',
      'customer',
      p_customer_id,
      format('Reconciled balance drift of %s piasters', v_drift),
      jsonb_build_object('previousCached', v_customer.cached_balance_piasters, 'authoritative', v_auth_balance, 'drift', v_drift)
    );
  END IF;

  RETURN jsonb_build_object(
    'customerId', p_customer_id,
    'previousCachedPiasters', v_customer.cached_balance_piasters,
    'authoritativeBalancePiasters', v_auth_balance,
    'driftPiasters', v_drift
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 1: Create Customer Atomic (Opening Balance represented in Ledger)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_customer_atomic(
  p_actor_uid uuid,
  p_shop_name text,
  p_owner_name text,
  p_phone text,
  p_whatsapp text DEFAULT '',
  p_address text DEFAULT '',
  p_delivery_area text DEFAULT '',
  p_tax_number text DEFAULT '',
  p_credit_limit_piasters bigint DEFAULT 0,
  p_payment_terms_days integer DEFAULT 0,
  p_opening_balance_piasters bigint DEFAULT 0,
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
  v_customer_id text;
  v_customer_code text;
  v_debit bigint := 0;
  v_credit bigint := 0;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT']
  );

  IF COALESCE(trim(p_idempotency_key), '') <> '' THEN
    PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));
    SELECT response INTO v_existing_resp
    FROM public.erp_idempotency_keys
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_resp || jsonb_build_object('deduplicated', true);
    END IF;
  END IF;

  IF COALESCE(trim(p_shop_name), '') = '' OR COALESCE(trim(p_phone), '') = '' THEN
    RAISE EXCEPTION 'INVALID_CUSTOMER_INPUT';
  END IF;

  IF p_credit_limit_piasters < 0 OR p_credit_limit_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_CREDIT_LIMIT';
  END IF;

  IF p_opening_balance_piasters < -100000000000 OR p_opening_balance_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_OPENING_BALANCE';
  END IF;

  IF p_opening_balance_piasters <> 0 AND v_actor.role NOT IN ('OWNER', 'MANAGER', 'ACCOUNTANT') THEN
    RAISE EXCEPTION 'OPENING_BALANCE_APPROVAL_REQUIRED';
  END IF;

  v_customer_id := 'cust-' || gen_random_uuid()::text;
  v_customer_code := 'CUST-' || lpad(nextval('public.customer_code_seq')::text, 5, '0');

  INSERT INTO public.customers (
    id, customer_code, shop_name, owner_name, phone, whatsapp, address, delivery_area,
    tax_number, credit_limit_piasters, payment_terms_days, opening_balance_piasters,
    cached_balance_piasters, notes, created_by_uid
  ) VALUES (
    v_customer_id, v_customer_code, trim(p_shop_name), COALESCE(trim(p_owner_name), ''),
    trim(p_phone), COALESCE(trim(p_whatsapp), ''), COALESCE(trim(p_address), ''),
    COALESCE(trim(p_delivery_area), ''), COALESCE(trim(p_tax_number), ''),
    p_credit_limit_piasters, GREATEST(0, LEAST(365, COALESCE(p_payment_terms_days, 0))),
    p_opening_balance_piasters, p_opening_balance_piasters, COALESCE(p_notes, ''), v_actor.uid::text
  );

  IF p_opening_balance_piasters > 0 THEN
    v_debit := p_opening_balance_piasters;
  ELSIF p_opening_balance_piasters < 0 THEN
    v_credit := ABS(p_opening_balance_piasters);
  END IF;

  INSERT INTO public.customer_ledger_transactions (
    id, customer_id, entry_type, debit_piasters, credit_piasters,
    reference_type, reference_id, description, actor_uid, idempotency_key
  ) VALUES (
    'led-' || gen_random_uuid()::text,
    v_customer_id,
    'opening_balance',
    v_debit,
    v_credit,
    'customer',
    v_customer_id,
    'Opening balance on customer creation',
    v_actor.uid::text,
    NULLIF('open-' || COALESCE(NULLIF(trim(p_idempotency_key), ''), v_customer_id), '')
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'CUSTOMER_CREATED',
    'customer',
    v_customer_id,
    format('Created wholesale customer %s (%s)', trim(p_shop_name), v_customer_code),
    jsonb_build_object('creditLimitPiasters', p_credit_limit_piasters, 'openingBalancePiasters', p_opening_balance_piasters)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'customerId', v_customer_id,
    'customerCode', v_customer_code,
    'openingBalancePiasters', p_opening_balance_piasters
  );

  IF COALESCE(trim(p_idempotency_key), '') <> '' THEN
    INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
    VALUES (p_idempotency_key, 'create_customer_atomic', v_actor.uid::text, v_response)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: Receive Supplier Stock Purchase Atomic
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

  v_purchase_id := 'pur-' || gen_random_uuid()::text;
  v_purchase_number := 'PUR-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.purchase_number_seq')::text, 6, '0');

  INSERT INTO public.stock_purchases (
    id, purchase_number, supplier_name, supplier_invoice_ref, total_cost_piasters,
    notes, received_by_uid, idempotency_key
  ) VALUES (
    v_purchase_id, v_purchase_number, trim(p_supplier_name), COALESCE(trim(p_supplier_invoice_ref), ''),
    0, COALESCE(p_notes, ''), v_actor.uid::text, p_idempotency_key
  );

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = (v_item->>'productId') FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', (v_item->>'productId');
    END IF;

    v_qty := (v_item->>'quantity')::integer;
    v_unit_cost := (v_item->>'unitCostPiasters')::bigint;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 100000 THEN
      RAISE EXCEPTION 'INVALID_PURCHASE_QUANTITY';
    END IF;
    IF v_unit_cost IS NULL OR v_unit_cost < 0 OR v_unit_cost > 100000000000 THEN
      RAISE EXCEPTION 'INVALID_UNIT_COST';
    END IF;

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
    v_total_cost := v_total_cost + v_line_cost;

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

  UPDATE public.stock_purchases
  SET total_cost_piasters = v_total_cost
  WHERE id = v_purchase_id;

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
-- RPC 3: Manual Stock Adjustment / Damaged Write-off Atomic
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_stock_atomic(
  p_actor_uid uuid,
  p_product_id text,
  p_delta_base_qty bigint,
  p_reason text,
  p_movement_type text DEFAULT 'manual_adjustment',
  p_allow_negative_override boolean DEFAULT false,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_settings public.store_settings%ROWTYPE;
  v_prod public.products%ROWTYPE;
  v_existing_resp jsonb;
  v_prev_qty bigint;
  v_new_qty bigint;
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

  IF p_delta_base_qty = 0 OR COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'INVALID_STOCK_ADJUSTMENT';
  END IF;

  IF p_movement_type NOT IN ('manual_adjustment', 'damaged_write_off', 'opening_stock') THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_TYPE';
  END IF;

  IF v_actor.role = 'WAREHOUSE_EMPLOYEE' AND p_allow_negative_override THEN
    RAISE EXCEPTION 'NEGATIVE_STOCK_APPROVAL_REQUIRED';
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE id = 'main';
  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  v_prev_qty := v_prod.base_stock_quantity;
  v_new_qty := v_prev_qty + p_delta_base_qty;

  IF v_new_qty < 0 THEN
    IF NOT (
      COALESCE(v_settings.allow_negative_stock, false) = true
      OR (p_allow_negative_override = true AND v_actor.role IN ('OWNER', 'MANAGER'))
    ) THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK:%', p_product_id;
    END IF;
  END IF;

  PERFORM public.erp_apply_product_stock_update(
    p_product_id,
    v_new_qty,
    (v_new_qty > 0 OR COALESCE(v_settings.allow_negative_stock, false)),
    NULL
  );

  INSERT INTO public.stock_movements (
    id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty,
    unit_cost_piasters, reference_type, reference_id, reason, actor_uid
  ) VALUES (
    'stk-' || gen_random_uuid()::text, p_product_id, p_movement_type, p_delta_base_qty,
    v_prev_qty, v_new_qty, v_prod.purchase_cost_piasters, 'product', p_product_id,
    trim(p_reason), v_actor.uid::text
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'STOCK_ADJUSTED', 'product', p_product_id,
    format('Adjusted stock for %s by %s (%s)', p_product_id, p_delta_base_qty, trim(p_reason)),
    jsonb_build_object('previousQty', v_prev_qty, 'delta', p_delta_base_qty, 'newQty', v_new_qty, 'negativeOverride', p_allow_negative_override)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'productId', p_product_id,
    'previousBaseQty', v_prev_qty,
    'newBaseQty', v_new_qty
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'adjust_stock_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: Confirm Wholesale Invoice Atomic (Authoritative Pricing + Credit/Stock)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_invoice_atomic(
  p_actor_uid uuid,
  p_customer_id text,
  p_items jsonb,
  p_discount_bps integer DEFAULT 0,
  p_delivery_fee_piasters bigint DEFAULT 0,
  p_upfront_paid_piasters bigint DEFAULT 0,
  p_payment_method text DEFAULT 'cash',
  p_discount_override_reason text DEFAULT '',
  p_credit_override_reason text DEFAULT '',
  p_negative_stock_override boolean DEFAULT false,
  p_negative_stock_override_reason text DEFAULT '',
  p_notes text DEFAULT '',
  p_sales_order_id text DEFAULT NULL,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_settings public.store_settings%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_existing_inv public.invoices%ROWTYPE;
  v_prod public.products%ROWTYPE;
  v_unit public.product_units%ROWTYPE;
  v_custom_price bigint;
  v_item jsonb;
  v_lock_pid text;
  v_invoice_id text;
  v_invoice_number text;
  v_auth_balance bigint;
  v_unit_id text;
  v_unit_name text;
  v_conv integer;
  v_qty integer;
  v_base_qty bigint;
  v_unit_price bigint;
  v_price_source text;
  v_line_disc_bps integer;
  v_line_gross bigint;
  v_line_disc_amt bigint;
  v_line_net bigint;
  v_subtotal bigint := 0;
  v_tax_total bigint := 0;
  v_item_tax bigint := 0;
  v_inv_disc_amt bigint := 0;
  v_total bigint := 0;
  v_upfront bigint;
  v_remaining bigint;
  v_status text;
  v_projected_balance bigint;
  v_discount_override boolean := false;
  v_credit_override boolean := false;
  v_neg_override_applied boolean := false;
  v_max_disc_bps integer;
  v_tax_bps integer;
  v_prev_stock bigint;
  v_new_stock bigint;
  v_payment_id text;
  v_payment_number text;
  v_computed_items jsonb := '[]'::jsonb;
  v_stock_logs jsonb := '[]'::jsonb;
  v_comp_row jsonb;
  v_approval_reasons text[] := ARRAY[]::text[];
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT * INTO v_existing_inv
  FROM public.invoices
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'invoiceId', v_existing_inv.id,
      'invoiceNumber', v_existing_inv.invoice_number,
      'status', v_existing_inv.status,
      'subtotalPiasters', v_existing_inv.subtotal_piasters,
      'discountTotalPiasters', v_existing_inv.discount_total_piasters,
      'taxTotalPiasters', v_existing_inv.tax_total_piasters,
      'deliveryFeePiasters', v_existing_inv.delivery_fee_piasters,
      'totalPiasters', v_existing_inv.total_piasters,
      'paidPiasters', v_existing_inv.paid_piasters,
      'remainingPiasters', v_existing_inv.remaining_piasters
    );
  END IF;

  PERFORM public.assert_inventory_owned_by_wholesale();

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'INVALID_INVOICE_ITEMS';
  END IF;

  IF p_discount_bps < 0 OR p_discount_bps > 10000 THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT_BPS';
  END IF;

  IF p_delivery_fee_piasters < 0 OR p_delivery_fee_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_FEE';
  END IF;

  v_upfront := GREATEST(0, COALESCE(p_upfront_paid_piasters, 0));
  IF v_upfront > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_UPFRONT_PAYMENT';
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE id = 'main';
  v_max_disc_bps := COALESCE(v_settings.max_sales_discount_bps, 500);

  -- Lock customer row first to serialize concurrent invoices/payments for this customer
  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
  FOR UPDATE;

  IF NOT FOUND OR v_customer.is_active = false THEN
    RAISE EXCEPTION 'CUSTOMER_UNAVAILABLE:%', p_customer_id;
  END IF;

  SELECT COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint
  INTO v_auth_balance
  FROM public.customer_ledger_transactions
  WHERE customer_id = p_customer_id;

  -- Deterministically lock all referenced products in ascending ID order
  FOR v_lock_pid IN
    SELECT DISTINCT (elem->>'productId') AS pid
    FROM jsonb_array_elements(p_items) AS t(elem)
    ORDER BY pid
  LOOP
    PERFORM 1 FROM public.products WHERE id = v_lock_pid FOR UPDATE;
  END LOOP;

  IF p_discount_bps > v_max_disc_bps THEN
    IF v_actor.role NOT IN ('OWNER', 'MANAGER') OR COALESCE(trim(p_discount_override_reason), '') = '' THEN
      RAISE EXCEPTION 'DISCOUNT_APPROVAL_REQUIRED';
    END IF;
    v_discount_override := true;
    v_approval_reasons := array_append(v_approval_reasons, 'discount: ' || trim(p_discount_override_reason));
  END IF;

  v_invoice_id := 'inv-' || gen_random_uuid()::text;
  v_invoice_number := 'INV-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.invoice_number_seq')::text, 6, '0');

  -- Compute all items & deduct stock in deterministic loop
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    SELECT * INTO v_prod
    FROM public.products
    WHERE id = (v_item->>'productId')
    FOR UPDATE;

    IF NOT FOUND OR v_prod.is_active = false THEN
      RAISE EXCEPTION 'PRODUCT_UNAVAILABLE:%', (v_item->>'productId');
    END IF;

    v_qty := (v_item->>'quantity')::integer;
    IF v_qty IS NULL OR v_qty < 1 OR v_qty > 100000 THEN
      RAISE EXCEPTION 'INVALID_ITEM_QUANTITY';
    END IF;

    v_line_disc_bps := COALESCE((v_item->>'lineDiscountBps')::integer, 0);
    IF v_line_disc_bps < 0 OR v_line_disc_bps > 10000 THEN
      RAISE EXCEPTION 'INVALID_LINE_DISCOUNT_BPS';
    END IF;
    IF v_line_disc_bps > v_max_disc_bps THEN
      IF v_actor.role NOT IN ('OWNER', 'MANAGER') OR COALESCE(trim(p_discount_override_reason), '') = '' THEN
        RAISE EXCEPTION 'DISCOUNT_APPROVAL_REQUIRED';
      END IF;
      IF NOT v_discount_override THEN
        v_discount_override := true;
        v_approval_reasons := array_append(v_approval_reasons, 'discount: ' || trim(p_discount_override_reason));
      END IF;
    END IF;

    v_unit_id := NULLIF(COALESCE(v_item->>'unitId', ''), '');
    IF v_unit_id IS NOT NULL THEN
      SELECT * INTO v_unit
      FROM public.product_units
      WHERE id = v_unit_id AND product_id = v_prod.id AND is_active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND:%', v_unit_id;
      END IF;
      v_conv := v_unit.conversion_factor;
      v_unit_name := v_unit.unit_name;
      v_unit_price := v_unit.selling_price_piasters;
      v_price_source := 'unit';
    ELSE
      SELECT * INTO v_unit
      FROM public.product_units
      WHERE product_id = v_prod.id AND is_default = true AND is_active = true
      LIMIT 1;
      IF FOUND THEN
        v_unit_id := v_unit.id;
        v_conv := v_unit.conversion_factor;
        v_unit_name := v_unit.unit_name;
        v_unit_price := v_unit.selling_price_piasters;
        v_price_source := 'unit';
      ELSE
        v_conv := 1;
        v_unit_name := v_prod.base_unit;
        v_unit_price := GREATEST(1, COALESCE(NULLIF(v_prod.wholesale_price_piasters, 0), ROUND(v_prod.price * 100)::bigint));
        v_price_source := 'wholesale';
      END IF;
    END IF;

    -- Customer-specific price precedence
    SELECT cp.custom_price_piasters INTO v_custom_price
    FROM public.customer_prices cp
    WHERE cp.customer_id = p_customer_id
      AND cp.product_id = v_prod.id
      AND cp.is_active = true
      AND cp.unit_id = v_unit_id
    LIMIT 1;

    IF FOUND AND v_custom_price > 0 THEN
      v_unit_price := v_custom_price;
      v_price_source := 'customer_custom';
    ELSE
      SELECT cp.custom_price_piasters INTO v_custom_price
      FROM public.customer_prices cp
      WHERE cp.customer_id = p_customer_id
        AND cp.product_id = v_prod.id
        AND cp.is_active = true
        AND cp.unit_id IS NULL
      LIMIT 1;
      IF FOUND AND v_custom_price > 0 THEN
        v_unit_price := v_custom_price * v_conv;
        v_price_source := 'customer_custom';
      END IF;
    END IF;

    v_base_qty := v_qty::bigint * v_conv::bigint;

    IF v_prod.track_stock = true THEN
      v_prev_stock := v_prod.base_stock_quantity;
      v_new_stock := v_prev_stock - v_base_qty;

      IF v_new_stock < 0 THEN
        IF COALESCE(v_settings.allow_negative_stock, false) = true THEN
          v_neg_override_applied := true;
        ELSIF p_negative_stock_override = true AND v_actor.role IN ('OWNER', 'MANAGER') AND COALESCE(trim(p_negative_stock_override_reason), '') <> '' THEN
          v_neg_override_applied := true;
          v_approval_reasons := array_append(v_approval_reasons, 'neg_stock: ' || trim(p_negative_stock_override_reason));
        ELSE
          RAISE EXCEPTION 'INSUFFICIENT_STOCK:%', v_prod.id;
        END IF;
      END IF;

      PERFORM public.erp_apply_product_stock_update(
        v_prod.id,
        v_new_stock,
        (v_new_stock > 0 OR COALESCE(v_settings.allow_negative_stock, false)),
        NULL
      );

      v_stock_logs := v_stock_logs || jsonb_build_array(jsonb_build_object(
        'productId', v_prod.id,
        'delta', -v_base_qty,
        'prev', v_prev_stock,
        'next', v_new_stock,
        'cost', v_prod.purchase_cost_piasters
      ));
    END IF;

    v_line_gross := v_unit_price * v_qty::bigint;
    v_line_disc_amt := ((v_line_gross * v_line_disc_bps::bigint) + 5000) / 10000;
    v_line_net := GREATEST(0, v_line_gross - v_line_disc_amt);
    v_subtotal := v_subtotal + v_line_net;

    v_tax_bps := COALESCE(NULLIF(v_prod.tax_rate_bps, 0), v_settings.default_tax_rate_bps, 0);
    v_item_tax := ((v_line_net * v_tax_bps::bigint) + 5000) / 10000;
    v_tax_total := v_tax_total + v_item_tax;

    v_computed_items := v_computed_items || jsonb_build_array(jsonb_build_object(
      'id', 'invi-' || gen_random_uuid()::text,
      'productId', v_prod.id,
      'productName', COALESCE(NULLIF(v_prod.name_ar, ''), v_prod.name),
      'unitId', v_unit_id,
      'unitName', v_unit_name,
      'conv', v_conv,
      'qty', v_qty,
      'baseQty', v_base_qty,
      'unitPrice', v_unit_price,
      'costSnapshot', v_prod.purchase_cost_piasters * v_conv,
      'lineDiscBps', v_line_disc_bps,
      'lineDiscAmt', v_line_disc_amt,
      'lineNet', v_line_net,
      'priceSource', v_price_source
    ));
  END LOOP;

  v_inv_disc_amt := ((v_subtotal * p_discount_bps::bigint) + 5000) / 10000;
  IF v_subtotal > 0 AND v_inv_disc_amt > 0 THEN
    v_tax_total := (((v_subtotal - v_inv_disc_amt) * v_tax_total) + (v_subtotal / 2)) / v_subtotal;
  END IF;

  v_total := GREATEST(0, v_subtotal - v_inv_disc_amt) + v_tax_total + p_delivery_fee_piasters;

  IF v_upfront > v_total THEN
    RAISE EXCEPTION 'UPFRONT_EXCEEDS_INVOICE_TOTAL';
  END IF;

  v_remaining := v_total - v_upfront;

  v_projected_balance := v_auth_balance + v_remaining;
  IF v_remaining > 0 AND v_projected_balance > v_customer.credit_limit_piasters THEN
    IF v_actor.role NOT IN ('OWNER', 'MANAGER', 'ACCOUNTANT') OR COALESCE(trim(p_credit_override_reason), '') = '' THEN
      RAISE EXCEPTION 'CREDIT_LIMIT_EXCEEDED';
    END IF;
    v_credit_override := true;
    v_approval_reasons := array_append(v_approval_reasons, 'credit: ' || trim(p_credit_override_reason));
  END IF;

  v_status := CASE
    WHEN v_remaining = 0 THEN 'paid'
    WHEN v_upfront > 0 THEN 'partially_paid'
    ELSE 'confirmed'
  END;

  -- Insert finalized immutable invoice snapshot
  INSERT INTO public.invoices (
    id, invoice_number, sales_order_id, customer_id, status, delivery_status,
    subtotal_piasters, discount_bps, discount_total_piasters, tax_rate_bps,
    tax_total_piasters, delivery_fee_piasters, total_piasters, paid_piasters,
    returned_piasters, remaining_piasters, payment_terms_days, due_date,
    credit_override_applied, discount_override_applied, negative_stock_override_applied,
    approved_by_uid, approval_reason, notes, created_by_uid, idempotency_key
  ) VALUES (
    v_invoice_id, v_invoice_number, NULLIF(trim(COALESCE(p_sales_order_id, '')), ''),
    p_customer_id, v_status, 'pending',
    v_subtotal, p_discount_bps, v_inv_disc_amt, COALESCE(v_settings.default_tax_rate_bps, 0),
    v_tax_total, p_delivery_fee_piasters, v_total, v_upfront,
    0, v_remaining, v_customer.payment_terms_days,
    now() + make_interval(days => v_customer.payment_terms_days),
    v_credit_override, v_discount_override, v_neg_override_applied,
    CASE WHEN (v_credit_override OR v_discount_override OR v_neg_override_applied) THEN v_actor.uid::text ELSE '' END,
    array_to_string(v_approval_reasons, '; '),
    COALESCE(p_notes, ''), v_actor.uid::text, p_idempotency_key
  );

  -- Insert computed invoice items
  FOR v_comp_row IN SELECT value FROM jsonb_array_elements(v_computed_items) AS t(value)
  LOOP
    INSERT INTO public.invoice_items (
      id, invoice_id, product_id, product_name_snapshot, unit_id, unit_name_snapshot,
      conversion_factor, quantity, base_quantity, returned_base_quantity,
      unit_price_piasters, cost_price_snapshot_piasters, line_discount_bps,
      line_discount_piasters, line_total_piasters, price_source
    ) VALUES (
      v_comp_row->>'id', v_invoice_id, v_comp_row->>'productId', v_comp_row->>'productName',
      NULLIF(v_comp_row->>'unitId', ''), v_comp_row->>'unitName',
      (v_comp_row->>'conv')::integer, (v_comp_row->>'qty')::integer, (v_comp_row->>'baseQty')::bigint, 0,
      (v_comp_row->>'unitPrice')::bigint, (v_comp_row->>'costSnapshot')::bigint,
      (v_comp_row->>'lineDiscBps')::integer, (v_comp_row->>'lineDiscAmt')::bigint,
      (v_comp_row->>'lineNet')::bigint, v_comp_row->>'priceSource'
    );
  END LOOP;

  -- Insert stock movement logs
  FOR v_comp_row IN SELECT value FROM jsonb_array_elements(v_stock_logs) AS t(value)
  LOOP
    INSERT INTO public.stock_movements (
      id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty,
      unit_cost_piasters, reference_type, reference_id, reason, actor_uid
    ) VALUES (
      'stk-' || gen_random_uuid()::text, v_comp_row->>'productId', 'invoice_deduct',
      (v_comp_row->>'delta')::bigint, (v_comp_row->>'prev')::bigint, (v_comp_row->>'next')::bigint,
      (v_comp_row->>'cost')::bigint, 'invoice', v_invoice_id,
      format('Wholesale invoice %s', v_invoice_number), v_actor.uid::text
    );
  END LOOP;

  -- Post invoice debit to immutable customer sub-ledger
  IF v_total > 0 THEN
    INSERT INTO public.customer_ledger_transactions (
      id, customer_id, entry_type, debit_piasters, credit_piasters,
      reference_type, reference_id, description, actor_uid, idempotency_key
    ) VALUES (
      'led-' || gen_random_uuid()::text, p_customer_id, 'invoice_debit',
      v_total, 0, 'invoice', v_invoice_id,
      format('Sales invoice %s', v_invoice_number), v_actor.uid::text,
      'inv-deb-' || p_idempotency_key
    );
  END IF;

  -- Optional upfront payment
  IF v_upfront > 0 THEN
    v_payment_id := 'pay-' || gen_random_uuid()::text;
    v_payment_number := 'PAY-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.payment_number_seq')::text, 6, '0');

    INSERT INTO public.payments (
      id, payment_number, customer_id, invoice_id, amount_piasters, payment_method,
      source_type, notes, received_by_uid, idempotency_key
    ) VALUES (
      v_payment_id, v_payment_number, p_customer_id, v_invoice_id, v_upfront,
      COALESCE(NULLIF(p_payment_method, ''), 'cash'), 'invoice_upfront',
      format('Upfront payment on %s', v_invoice_number), v_actor.uid::text,
      'inv-pay-' || p_idempotency_key
    );

    INSERT INTO public.customer_ledger_transactions (
      id, customer_id, entry_type, debit_piasters, credit_piasters,
      reference_type, reference_id, description, actor_uid, idempotency_key
    ) VALUES (
      'led-' || gen_random_uuid()::text, p_customer_id, 'payment_credit',
      0, v_upfront, 'payment', v_payment_id,
      format('Payment %s for invoice %s', v_payment_number, v_invoice_number), v_actor.uid::text,
      'inv-pay-led-' || p_idempotency_key
    );

    IF COALESCE(NULLIF(p_payment_method, ''), 'cash') = 'cash' THEN
      INSERT INTO public.cash_register_entries (
        id, entry_type, direction, amount_piasters, reference_type, reference_id,
        description, actor_uid, idempotency_key
      ) VALUES (
        'cash-' || gen_random_uuid()::text, 'customer_payment', 'in', v_upfront,
        'payment', v_payment_id,
        format('Upfront cash receipt for %s', v_invoice_number), v_actor.uid::text,
        'inv-cash-' || p_idempotency_key
      );
    END IF;
  END IF;

  -- Update linked sales order if present
  IF NULLIF(trim(COALESCE(p_sales_order_id, '')), '') IS NOT NULL THEN
    UPDATE public.sales_orders
    SET status = 'confirmed', converted_invoice_id = v_invoice_id, updated_at = now()
    WHERE id = p_sales_order_id;
  END IF;

  -- Synchronize customer cached aggregates cleanly via internal role gate
  PERFORM public.erp_apply_customer_ledger_update(
    p_customer_id,
    v_auth_balance + v_remaining,
    v_customer.total_purchases_piasters + v_total,
    v_customer.total_payments_piasters + v_upfront,
    NULL
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    CASE WHEN (v_credit_override OR v_discount_override OR v_neg_override_applied)
         THEN 'INVOICE_CONFIRMED_WITH_OVERRIDE' ELSE 'INVOICE_CONFIRMED' END,
    'invoice', v_invoice_id,
    format('Confirmed invoice %s total=%s paid=%s', v_invoice_number, v_total, v_upfront),
    jsonb_build_object(
      'invoiceNumber', v_invoice_number,
      'customerId', p_customer_id,
      'totalPiasters', v_total,
      'upfrontPaidPiasters', v_upfront,
      'creditOverride', v_credit_override,
      'discountOverride', v_discount_override,
      'negativeStockOverride', v_neg_override_applied,
      'approvalReason', array_to_string(v_approval_reasons, '; ')
    )
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'invoiceId', v_invoice_id,
    'invoiceNumber', v_invoice_number,
    'status', v_status,
    'subtotalPiasters', v_subtotal,
    'discountTotalPiasters', v_inv_disc_amt,
    'taxTotalPiasters', v_tax_total,
    'deliveryFeePiasters', p_delivery_fee_piasters,
    'totalPiasters', v_total,
    'paidPiasters', v_upfront,
    'remainingPiasters', v_remaining
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 5: Record Direct Customer Payment Atomic (Office / Bank / Transfer)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_payment_atomic(
  p_actor_uid uuid,
  p_customer_id text,
  p_amount_piasters bigint,
  p_payment_method text,
  p_invoice_id text DEFAULT NULL,
  p_reference_number text DEFAULT '',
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
  v_existing_pay public.payments%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_auth_balance bigint;
  v_payment_id text;
  v_payment_number text;
  v_new_paid bigint;
  v_new_remaining bigint;
  v_new_inv_status text;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT', 'SALES_EMPLOYEE']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT * INTO v_existing_pay
  FROM public.payments
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'paymentId', v_existing_pay.id,
      'paymentNumber', v_existing_pay.payment_number,
      'amountPiasters', v_existing_pay.amount_piasters
    );
  END IF;

  IF p_amount_piasters <= 0 OR p_amount_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_AMOUNT';
  END IF;

  IF p_payment_method NOT IN ('cash', 'bank_transfer', 'vodafone_cash', 'cheque') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD';
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;

  SELECT COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint
  INTO v_auth_balance
  FROM public.customer_ledger_transactions
  WHERE customer_id = p_customer_id;

  IF NULLIF(trim(COALESCE(p_invoice_id, '')), '') IS NOT NULL THEN
    SELECT * INTO v_invoice
    FROM public.invoices
    WHERE id = p_invoice_id AND customer_id = p_customer_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVOICE_NOT_FOUND:%', p_invoice_id;
    END IF;
    IF v_invoice.status IN ('cancelled', 'returned') THEN
      RAISE EXCEPTION 'INVOICE_CLOSED_FOR_PAYMENT';
    END IF;
    IF p_amount_piasters > v_invoice.remaining_piasters THEN
      RAISE EXCEPTION 'OVERPAYMENT_NOT_ALLOWED';
    END IF;

    v_new_paid := v_invoice.paid_piasters + p_amount_piasters;
    v_new_remaining := v_invoice.remaining_piasters - p_amount_piasters;
    v_new_inv_status := CASE
      WHEN v_new_remaining = 0 AND v_invoice.returned_piasters = 0 THEN 'paid'
      WHEN v_invoice.returned_piasters > 0 THEN v_invoice.status
      ELSE 'partially_paid'
    END;

    PERFORM public.erp_apply_invoice_financial_update(
      v_invoice.id,
      v_new_inv_status,
      v_new_paid,
      NULL,
      v_new_remaining,
      NULL,
      NULL,
      NULL
    );
  END IF;

  v_payment_id := 'pay-' || gen_random_uuid()::text;
  v_payment_number := 'PAY-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.payment_number_seq')::text, 6, '0');

  INSERT INTO public.payments (
    id, payment_number, customer_id, invoice_id, amount_piasters, payment_method,
    source_type, reference_number, notes, received_by_uid, idempotency_key
  ) VALUES (
    v_payment_id, v_payment_number, p_customer_id, NULLIF(trim(COALESCE(p_invoice_id, '')), ''),
    p_amount_piasters, p_payment_method, 'office', COALESCE(trim(p_reference_number), ''),
    COALESCE(p_notes, ''), v_actor.uid::text, p_idempotency_key
  );

  INSERT INTO public.customer_ledger_transactions (
    id, customer_id, entry_type, debit_piasters, credit_piasters,
    reference_type, reference_id, description, actor_uid, idempotency_key
  ) VALUES (
    'led-' || gen_random_uuid()::text, p_customer_id, 'payment_credit',
    0, p_amount_piasters, 'payment', v_payment_id,
    format('Customer payment %s (%s)', v_payment_number, p_payment_method),
    v_actor.uid::text, 'pay-led-' || p_idempotency_key
  );

  IF p_payment_method = 'cash' THEN
    INSERT INTO public.cash_register_entries (
      id, entry_type, direction, amount_piasters, reference_type, reference_id,
      description, actor_uid, idempotency_key
    ) VALUES (
      'cash-' || gen_random_uuid()::text, 'customer_payment', 'in', p_amount_piasters,
      'payment', v_payment_id,
      format('Office cash receipt %s', v_payment_number),
      v_actor.uid::text, 'pay-cash-' || p_idempotency_key
    );
  END IF;

  PERFORM public.erp_apply_customer_ledger_update(
    p_customer_id,
    v_auth_balance - p_amount_piasters,
    NULL,
    v_customer.total_payments_piasters + p_amount_piasters,
    NULL
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'PAYMENT_RECORDED', 'payment', v_payment_id,
    format('Recorded payment %s of %s piasters', v_payment_number, p_amount_piasters),
    jsonb_build_object('paymentNumber', v_payment_number, 'customerId', p_customer_id, 'invoiceId', p_invoice_id, 'amountPiasters', p_amount_piasters)
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'paymentId', v_payment_id,
    'paymentNumber', v_payment_number,
    'amountPiasters', p_amount_piasters,
    'newCustomerBalancePiasters', v_auth_balance - p_amount_piasters
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 6: Assign Driver Delivery Atomic
-- ----------------------------------------------------------------------------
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

  UPDATE public.invoices
  SET delivery_status = 'assigned', updated_at = now()
  WHERE id = v_invoice.id;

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

-- ----------------------------------------------------------------------------
-- RPC 7: Update Delivery Status Atomic (Driver collection -> Held Cash ONLY)
-- ----------------------------------------------------------------------------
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

    UPDATE public.invoices
    SET delivery_status = 'delivered', updated_at = now()
    WHERE id = v_delivery.invoice_id;

    -- CRITICAL: Driver collection adds to driver.held_cash_piasters ONLY.
    -- It does NOT credit company cash_register_entries or reduce customer/invoice balance
    -- until the accountant reconciles the physical handover.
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
    UPDATE public.invoices SET delivery_status = 'out_for_delivery', updated_at = now() WHERE id = v_delivery.invoice_id;
  ELSE
    IF COALESCE(trim(p_failure_reason), '') = '' THEN
      RAISE EXCEPTION 'FAILURE_REASON_REQUIRED';
    END IF;
    UPDATE public.deliveries
    SET status = 'failed', failure_reason = trim(p_failure_reason), updated_at = now()
    WHERE id = v_delivery.id;
    UPDATE public.invoices SET delivery_status = 'failed', updated_at = now() WHERE id = v_delivery.invoice_id;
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
-- RPC 8: Submit Driver Cash Handover Atomic (Pending Accountant Reconciliation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_driver_cash_handover_atomic(
  p_actor_uid uuid,
  p_driver_id text,
  p_amount_piasters bigint,
  p_delivery_id text DEFAULT NULL,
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
  v_existing public.driver_cash_handovers%ROWTYPE;
  v_driver public.drivers%ROWTYPE;
  v_delivery public.deliveries%ROWTYPE;
  v_handover_id text;
  v_handover_number text;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT', 'DRIVER']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT * INTO v_existing
  FROM public.driver_cash_handovers
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'handoverId', v_existing.id,
      'handoverNumber', v_existing.handover_number,
      'handedOverPiasters', v_existing.handed_over_piasters,
      'status', v_existing.status
    );
  END IF;

  IF p_amount_piasters <= 0 OR p_amount_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_HANDOVER_AMOUNT';
  END IF;

  SELECT * INTO v_driver FROM public.drivers WHERE id = p_driver_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DRIVER_NOT_FOUND:%', p_driver_id;
  END IF;

  IF v_actor.role = 'DRIVER' AND v_driver.user_uid IS DISTINCT FROM v_actor.uid THEN
    RAISE EXCEPTION 'FORBIDDEN_OTHER_DRIVER_HANDOVER';
  END IF;

  IF p_amount_piasters > v_driver.held_cash_piasters THEN
    RAISE EXCEPTION 'INSUFFICIENT_DRIVER_HELD_CASH';
  END IF;

  IF NULLIF(trim(COALESCE(p_delivery_id, '')), '') IS NOT NULL THEN
    SELECT * INTO v_delivery
    FROM public.deliveries
    WHERE id = p_delivery_id AND driver_id = p_driver_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'DELIVERY_NOT_FOUND_FOR_DRIVER';
    END IF;
  END IF;

  v_handover_id := 'hov-' || gen_random_uuid()::text;
  v_handover_number := 'HOV-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.handover_number_seq')::text, 6, '0');

  INSERT INTO public.driver_cash_handovers (
    id, handover_number, driver_id, delivery_id, handed_over_piasters,
    status, submitted_by_uid, notes, idempotency_key
  ) VALUES (
    v_handover_id, v_handover_number, p_driver_id, NULLIF(trim(COALESCE(p_delivery_id, '')), ''),
    p_amount_piasters, 'pending_reconciliation', v_actor.uid::text,
    COALESCE(p_notes, ''), p_idempotency_key
  );

  UPDATE public.drivers
  SET
    held_cash_piasters = held_cash_piasters - p_amount_piasters,
    total_handed_over_piasters = total_handed_over_piasters + p_amount_piasters,
    updated_at = now()
  WHERE id = p_driver_id;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'DRIVER_CASH_HANDOVER_SUBMITTED', 'driver_cash_handover', v_handover_id,
    format('Driver %s handed over %s piasters (%s)', v_driver.full_name, p_amount_piasters, v_handover_number),
    jsonb_build_object('driverId', p_driver_id, 'handedOverPiasters', p_amount_piasters, 'deliveryId', p_delivery_id)
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'handoverId', v_handover_id,
    'handoverNumber', v_handover_number,
    'handedOverPiasters', p_amount_piasters,
    'status', 'pending_reconciliation',
    'remainingDriverHeldCashPiasters', v_driver.held_cash_piasters - p_amount_piasters
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 9: Reconcile Driver Cash Handover Atomic (ONLY Accountant/Manager/Owner)
-- Moves reconciled funds into company cash_register_entries & settles invoice/ledger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_driver_cash_handover_atomic(
  p_actor_uid uuid,
  p_handover_id text,
  p_reconciled_piasters bigint,
  p_allocations jsonb DEFAULT '[]'::jsonb,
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
  v_handover public.driver_cash_handovers%ROWTYPE;
  v_delivery public.deliveries%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_alloc_list jsonb;
  v_alloc jsonb;
  v_alloc_sum bigint := 0;
  v_alloc_amt bigint;
  v_auth_balance bigint;
  v_payment_id text;
  v_payment_number text;
  v_new_paid bigint;
  v_new_remaining bigint;
  v_variance bigint;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT']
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

  SELECT * INTO v_handover
  FROM public.driver_cash_handovers
  WHERE id = p_handover_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'HANDOVER_NOT_FOUND:%', p_handover_id;
  END IF;
  IF v_handover.status <> 'pending_reconciliation' THEN
    RAISE EXCEPTION 'HANDOVER_ALREADY_RECONCILED';
  END IF;

  IF p_reconciled_piasters <= 0 OR p_reconciled_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_RECONCILED_AMOUNT';
  END IF;

  -- Build allocation array (if caller left empty and handover links a delivery_id, allocate to it)
  IF jsonb_typeof(p_allocations) = 'array' AND jsonb_array_length(p_allocations) > 0 THEN
    v_alloc_list := p_allocations;
  ELSIF v_handover.delivery_id IS NOT NULL THEN
    v_alloc_list := jsonb_build_array(jsonb_build_object(
      'deliveryId', v_handover.delivery_id,
      'amountPiasters', p_reconciled_piasters
    ));
  ELSE
    v_alloc_list := '[]'::jsonb;
  END IF;

  v_variance := p_reconciled_piasters - v_handover.handed_over_piasters;

  UPDATE public.driver_cash_handovers
  SET
    reconciled_piasters = p_reconciled_piasters,
    variance_piasters = v_variance,
    status = 'reconciled',
    reconciled_by_uid = v_actor.uid::text,
    reconciled_at = now(),
    notes = CASE WHEN COALESCE(trim(p_notes), '') <> '' THEN trim(p_notes) ELSE notes END
  WHERE id = v_handover.id;

  -- NOW company cash register increases
  INSERT INTO public.cash_register_entries (
    id, entry_type, direction, amount_piasters, reference_type, reference_id,
    description, actor_uid, idempotency_key
  ) VALUES (
    'cash-' || gen_random_uuid()::text, 'driver_handover_reconciled', 'in',
    p_reconciled_piasters, 'driver_cash_handover', v_handover.id,
    format('Reconciled driver handover %s', v_handover.handover_number),
    v_actor.uid::text, 'hov-cash-' || p_idempotency_key
  );

  -- Allocate reconciled funds across deliveries -> invoices -> customer ledger
  FOR v_alloc IN SELECT value FROM jsonb_array_elements(v_alloc_list) AS t(value)
  LOOP
    v_alloc_amt := (v_alloc->>'amountPiasters')::bigint;
    IF v_alloc_amt IS NULL OR v_alloc_amt <= 0 THEN
      RAISE EXCEPTION 'INVALID_ALLOCATION_AMOUNT';
    END IF;
    v_alloc_sum := v_alloc_sum + v_alloc_amt;
    IF v_alloc_sum > p_reconciled_piasters THEN
      RAISE EXCEPTION 'ALLOCATIONS_EXCEED_RECONCILED_AMOUNT';
    END IF;

    SELECT * INTO v_delivery
    FROM public.deliveries
    WHERE id = (v_alloc->>'deliveryId') AND driver_id = v_handover.driver_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ALLOCATION_DELIVERY_NOT_FOUND';
    END IF;

    IF (v_delivery.reconciled_by_accountant_piasters + v_alloc_amt) > v_delivery.collected_by_driver_piasters THEN
      RAISE EXCEPTION 'ALLOCATION_EXCEEDS_DRIVER_COLLECTION';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = v_delivery.customer_id FOR UPDATE;
    SELECT * INTO v_invoice FROM public.invoices WHERE id = v_delivery.invoice_id FOR UPDATE;

    IF v_alloc_amt > v_invoice.remaining_piasters THEN
      RAISE EXCEPTION 'ALLOCATION_EXCEEDS_INVOICE_REMAINING';
    END IF;

    UPDATE public.deliveries
    SET
      reconciled_by_accountant_piasters = reconciled_by_accountant_piasters + v_alloc_amt,
      updated_at = now()
    WHERE id = v_delivery.id;

    v_new_paid := v_invoice.paid_piasters + v_alloc_amt;
    v_new_remaining := v_invoice.remaining_piasters - v_alloc_amt;

    PERFORM public.erp_apply_invoice_financial_update(
      v_invoice.id,
      CASE
        WHEN v_new_remaining = 0 AND v_invoice.returned_piasters = 0 THEN 'paid'
        WHEN v_invoice.returned_piasters > 0 THEN v_invoice.status
        ELSE 'partially_paid'
      END,
      v_new_paid,
      NULL,
      v_new_remaining,
      NULL,
      NULL,
      NULL
    );

    v_payment_id := 'pay-' || gen_random_uuid()::text;
    v_payment_number := 'PAY-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.payment_number_seq')::text, 6, '0');

    INSERT INTO public.payments (
      id, payment_number, customer_id, invoice_id, amount_piasters, payment_method,
      source_type, handover_id, notes, received_by_uid, idempotency_key
    ) VALUES (
      v_payment_id, v_payment_number, v_delivery.customer_id, v_invoice.id,
      v_alloc_amt, 'driver_handover', 'driver_handover', v_handover.id,
      format('Reconciled from driver handover %s', v_handover.handover_number),
      v_actor.uid::text, 'hov-pay-' || v_delivery.id || '-' || p_idempotency_key
    );

    INSERT INTO public.customer_ledger_transactions (
      id, customer_id, entry_type, debit_piasters, credit_piasters,
      reference_type, reference_id, description, actor_uid, idempotency_key
    ) VALUES (
      'led-' || gen_random_uuid()::text, v_delivery.customer_id, 'payment_credit',
      0, v_alloc_amt, 'payment', v_payment_id,
      format('Driver handover payment %s (%s)', v_payment_number, v_handover.handover_number),
      v_actor.uid::text, 'hov-led-' || v_delivery.id || '-' || p_idempotency_key
    );

    SELECT COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint
    INTO v_auth_balance
    FROM public.customer_ledger_transactions
    WHERE customer_id = v_delivery.customer_id;

    PERFORM public.erp_apply_customer_ledger_update(
      v_delivery.customer_id,
      v_auth_balance,
      NULL,
      v_customer.total_payments_piasters + v_alloc_amt,
      NULL
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'DRIVER_CASH_HANDOVER_RECONCILED', 'driver_cash_handover', v_handover.id,
    format('Reconciled %s for %s piasters (variance %s)', v_handover.handover_number, p_reconciled_piasters, v_variance),
    jsonb_build_object('reconciledPiasters', p_reconciled_piasters, 'variancePiasters', v_variance, 'allocatedPiasters', v_alloc_sum)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'handoverId', v_handover.id,
    'handoverNumber', v_handover.handover_number,
    'reconciledPiasters', p_reconciled_piasters,
    'variancePiasters', v_variance,
    'allocatedPiasters', v_alloc_sum
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'reconcile_driver_cash_handover_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 10: Cancel Confirmed Invoice Before Fulfillment Atomic
-- Preserves invoice document; restores stock & posts reversing ledger credit
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_confirmed_invoice_atomic(
  p_actor_uid uuid,
  p_invoice_id text,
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
  v_existing_resp jsonb;
  v_invoice public.invoices%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_delivery public.deliveries%ROWTYPE;
  v_item record;
  v_prod public.products%ROWTYPE;
  v_prev_qty bigint;
  v_new_qty bigint;
  v_auth_balance bigint;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT']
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

  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'CANCELLATION_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND:%', p_invoice_id;
  END IF;

  IF v_invoice.status IN ('cancelled', 'partially_returned', 'returned') THEN
    RAISE EXCEPTION 'INVOICE_CANNOT_BE_CANCELLED_IN_STATUS:%', v_invoice.status;
  END IF;
  IF v_invoice.delivery_status = 'delivered' THEN
    RAISE EXCEPTION 'DELIVERED_INVOICE_MUST_USE_RETURN';
  END IF;

  SELECT * INTO v_delivery FROM public.deliveries WHERE invoice_id = v_invoice.id FOR UPDATE;
  IF FOUND THEN
    IF v_delivery.collected_by_driver_piasters > 0 THEN
      RAISE EXCEPTION 'CANNOT_CANCEL_AFTER_DRIVER_COLLECTION';
    END IF;
    UPDATE public.deliveries
    SET status = 'cancelled', updated_at = now()
    WHERE id = v_delivery.id;
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = v_invoice.customer_id FOR UPDATE;

  -- Restore stock in deterministic product order
  FOR v_item IN
    SELECT ii.product_id, SUM(ii.base_quantity)::bigint AS restore_base_qty
    FROM public.invoice_items ii
    WHERE ii.invoice_id = v_invoice.id
    GROUP BY ii.product_id
    ORDER BY ii.product_id
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = v_item.product_id FOR UPDATE;
    IF v_prod.track_stock = true THEN
      v_prev_qty := v_prod.base_stock_quantity;
      v_new_qty := v_prev_qty + v_item.restore_base_qty;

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
        'stk-' || gen_random_uuid()::text, v_prod.id, 'invoice_cancel_restore',
        v_item.restore_base_qty, v_prev_qty, v_new_qty, v_prod.purchase_cost_piasters,
        'invoice', v_invoice.id,
        format('Cancelled invoice %s: %s', v_invoice.invoice_number, trim(p_reason)),
        v_actor.uid::text
      );
    END IF;
  END LOOP;

  -- Post reversing credit entry in immutable ledger
  IF v_invoice.total_piasters > 0 THEN
    INSERT INTO public.customer_ledger_transactions (
      id, customer_id, entry_type, debit_piasters, credit_piasters,
      reference_type, reference_id, description, actor_uid, idempotency_key
    ) VALUES (
      'led-' || gen_random_uuid()::text, v_invoice.customer_id, 'invoice_cancel_credit',
      0, v_invoice.total_piasters, 'invoice', v_invoice.id,
      format('Cancellation reversal for %s: %s', v_invoice.invoice_number, trim(p_reason)),
      v_actor.uid::text, 'inv-can-' || p_idempotency_key
    );
  END IF;

  PERFORM public.erp_apply_invoice_financial_update(
    v_invoice.id,
    'cancelled',
    NULL,
    NULL,
    0,
    'cancelled',
    v_actor.uid::text,
    trim(p_reason)
  );

  SELECT COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint
  INTO v_auth_balance
  FROM public.customer_ledger_transactions
  WHERE customer_id = v_invoice.customer_id;

  PERFORM public.erp_apply_customer_ledger_update(
    v_invoice.customer_id,
    v_auth_balance,
    GREATEST(0, v_customer.total_purchases_piasters - v_invoice.total_piasters),
    NULL,
    NULL
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'INVOICE_CANCELLED', 'invoice', v_invoice.id,
    format('Cancelled invoice %s: %s', v_invoice.invoice_number, trim(p_reason)),
    jsonb_build_object('invoiceNumber', v_invoice.invoice_number, 'reversedTotalPiasters', v_invoice.total_piasters)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'invoiceId', v_invoice.id,
    'invoiceNumber', v_invoice.invoice_number,
    'status', 'cancelled',
    'reversedTotalPiasters', v_invoice.total_piasters,
    'newCustomerBalancePiasters', v_auth_balance
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'cancel_confirmed_invoice_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 11: Process Full / Partial / Damaged Return Atomic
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

  v_new_remaining := GREATEST(0, v_invoice.total_piasters - v_invoice.paid_piasters - (v_invoice.returned_piasters + v_total_refund));
  v_new_inv_status := CASE WHEN v_unreturned_count = 0 THEN 'returned' ELSE 'partially_returned' END;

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
    jsonb_build_object('invoiceId', v_invoice.id, 'totalReturnPiasters', v_total_refund, 'refundMode', p_refund_mode, 'hasDamaged', v_has_damaged)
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
-- RPC 12: Authorized Manual Customer Financial Adjustment Atomic
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_financial_adjustment_atomic(
  p_actor_uid uuid,
  p_customer_id text,
  p_direction text,
  p_amount_piasters bigint,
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
  v_existing_resp jsonb;
  v_customer public.customers%ROWTYPE;
  v_entry_type text;
  v_debit bigint := 0;
  v_credit bigint := 0;
  v_auth_balance bigint;
  v_led_id text;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT']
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

  IF p_direction NOT IN ('debit', 'credit') OR p_amount_piasters <= 0 OR p_amount_piasters > 100000000000 OR COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'INVALID_FINANCIAL_ADJUSTMENT';
  END IF;

  SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;

  IF p_direction = 'debit' THEN
    v_entry_type := 'manual_adjustment_debit';
    v_debit := p_amount_piasters;
  ELSE
    v_entry_type := 'manual_adjustment_credit';
    v_credit := p_amount_piasters;
  END IF;

  v_led_id := 'led-' || gen_random_uuid()::text;
  INSERT INTO public.customer_ledger_transactions (
    id, customer_id, entry_type, debit_piasters, credit_piasters,
    reference_type, reference_id, description, actor_uid, idempotency_key
  ) VALUES (
    v_led_id, p_customer_id, v_entry_type, v_debit, v_credit,
    'financial_adjustment', v_led_id, trim(p_reason), v_actor.uid::text,
    'adj-' || p_idempotency_key
  );

  SELECT COALESCE(SUM(debit_piasters - credit_piasters), 0)::bigint
  INTO v_auth_balance
  FROM public.customer_ledger_transactions
  WHERE customer_id = p_customer_id;

  PERFORM public.erp_apply_customer_ledger_update(
    p_customer_id,
    v_auth_balance,
    NULL,
    NULL,
    NULL
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'CUSTOMER_FINANCIAL_ADJUSTMENT', 'customer', p_customer_id,
    format('Financial %s adjustment %s piasters: %s', p_direction, p_amount_piasters, trim(p_reason)),
    jsonb_build_object('direction', p_direction, 'amountPiasters', p_amount_piasters, 'newBalancePiasters', v_auth_balance)
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'ledgerEntryId', v_led_id,
    'newCustomerBalancePiasters', v_auth_balance
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'record_financial_adjustment_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 13: Record Operating Expense & Optional Cash Register Outflow Atomic
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_expense_atomic(
  p_actor_uid uuid,
  p_category text,
  p_description text,
  p_amount_piasters bigint,
  p_payment_source text DEFAULT 'cash_register',
  p_expense_date date DEFAULT CURRENT_DATE,
  p_idempotency_key text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_existing public.expenses%ROWTYPE;
  v_exp_id text;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT']
  );

  IF COALESCE(trim(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('erp_idem:' || p_idempotency_key));

  SELECT * INTO v_existing FROM public.expenses WHERE idempotency_key = p_idempotency_key LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'expenseId', v_existing.id,
      'amountPiasters', v_existing.amount_piasters
    );
  END IF;

  IF COALESCE(trim(p_category), '') = '' OR COALESCE(trim(p_description), '') = '' OR p_amount_piasters <= 0 THEN
    RAISE EXCEPTION 'INVALID_EXPENSE_INPUT';
  END IF;

  v_exp_id := 'exp-' || gen_random_uuid()::text;
  INSERT INTO public.expenses (
    id, category, description, amount_piasters, payment_source, expense_date,
    recorded_by_uid, idempotency_key
  ) VALUES (
    v_exp_id, trim(p_category), trim(p_description), p_amount_piasters,
    COALESCE(NULLIF(p_payment_source, ''), 'cash_register'),
    COALESCE(p_expense_date, CURRENT_DATE), v_actor.uid::text, p_idempotency_key
  );

  IF COALESCE(NULLIF(p_payment_source, ''), 'cash_register') = 'cash_register' THEN
    INSERT INTO public.cash_register_entries (
      id, entry_type, direction, amount_piasters, reference_type, reference_id,
      description, actor_uid, idempotency_key
    ) VALUES (
      'cash-' || gen_random_uuid()::text, 'expense_outflow', 'out', p_amount_piasters,
      'expense', v_exp_id, trim(p_category) || ': ' || trim(p_description),
      v_actor.uid::text, 'exp-cash-' || p_idempotency_key
    );
  END IF;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'EXPENSE_RECORDED', 'expense', v_exp_id,
    format('Recorded expense %s: %s piasters', trim(p_category), p_amount_piasters),
    jsonb_build_object('category', trim(p_category), 'amountPiasters', p_amount_piasters, 'paymentSource', p_payment_source)
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'expenseId', v_exp_id,
    'amountPiasters', p_amount_piasters
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 14: Close Daily Cash Register Atomic
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_cash_register_atomic(
  p_actor_uid uuid,
  p_closing_date date,
  p_counted_cash_piasters bigint,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_expected bigint;
  v_variance bigint;
  v_closing_id text;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'ACCOUNTANT']
  );

  IF p_counted_cash_piasters < 0 THEN
    RAISE EXCEPTION 'INVALID_COUNTED_CASH';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE -amount_piasters END), 0)::bigint
  INTO v_expected
  FROM public.cash_register_entries
  WHERE created_at::date <= p_closing_date;

  v_variance := p_counted_cash_piasters - v_expected;
  v_closing_id := 'cls-' || gen_random_uuid()::text;

  INSERT INTO public.cash_register_closings (
    id, closing_date, expected_cash_piasters, counted_cash_piasters,
    variance_piasters, notes, closed_by_uid
  ) VALUES (
    v_closing_id, p_closing_date, v_expected, p_counted_cash_piasters,
    v_variance, COALESCE(p_notes, ''), v_actor.uid::text
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'CASH_REGISTER_CLOSED', 'cash_register_closing', v_closing_id,
    format('Closed cash register for %s (expected=%s counted=%s variance=%s)', p_closing_date, v_expected, p_counted_cash_piasters, v_variance),
    jsonb_build_object('closingDate', p_closing_date, 'expected', v_expected, 'counted', p_counted_cash_piasters, 'variance', v_variance)
  );

  RETURN jsonb_build_object(
    'closingId', v_closing_id,
    'closingDate', p_closing_date,
    'expectedCashPiasters', v_expected,
    'countedCashPiasters', p_counted_cash_piasters,
    'variancePiasters', v_variance
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Security Hardening: Lock Down RPC Execution Strictly to service_role
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.assert_erp_actor_permission(uuid, text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assert_inventory_owned_by_wholesale() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp_apply_product_stock_update(text, bigint, boolean, bigint) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_customer_ledger_update(text, bigint, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_invoice_financial_update(text, text, bigint, bigint, bigint, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reconcile_customer_balance(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_customer_atomic(uuid, text, text, text, text, text, text, text, bigint, integer, bigint, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.receive_stock_purchase_atomic(uuid, text, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.adjust_stock_atomic(uuid, text, bigint, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_invoice_atomic(uuid, text, jsonb, integer, bigint, bigint, text, text, text, boolean, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_payment_atomic(uuid, text, bigint, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_driver_delivery_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_delivery_status_atomic(uuid, text, text, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_driver_cash_handover_atomic(uuid, text, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reconcile_driver_cash_handover_atomic(uuid, text, bigint, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_confirmed_invoice_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.process_return_atomic(uuid, text, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_financial_adjustment_atomic(uuid, text, text, bigint, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_expense_atomic(uuid, text, text, bigint, text, date, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.close_cash_register_atomic(uuid, date, bigint, text) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  EXECUTE format(
    'GRANT EXECUTE ON FUNCTION public.erp_apply_product_stock_update(text, bigint, boolean, bigint) TO %I',
    current_user
  );
  EXECUTE format(
    'GRANT EXECUTE ON FUNCTION public.erp_apply_customer_ledger_update(text, bigint, bigint, bigint, bigint) TO %I',
    current_user
  );
  EXECUTE format(
    'GRANT EXECUTE ON FUNCTION public.erp_apply_invoice_financial_update(text, text, bigint, bigint, bigint, text, text, text) TO %I',
    current_user
  );
END $$;
GRANT EXECUTE ON FUNCTION public.assert_erp_actor_permission(uuid, text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.assert_inventory_owned_by_wholesale() TO service_role, erp_inventory_writer;
GRANT EXECUTE ON FUNCTION public.reconcile_customer_balance(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_customer_atomic(uuid, text, text, text, text, text, text, text, bigint, integer, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.receive_stock_purchase_atomic(uuid, text, text, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.adjust_stock_atomic(uuid, text, bigint, text, text, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_invoice_atomic(uuid, text, jsonb, integer, bigint, bigint, text, text, text, boolean, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_payment_atomic(uuid, text, bigint, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.assign_driver_delivery_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_delivery_status_atomic(uuid, text, text, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_driver_cash_handover_atomic(uuid, text, bigint, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_driver_cash_handover_atomic(uuid, text, bigint, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_confirmed_invoice_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.process_return_atomic(uuid, text, jsonb, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_financial_adjustment_atomic(uuid, text, text, bigint, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_expense_atomic(uuid, text, text, bigint, text, date, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.close_cash_register_atomic(uuid, date, bigint, text) TO service_role;
