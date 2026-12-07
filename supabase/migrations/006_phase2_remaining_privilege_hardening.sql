-- ============================================================================
-- Migration 006: Phase 2 Final Privilege & Audit Hardening
-- Additive security remediation on top of 001..005:
--   1. public.sales_orders & public.sales_order_items:
--      * Revokes direct INSERT/UPDATE/DELETE/TRUNCATE from service_role (SELECT only).
--      * Enforces erp_ledger_writer ownership & lifecycle/finality trigger guards.
--      * Adds audited RPCs: create_sales_order_atomic, update_sales_order_atomic,
--        cancel_sales_order_atomic.
--      * Updates confirm_invoice_atomic to lock sales_orders FOR UPDATE early and
--        transition via erp_apply_sales_order_conversion (erp_ledger_writer).
--   2. High-risk secondary tables & columns:
--      * public.customers: removes credit_limit_piasters & payment_terms_days from
--        direct service_role UPDATE; protects via erp_guard_customer_cached_aggregates
--        and audited update_customer_credit_terms_atomic RPC.
--      * public.drivers: revokes direct INSERT/DELETE/TRUNCATE and user_uid UPDATE
--        from service_role; adds driver identity guard & upsert_driver_atomic RPC.
--      * public.customer_prices: revokes direct INSERT/UPDATE/DELETE/TRUNCATE from
--        service_role; adds trigger + TRUNCATE guard and audited
--        upsert_customer_price_atomic / deactivate_customer_price_atomic RPCs.
--      * public.product_units: revokes direct INSERT/UPDATE/DELETE/TRUNCATE from
--        service_role; adds trigger + TRUNCATE guard (locking conversion_factor
--        once referenced by invoices/purchases/returns/orders) and audited
--        upsert_product_unit_atomic / deactivate_product_unit_atomic RPCs.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Ensure erp_ledger_writer Role Membership & Narrow Table Grants + RLS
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

-- Narrow grants for erp_ledger_writer
GRANT SELECT, UPDATE (credit_limit_piasters, payment_terms_days, updated_at)
  ON TABLE public.customers TO erp_ledger_writer;

GRANT SELECT, INSERT, UPDATE
  ON TABLE public.sales_orders TO erp_ledger_writer;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.sales_order_items TO erp_ledger_writer;

GRANT SELECT, INSERT, UPDATE (id, user_uid, full_name, phone, vehicle_info, is_active, updated_at)
  ON TABLE public.drivers TO erp_ledger_writer;

GRANT SELECT, INSERT, UPDATE
  ON TABLE public.customer_prices TO erp_ledger_writer;

GRANT SELECT, INSERT, UPDATE
  ON TABLE public.product_units TO erp_ledger_writer;

-- RLS policies for erp_ledger_writer on newly protected tables
DROP POLICY IF EXISTS erp_ledger_writer_select_sales_orders ON public.sales_orders;
CREATE POLICY erp_ledger_writer_select_sales_orders
  ON public.sales_orders FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_insert_sales_orders ON public.sales_orders;
CREATE POLICY erp_ledger_writer_insert_sales_orders
  ON public.sales_orders FOR INSERT TO erp_ledger_writer
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_sales_orders ON public.sales_orders;
CREATE POLICY erp_ledger_writer_update_sales_orders
  ON public.sales_orders FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_select_sales_order_items ON public.sales_order_items;
CREATE POLICY erp_ledger_writer_select_sales_order_items
  ON public.sales_order_items FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_insert_sales_order_items ON public.sales_order_items;
CREATE POLICY erp_ledger_writer_insert_sales_order_items
  ON public.sales_order_items FOR INSERT TO erp_ledger_writer
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_sales_order_items ON public.sales_order_items;
CREATE POLICY erp_ledger_writer_update_sales_order_items
  ON public.sales_order_items FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_delete_sales_order_items ON public.sales_order_items;
CREATE POLICY erp_ledger_writer_delete_sales_order_items
  ON public.sales_order_items FOR DELETE TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_select_drivers ON public.drivers;
CREATE POLICY erp_ledger_writer_select_drivers
  ON public.drivers FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_insert_drivers ON public.drivers;
CREATE POLICY erp_ledger_writer_insert_drivers
  ON public.drivers FOR INSERT TO erp_ledger_writer
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_drivers ON public.drivers;
CREATE POLICY erp_ledger_writer_update_drivers
  ON public.drivers FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_select_customer_prices ON public.customer_prices;
CREATE POLICY erp_ledger_writer_select_customer_prices
  ON public.customer_prices FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_insert_customer_prices ON public.customer_prices;
CREATE POLICY erp_ledger_writer_insert_customer_prices
  ON public.customer_prices FOR INSERT TO erp_ledger_writer
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_customer_prices ON public.customer_prices;
CREATE POLICY erp_ledger_writer_update_customer_prices
  ON public.customer_prices FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_select_product_units ON public.product_units;
CREATE POLICY erp_ledger_writer_select_product_units
  ON public.product_units FOR SELECT TO erp_ledger_writer
  USING (true);

DROP POLICY IF EXISTS erp_ledger_writer_insert_product_units ON public.product_units;
CREATE POLICY erp_ledger_writer_insert_product_units
  ON public.product_units FOR INSERT TO erp_ledger_writer
  WITH CHECK (true);

DROP POLICY IF EXISTS erp_ledger_writer_update_product_units ON public.product_units;
CREATE POLICY erp_ledger_writer_update_product_units
  ON public.product_units FOR UPDATE TO erp_ledger_writer
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 2. Trigger Guards (SECURITY INVOKER — No GUC Trust) & TRUNCATE Protection
-- ----------------------------------------------------------------------------

-- Helper owned by migration role to check historical unit references without
-- granting broad table SELECT on invoice/purchase/return items to erp_ledger_writer.
CREATE OR REPLACE FUNCTION public.erp_is_product_unit_referenced(p_unit_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    EXISTS (SELECT 1 FROM public.invoice_items WHERE unit_id = p_unit_id)
    OR EXISTS (SELECT 1 FROM public.stock_purchase_items WHERE unit_id = p_unit_id)
    OR EXISTS (SELECT 1 FROM public.return_items WHERE unit_id = p_unit_id)
    OR EXISTS (SELECT 1 FROM public.sales_order_items WHERE unit_id = p_unit_id);
$$;

REVOKE ALL ON FUNCTION public.erp_is_product_unit_referenced(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.erp_is_product_unit_referenced(text) TO erp_ledger_writer;

-- 2a. Update customer guard to also protect credit_limit_piasters & payment_terms_days
CREATE OR REPLACE FUNCTION public.erp_guard_customer_cached_aggregates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (
    NEW.cached_balance_piasters IS DISTINCT FROM OLD.cached_balance_piasters
    OR NEW.total_purchases_piasters IS DISTINCT FROM OLD.total_purchases_piasters
    OR NEW.total_payments_piasters IS DISTINCT FROM OLD.total_payments_piasters
    OR NEW.total_returns_piasters IS DISTINCT FROM OLD.total_returns_piasters
    OR NEW.opening_balance_piasters IS DISTINCT FROM OLD.opening_balance_piasters
  ) AND current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'DIRECT_BALANCE_MUTATION_FORBIDDEN: modify customer balances only via ledger RPCs';
  END IF;

  IF (
    NEW.credit_limit_piasters IS DISTINCT FROM OLD.credit_limit_piasters
    OR NEW.payment_terms_days IS DISTINCT FROM OLD.payment_terms_days
  ) AND current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'DIRECT_CUSTOMER_CREDIT_TERMS_MUTATION_FORBIDDEN: modify credit terms only via update_customer_credit_terms_atomic';
  END IF;

  RETURN NEW;
END;
$$;

-- 2b. Sales orders & sales_order_items guards
CREATE OR REPLACE FUNCTION public.erp_guard_sales_order_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'SALES_ORDER_DELETE_FORBIDDEN: use cancel_sales_order_atomic';
  END IF;

  IF current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'SALES_ORDER_DIRECT_MUTATION_FORBIDDEN: use sales order RPCs';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.order_number IS DISTINCT FROM OLD.order_number
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'SALES_ORDER_IDENTITY_IMMUTABLE';
    END IF;

    IF OLD.status IN ('confirmed', 'cancelled') THEN
      RAISE EXCEPTION 'SALES_ORDER_FINALIZED_IMMUTABLE:%', OLD.status;
    END IF;

    IF COALESCE(OLD.converted_invoice_id, '') <> ''
       AND NEW.converted_invoice_id IS DISTINCT FROM OLD.converted_invoice_id THEN
      RAISE EXCEPTION 'SALES_ORDER_ALREADY_CONVERTED';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_orders_guard ON public.sales_orders;
CREATE TRIGGER trg_sales_orders_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.sales_orders
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_sales_order_mutation();

CREATE OR REPLACE FUNCTION public.erp_guard_sales_order_item_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_so_status text;
BEGIN
  IF current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'SALES_ORDER_ITEM_DIRECT_MUTATION_FORBIDDEN: use sales order RPCs';
  END IF;

  SELECT status INTO v_so_status
  FROM public.sales_orders
  WHERE id = COALESCE(NEW.sales_order_id, OLD.sales_order_id);

  IF v_so_status IN ('confirmed', 'cancelled') THEN
    RAISE EXCEPTION 'SALES_ORDER_FINALIZED_ITEMS_IMMUTABLE:%', v_so_status;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sales_order_items_guard ON public.sales_order_items;
CREATE TRIGGER trg_sales_order_items_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.sales_order_items
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_sales_order_item_mutation();

-- 2c. Drivers identity guard (preserves cash-handover RPC updates on cash columns)
CREATE OR REPLACE FUNCTION public.erp_guard_driver_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'DRIVER_DELETE_FORBIDDEN: deactivate driver instead';
  END IF;

  IF TG_OP = 'INSERT' AND current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'DIRECT_DRIVER_INSERT_FORBIDDEN: use upsert_driver_atomic';
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.user_uid IS DISTINCT FROM OLD.user_uid
     AND current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'DIRECT_DRIVER_USER_UID_MUTATION_FORBIDDEN: use upsert_driver_atomic';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_drivers_guard ON public.drivers;
CREATE TRIGGER trg_drivers_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.drivers
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_driver_mutation();

-- 2d. Customer prices guard + TRUNCATE protection
CREATE OR REPLACE FUNCTION public.erp_guard_customer_prices_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Allow PostgreSQL ON DELETE CASCADE only when parent customer, product, or unit no longer exists
    IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = OLD.customer_id)
       OR NOT EXISTS (SELECT 1 FROM public.products WHERE id = OLD.product_id)
       OR (OLD.unit_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.product_units WHERE id = OLD.unit_id)) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'CUSTOMER_PRICE_DELETE_FORBIDDEN: deactivate via deactivate_customer_price_atomic';
  END IF;

  IF current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'DIRECT_CUSTOMER_PRICE_MUTATION_FORBIDDEN: use upsert_customer_price_atomic or deactivate_customer_price_atomic';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_prices_guard ON public.customer_prices;
CREATE TRIGGER trg_customer_prices_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.customer_prices
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_customer_prices_mutation();

DROP TRIGGER IF EXISTS trg_customer_prices_no_truncate ON public.customer_prices;
CREATE TRIGGER trg_customer_prices_no_truncate
  BEFORE TRUNCATE ON public.customer_prices
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

-- 2e. Product units guard + TRUNCATE protection
CREATE OR REPLACE FUNCTION public.erp_guard_product_units_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Allow PostgreSQL ON DELETE CASCADE only when parent product no longer exists
    IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = OLD.product_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'PRODUCT_UNIT_DELETE_FORBIDDEN: deactivate via deactivate_product_unit_atomic';
  END IF;

  IF current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'DIRECT_PRODUCT_UNIT_MUTATION_FORBIDDEN: use upsert_product_unit_atomic or deactivate_product_unit_atomic';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      RAISE EXCEPTION 'PRODUCT_UNIT_PRODUCT_IMMUTABLE';
    END IF;
    IF NEW.conversion_factor IS DISTINCT FROM OLD.conversion_factor
       AND public.erp_is_product_unit_referenced(OLD.id) THEN
      RAISE EXCEPTION 'PRODUCT_UNIT_CONVERSION_FACTOR_LOCKED_BY_HISTORY:%', OLD.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_units_guard ON public.product_units;
CREATE TRIGGER trg_product_units_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.product_units
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_product_units_mutation();

DROP TRIGGER IF EXISTS trg_product_units_no_truncate ON public.product_units;
CREATE TRIGGER trg_product_units_no_truncate
  BEFORE TRUNCATE ON public.product_units
  FOR EACH STATEMENT EXECUTE FUNCTION public.erp_forbid_truncate();

-- ----------------------------------------------------------------------------
-- 3. Internal erp_ledger_writer-Owned Apply Helpers (Not Directly Callable)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.erp_apply_sales_order_conversion(
  p_sales_order_id text,
  p_invoice_id text,
  p_customer_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_so public.sales_orders%ROWTYPE;
BEGIN
  IF COALESCE(trim(p_sales_order_id), '') = '' OR COALESCE(trim(p_invoice_id), '') = '' THEN
    RAISE EXCEPTION 'INVALID_SALES_ORDER_CONVERSION_INPUT';
  END IF;

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = p_sales_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALES_ORDER_NOT_FOUND:%', p_sales_order_id;
  END IF;
  IF v_so.customer_id IS DISTINCT FROM p_customer_id THEN
    RAISE EXCEPTION 'SALES_ORDER_CUSTOMER_MISMATCH';
  END IF;
  IF v_so.status NOT IN ('draft', 'pending_approval')
     OR COALESCE(v_so.converted_invoice_id, '') <> '' THEN
    RAISE EXCEPTION 'SALES_ORDER_NOT_CONVERTIBLE:%', v_so.status;
  END IF;

  UPDATE public.sales_orders
  SET
    status = 'confirmed',
    converted_invoice_id = p_invoice_id,
    updated_at = now()
  WHERE id = p_sales_order_id;
END;
$$;

ALTER FUNCTION public.erp_apply_sales_order_conversion(text, text, text)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_sales_order_upsert(
  p_mode text,
  p_sales_order_id text,
  p_order_number text,
  p_customer_id text,
  p_status text,
  p_subtotal_piasters bigint,
  p_discount_bps integer,
  p_discount_total_piasters bigint,
  p_tax_rate_bps integer,
  p_tax_total_piasters bigint,
  p_delivery_fee_piasters bigint,
  p_total_piasters bigint,
  p_notes text,
  p_created_by_uid text,
  p_idempotency_key text,
  p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_so public.sales_orders%ROWTYPE;
  v_item jsonb;
BEGIN
  IF p_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'INVALID_SALES_ORDER_STATUS:%', COALESCE(p_status, '<null>');
  END IF;

  IF p_mode = 'create' THEN
    INSERT INTO public.sales_orders (
      id, order_number, customer_id, status,
      subtotal_piasters, discount_bps, discount_total_piasters,
      tax_rate_bps, tax_total_piasters, delivery_fee_piasters, total_piasters,
      notes, converted_invoice_id, created_by_uid, idempotency_key
    ) VALUES (
      p_sales_order_id, p_order_number, p_customer_id, p_status,
      p_subtotal_piasters, p_discount_bps, p_discount_total_piasters,
      p_tax_rate_bps, p_tax_total_piasters, p_delivery_fee_piasters, p_total_piasters,
      COALESCE(p_notes, ''), '', p_created_by_uid, NULLIF(trim(COALESCE(p_idempotency_key, '')), '')
    );
  ELSIF p_mode = 'update' THEN
    SELECT * INTO v_so
    FROM public.sales_orders
    WHERE id = p_sales_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SALES_ORDER_NOT_FOUND:%', p_sales_order_id;
    END IF;
    IF v_so.status NOT IN ('draft', 'pending_approval')
       OR COALESCE(v_so.converted_invoice_id, '') <> '' THEN
      RAISE EXCEPTION 'SALES_ORDER_FINALIZED_IMMUTABLE:%', v_so.status;
    END IF;

    DELETE FROM public.sales_order_items
    WHERE sales_order_id = p_sales_order_id;

    UPDATE public.sales_orders
    SET
      status = p_status,
      subtotal_piasters = p_subtotal_piasters,
      discount_bps = p_discount_bps,
      discount_total_piasters = p_discount_total_piasters,
      tax_rate_bps = p_tax_rate_bps,
      tax_total_piasters = p_tax_total_piasters,
      delivery_fee_piasters = p_delivery_fee_piasters,
      total_piasters = p_total_piasters,
      notes = COALESCE(p_notes, ''),
      updated_at = now()
    WHERE id = p_sales_order_id;
  ELSE
    RAISE EXCEPTION 'INVALID_UPSERT_MODE';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    INSERT INTO public.sales_order_items (
      id, sales_order_id, product_id, unit_id, unit_name_snapshot,
      conversion_factor, quantity, base_quantity, unit_price_piasters, line_total_piasters
    ) VALUES (
      'soi-' || gen_random_uuid()::text,
      p_sales_order_id,
      v_item->>'productId',
      NULLIF(v_item->>'unitId', ''),
      v_item->>'unitName',
      (v_item->>'conv')::integer,
      (v_item->>'qty')::integer,
      (v_item->>'baseQty')::bigint,
      (v_item->>'unitPrice')::bigint,
      (v_item->>'lineNet')::bigint
    );
  END LOOP;
END;
$$;

ALTER FUNCTION public.erp_apply_sales_order_upsert(text, text, text, text, text, bigint, integer, bigint, integer, bigint, bigint, bigint, text, text, text, jsonb)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_sales_order_cancel(
  p_sales_order_id text,
  p_cancelled_by_uid text,
  p_cancellation_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_so public.sales_orders%ROWTYPE;
BEGIN
  IF COALESCE(trim(p_sales_order_id), '') = ''
     OR COALESCE(trim(p_cancelled_by_uid), '') = ''
     OR COALESCE(trim(p_cancellation_reason), '') = '' THEN
    RAISE EXCEPTION 'SALES_ORDER_CANCELLATION_INPUT_REQUIRED';
  END IF;

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = p_sales_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALES_ORDER_NOT_FOUND:%', p_sales_order_id;
  END IF;
  IF v_so.status NOT IN ('draft', 'pending_approval')
     OR COALESCE(v_so.converted_invoice_id, '') <> '' THEN
    RAISE EXCEPTION 'SALES_ORDER_NOT_CANCELLABLE:%', v_so.status;
  END IF;

  UPDATE public.sales_orders
  SET
    status = 'cancelled',
    cancelled_by_uid = trim(p_cancelled_by_uid),
    cancellation_reason = trim(p_cancellation_reason),
    updated_at = now()
  WHERE id = p_sales_order_id;
END;
$$;

ALTER FUNCTION public.erp_apply_sales_order_cancel(text, text, text)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_customer_credit_terms_update(
  p_customer_id text,
  p_credit_limit_piasters bigint,
  p_payment_terms_days integer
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
  IF p_credit_limit_piasters IS NOT NULL
     AND (p_credit_limit_piasters < 0 OR p_credit_limit_piasters > 100000000000) THEN
    RAISE EXCEPTION 'INVALID_CREDIT_LIMIT';
  END IF;
  IF p_payment_terms_days IS NOT NULL
     AND (p_payment_terms_days < 0 OR p_payment_terms_days > 365) THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_TERMS_DAYS';
  END IF;

  UPDATE public.customers
  SET
    credit_limit_piasters = COALESCE(p_credit_limit_piasters, credit_limit_piasters),
    payment_terms_days = COALESCE(p_payment_terms_days, payment_terms_days),
    updated_at = now()
  WHERE id = p_customer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;
END;
$$;

ALTER FUNCTION public.erp_apply_customer_credit_terms_update(text, bigint, integer)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_driver_upsert(
  p_driver_id text,
  p_user_uid uuid,
  p_full_name text,
  p_phone text,
  p_vehicle_info text,
  p_is_active boolean
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.drivers%ROWTYPE;
BEGIN
  IF COALESCE(trim(p_driver_id), '') = ''
     OR COALESCE(trim(p_full_name), '') = ''
     OR COALESCE(trim(p_phone), '') = '' THEN
    RAISE EXCEPTION 'INVALID_DRIVER_INPUT';
  END IF;

  SELECT * INTO v_existing
  FROM public.drivers
  WHERE id = p_driver_id
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.drivers
    SET
      user_uid = p_user_uid,
      full_name = trim(p_full_name),
      phone = trim(p_phone),
      vehicle_info = COALESCE(trim(p_vehicle_info), ''),
      is_active = COALESCE(p_is_active, true),
      updated_at = now()
    WHERE id = p_driver_id;
    RETURN 'updated';
  END IF;

  INSERT INTO public.drivers (
    id, user_uid, full_name, phone, vehicle_info, is_active,
    held_cash_piasters, total_collected_piasters, total_handed_over_piasters
  ) VALUES (
    p_driver_id,
    p_user_uid,
    trim(p_full_name),
    trim(p_phone),
    COALESCE(trim(p_vehicle_info), ''),
    COALESCE(p_is_active, true),
    0, 0, 0
  );
  RETURN 'created';
END;
$$;

ALTER FUNCTION public.erp_apply_driver_upsert(text, uuid, text, text, text, boolean)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_customer_price_upsert(
  p_price_id text,
  p_customer_id text,
  p_product_id text,
  p_unit_id text,
  p_custom_price_piasters bigint,
  p_is_active boolean,
  p_updated_by_uid text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.customer_prices%ROWTYPE;
  v_clean_unit_id text := NULLIF(trim(COALESCE(p_unit_id, '')), '');
  v_target_id text;
BEGIN
  IF p_custom_price_piasters IS NULL
     OR p_custom_price_piasters < 1
     OR p_custom_price_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_CUSTOM_PRICE';
  END IF;

  SELECT * INTO v_existing
  FROM public.customer_prices
  WHERE customer_id = p_customer_id
    AND product_id = p_product_id
    AND COALESCE(unit_id, '') = COALESCE(v_clean_unit_id, '')
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.customer_prices
    SET
      custom_price_piasters = p_custom_price_piasters,
      is_active = COALESCE(p_is_active, true),
      updated_by_uid = p_updated_by_uid,
      updated_at = now()
    WHERE id = v_existing.id;

    RETURN jsonb_build_object(
      'priceId', v_existing.id,
      'operation', 'updated',
      'previousPricePiasters', v_existing.custom_price_piasters,
      'previousIsActive', v_existing.is_active
    );
  END IF;

  v_target_id := COALESCE(NULLIF(trim(COALESCE(p_price_id, '')), ''), 'cp-' || gen_random_uuid()::text);
  INSERT INTO public.customer_prices (
    id, customer_id, product_id, unit_id, custom_price_piasters, is_active, updated_by_uid
  ) VALUES (
    v_target_id, p_customer_id, p_product_id, v_clean_unit_id,
    p_custom_price_piasters, COALESCE(p_is_active, true), p_updated_by_uid
  );

  RETURN jsonb_build_object(
    'priceId', v_target_id,
    'operation', 'created',
    'previousPricePiasters', NULL,
    'previousIsActive', NULL
  );
END;
$$;

ALTER FUNCTION public.erp_apply_customer_price_upsert(text, text, text, text, bigint, boolean, text)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_customer_price_deactivate(
  p_price_id text,
  p_updated_by_uid text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.customer_prices
  SET
    is_active = false,
    updated_by_uid = p_updated_by_uid,
    updated_at = now()
  WHERE id = p_price_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_PRICE_NOT_FOUND:%', p_price_id;
  END IF;
END;
$$;

ALTER FUNCTION public.erp_apply_customer_price_deactivate(text, text)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_product_unit_upsert(
  p_unit_id text,
  p_product_id text,
  p_unit_name text,
  p_unit_name_en text,
  p_conversion_factor integer,
  p_selling_price_piasters bigint,
  p_barcode text,
  p_is_default boolean,
  p_is_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.product_units%ROWTYPE;
  v_target_id text;
BEGIN
  IF COALESCE(trim(p_unit_name), '') = '' THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_UNIT_NAME';
  END IF;
  IF p_conversion_factor IS NULL OR p_conversion_factor < 1 OR p_conversion_factor > 100000 THEN
    RAISE EXCEPTION 'INVALID_CONVERSION_FACTOR';
  END IF;
  IF p_selling_price_piasters IS NULL
     OR p_selling_price_piasters < 1
     OR p_selling_price_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_UNIT_SELLING_PRICE';
  END IF;

  IF NULLIF(trim(COALESCE(p_unit_id, '')), '') IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.product_units
    WHERE id = trim(p_unit_id)
    FOR UPDATE;
  ELSE
    SELECT * INTO v_existing
    FROM public.product_units
    WHERE product_id = p_product_id AND unit_name = trim(p_unit_name)
    FOR UPDATE;
  END IF;

  IF COALESCE(p_is_default, false) = true AND COALESCE(p_is_active, true) = true THEN
    UPDATE public.product_units
    SET is_default = false, updated_at = now()
    WHERE product_id = p_product_id
      AND is_default = true
      AND (v_existing.id IS NULL OR id <> v_existing.id);
  END IF;

  IF FOUND AND v_existing.id IS NOT NULL THEN
    IF v_existing.product_id IS DISTINCT FROM p_product_id THEN
      RAISE EXCEPTION 'PRODUCT_UNIT_PRODUCT_IMMUTABLE';
    END IF;

    UPDATE public.product_units
    SET
      unit_name = trim(p_unit_name),
      unit_name_en = COALESCE(trim(p_unit_name_en), ''),
      conversion_factor = p_conversion_factor,
      selling_price_piasters = p_selling_price_piasters,
      barcode = COALESCE(trim(p_barcode), ''),
      is_default = CASE WHEN COALESCE(p_is_active, true) = false THEN false ELSE COALESCE(p_is_default, false) END,
      is_active = COALESCE(p_is_active, true),
      updated_at = now()
    WHERE id = v_existing.id;

    RETURN jsonb_build_object(
      'unitId', v_existing.id,
      'operation', 'updated',
      'previousSellingPricePiasters', v_existing.selling_price_piasters,
      'previousConversionFactor', v_existing.conversion_factor,
      'previousIsActive', v_existing.is_active
    );
  END IF;

  v_target_id := COALESCE(NULLIF(trim(COALESCE(p_unit_id, '')), ''), 'pu-' || gen_random_uuid()::text);
  INSERT INTO public.product_units (
    id, product_id, unit_name, unit_name_en, conversion_factor,
    selling_price_piasters, barcode, is_default, is_active
  ) VALUES (
    v_target_id, p_product_id, trim(p_unit_name), COALESCE(trim(p_unit_name_en), ''),
    p_conversion_factor, p_selling_price_piasters, COALESCE(trim(p_barcode), ''),
    CASE WHEN COALESCE(p_is_active, true) = false THEN false ELSE COALESCE(p_is_default, false) END,
    COALESCE(p_is_active, true)
  );

  RETURN jsonb_build_object(
    'unitId', v_target_id,
    'operation', 'created',
    'previousSellingPricePiasters', NULL,
    'previousConversionFactor', NULL,
    'previousIsActive', NULL
  );
END;
$$;

ALTER FUNCTION public.erp_apply_product_unit_upsert(text, text, text, text, integer, bigint, text, boolean, boolean)
  OWNER TO erp_ledger_writer;

CREATE OR REPLACE FUNCTION public.erp_apply_product_unit_deactivate(
  p_unit_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.product_units
  SET
    is_active = false,
    is_default = false,
    updated_at = now()
  WHERE id = p_unit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND:%', p_unit_id;
  END IF;
END;
$$;

ALTER FUNCTION public.erp_apply_product_unit_deactivate(text)
  OWNER TO erp_ledger_writer;

-- ----------------------------------------------------------------------------
-- 4. Update confirm_invoice_atomic to Lock & Convert Sales Orders via Gate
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
  v_sales_order public.sales_orders%ROWTYPE;
  v_sales_order_id text := NULLIF(trim(COALESCE(p_sales_order_id, '')), '');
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

  -- If converting a sales order, lock it FOR UPDATE early before mutating stock or ledger
  IF v_sales_order_id IS NOT NULL THEN
    SELECT * INTO v_sales_order
    FROM public.sales_orders
    WHERE id = v_sales_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SALES_ORDER_NOT_FOUND:%', v_sales_order_id;
    END IF;
    IF v_sales_order.customer_id IS DISTINCT FROM p_customer_id THEN
      RAISE EXCEPTION 'SALES_ORDER_CUSTOMER_MISMATCH';
    END IF;
    IF v_sales_order.status NOT IN ('draft', 'pending_approval')
       OR COALESCE(v_sales_order.converted_invoice_id, '') <> '' THEN
      RAISE EXCEPTION 'SALES_ORDER_NOT_CONVERTIBLE:%', v_sales_order.status;
    END IF;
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

  INSERT INTO public.invoices (
    id, invoice_number, sales_order_id, customer_id, status, delivery_status,
    subtotal_piasters, discount_bps, discount_total_piasters, tax_rate_bps,
    tax_total_piasters, delivery_fee_piasters, total_piasters, paid_piasters,
    returned_piasters, remaining_piasters, payment_terms_days, due_date,
    credit_override_applied, discount_override_applied, negative_stock_override_applied,
    approved_by_uid, approval_reason, notes, created_by_uid, idempotency_key
  ) VALUES (
    v_invoice_id, v_invoice_number, v_sales_order_id,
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

  -- Transition linked sales order via erp_ledger_writer gate (instead of direct UPDATE)
  IF v_sales_order_id IS NOT NULL THEN
    PERFORM public.erp_apply_sales_order_conversion(v_sales_order_id, v_invoice_id, p_customer_id);
  END IF;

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
      'salesOrderId', v_sales_order_id,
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
-- 5. New Audited SECURITY DEFINER RPCs (service_role Only)
-- ----------------------------------------------------------------------------

-- 5a. Sales Order Create Atomic
CREATE OR REPLACE FUNCTION public.create_sales_order_atomic(
  p_actor_uid uuid,
  p_customer_id text,
  p_items jsonb,
  p_discount_bps integer DEFAULT 0,
  p_delivery_fee_piasters bigint DEFAULT 0,
  p_status text DEFAULT 'draft',
  p_discount_override_reason text DEFAULT '',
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
  v_settings public.store_settings%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_prod public.products%ROWTYPE;
  v_unit public.product_units%ROWTYPE;
  v_custom_price bigint;
  v_item jsonb;
  v_so_id text;
  v_so_number text;
  v_unit_id text;
  v_unit_name text;
  v_conv integer;
  v_qty integer;
  v_base_qty bigint;
  v_unit_price bigint;
  v_line_disc_bps integer;
  v_line_gross bigint;
  v_line_disc_amt bigint;
  v_line_net bigint;
  v_subtotal bigint := 0;
  v_tax_total bigint := 0;
  v_item_tax bigint := 0;
  v_inv_disc_amt bigint := 0;
  v_total bigint := 0;
  v_max_disc_bps integer;
  v_tax_bps integer;
  v_computed_items jsonb := '[]'::jsonb;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT']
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

  IF p_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'INVALID_SALES_ORDER_STATUS';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'INVALID_SALES_ORDER_ITEMS';
  END IF;

  IF p_discount_bps < 0 OR p_discount_bps > 10000 THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT_BPS';
  END IF;

  IF p_delivery_fee_piasters < 0 OR p_delivery_fee_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_FEE';
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE id = 'main';
  v_max_disc_bps := COALESCE(v_settings.max_sales_discount_bps, 500);

  IF p_discount_bps > v_max_disc_bps THEN
    IF v_actor.role NOT IN ('OWNER', 'MANAGER') OR COALESCE(trim(p_discount_override_reason), '') = '' THEN
      RAISE EXCEPTION 'DISCOUNT_APPROVAL_REQUIRED';
    END IF;
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
  FOR SHARE;

  IF NOT FOUND OR v_customer.is_active = false THEN
    RAISE EXCEPTION 'CUSTOMER_UNAVAILABLE:%', p_customer_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    SELECT * INTO v_prod
    FROM public.products
    WHERE id = (v_item->>'productId');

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
      ELSE
        v_conv := 1;
        v_unit_name := v_prod.base_unit;
        v_unit_price := GREATEST(1, COALESCE(NULLIF(v_prod.wholesale_price_piasters, 0), ROUND(v_prod.price * 100)::bigint));
      END IF;
    END IF;

    SELECT cp.custom_price_piasters INTO v_custom_price
    FROM public.customer_prices cp
    WHERE cp.customer_id = p_customer_id
      AND cp.product_id = v_prod.id
      AND cp.is_active = true
      AND cp.unit_id = v_unit_id
    LIMIT 1;

    IF FOUND AND v_custom_price > 0 THEN
      v_unit_price := v_custom_price;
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
      END IF;
    END IF;

    v_base_qty := v_qty::bigint * v_conv::bigint;
    v_line_gross := v_unit_price * v_qty::bigint;
    v_line_disc_amt := ((v_line_gross * v_line_disc_bps::bigint) + 5000) / 10000;
    v_line_net := GREATEST(0, v_line_gross - v_line_disc_amt);
    v_subtotal := v_subtotal + v_line_net;

    v_tax_bps := COALESCE(NULLIF(v_prod.tax_rate_bps, 0), v_settings.default_tax_rate_bps, 0);
    v_item_tax := ((v_line_net * v_tax_bps::bigint) + 5000) / 10000;
    v_tax_total := v_tax_total + v_item_tax;

    v_computed_items := v_computed_items || jsonb_build_array(jsonb_build_object(
      'productId', v_prod.id,
      'unitId', v_unit_id,
      'unitName', v_unit_name,
      'conv', v_conv,
      'qty', v_qty,
      'baseQty', v_base_qty,
      'unitPrice', v_unit_price,
      'lineNet', v_line_net
    ));
  END LOOP;

  v_inv_disc_amt := ((v_subtotal * p_discount_bps::bigint) + 5000) / 10000;
  IF v_subtotal > 0 AND v_inv_disc_amt > 0 THEN
    v_tax_total := (((v_subtotal - v_inv_disc_amt) * v_tax_total) + (v_subtotal / 2)) / v_subtotal;
  END IF;
  v_total := GREATEST(0, v_subtotal - v_inv_disc_amt) + v_tax_total + p_delivery_fee_piasters;

  v_so_id := 'so-' || gen_random_uuid()::text;
  v_so_number := 'SO-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.sales_order_number_seq')::text, 6, '0');

  PERFORM public.erp_apply_sales_order_upsert(
    'create', v_so_id, v_so_number, p_customer_id, p_status,
    v_subtotal, p_discount_bps, v_inv_disc_amt,
    COALESCE(v_settings.default_tax_rate_bps, 0), v_tax_total,
    p_delivery_fee_piasters, v_total,
    COALESCE(p_notes, ''), v_actor.uid::text, p_idempotency_key, v_computed_items
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'SALES_ORDER_CREATED', 'sales_order', v_so_id,
    format('Created sales order %s (%s) total=%s', v_so_number, p_status, v_total),
    jsonb_build_object(
      'orderNumber', v_so_number,
      'customerId', p_customer_id,
      'status', p_status,
      'totalPiasters', v_total
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'salesOrderId', v_so_id,
    'orderNumber', v_so_number,
    'status', p_status,
    'subtotalPiasters', v_subtotal,
    'discountTotalPiasters', v_inv_disc_amt,
    'taxTotalPiasters', v_tax_total,
    'deliveryFeePiasters', p_delivery_fee_piasters,
    'totalPiasters', v_total
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'create_sales_order_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- 5b. Sales Order Update Atomic
CREATE OR REPLACE FUNCTION public.update_sales_order_atomic(
  p_actor_uid uuid,
  p_sales_order_id text,
  p_items jsonb,
  p_discount_bps integer DEFAULT 0,
  p_delivery_fee_piasters bigint DEFAULT 0,
  p_status text DEFAULT 'draft',
  p_discount_override_reason text DEFAULT '',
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
  v_so public.sales_orders%ROWTYPE;
  v_settings public.store_settings%ROWTYPE;
  v_prod public.products%ROWTYPE;
  v_unit public.product_units%ROWTYPE;
  v_custom_price bigint;
  v_item jsonb;
  v_unit_id text;
  v_unit_name text;
  v_conv integer;
  v_qty integer;
  v_base_qty bigint;
  v_unit_price bigint;
  v_line_disc_bps integer;
  v_line_gross bigint;
  v_line_disc_amt bigint;
  v_line_net bigint;
  v_subtotal bigint := 0;
  v_tax_total bigint := 0;
  v_item_tax bigint := 0;
  v_inv_disc_amt bigint := 0;
  v_total bigint := 0;
  v_max_disc_bps integer;
  v_tax_bps integer;
  v_computed_items jsonb := '[]'::jsonb;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT']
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

  IF p_status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'INVALID_SALES_ORDER_STATUS';
  END IF;

  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'INVALID_SALES_ORDER_ITEMS';
  END IF;

  IF p_discount_bps < 0 OR p_discount_bps > 10000 THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT_BPS';
  END IF;

  IF p_delivery_fee_piasters < 0 OR p_delivery_fee_piasters > 100000000000 THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_FEE';
  END IF;

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = p_sales_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALES_ORDER_NOT_FOUND:%', p_sales_order_id;
  END IF;
  IF v_so.status NOT IN ('draft', 'pending_approval')
     OR COALESCE(v_so.converted_invoice_id, '') <> '' THEN
    RAISE EXCEPTION 'SALES_ORDER_FINALIZED_IMMUTABLE:%', v_so.status;
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE id = 'main';
  v_max_disc_bps := COALESCE(v_settings.max_sales_discount_bps, 500);

  IF p_discount_bps > v_max_disc_bps THEN
    IF v_actor.role NOT IN ('OWNER', 'MANAGER') OR COALESCE(trim(p_discount_override_reason), '') = '' THEN
      RAISE EXCEPTION 'DISCOUNT_APPROVAL_REQUIRED';
    END IF;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) AS t(value)
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = (v_item->>'productId');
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
      ELSE
        v_conv := 1;
        v_unit_name := v_prod.base_unit;
        v_unit_price := GREATEST(1, COALESCE(NULLIF(v_prod.wholesale_price_piasters, 0), ROUND(v_prod.price * 100)::bigint));
      END IF;
    END IF;

    SELECT cp.custom_price_piasters INTO v_custom_price
    FROM public.customer_prices cp
    WHERE cp.customer_id = v_so.customer_id
      AND cp.product_id = v_prod.id
      AND cp.is_active = true
      AND cp.unit_id = v_unit_id
    LIMIT 1;

    IF FOUND AND v_custom_price > 0 THEN
      v_unit_price := v_custom_price;
    ELSE
      SELECT cp.custom_price_piasters INTO v_custom_price
      FROM public.customer_prices cp
      WHERE cp.customer_id = v_so.customer_id
        AND cp.product_id = v_prod.id
        AND cp.is_active = true
        AND cp.unit_id IS NULL
      LIMIT 1;
      IF FOUND AND v_custom_price > 0 THEN
        v_unit_price := v_custom_price * v_conv;
      END IF;
    END IF;

    v_base_qty := v_qty::bigint * v_conv::bigint;
    v_line_gross := v_unit_price * v_qty::bigint;
    v_line_disc_amt := ((v_line_gross * v_line_disc_bps::bigint) + 5000) / 10000;
    v_line_net := GREATEST(0, v_line_gross - v_line_disc_amt);
    v_subtotal := v_subtotal + v_line_net;

    v_tax_bps := COALESCE(NULLIF(v_prod.tax_rate_bps, 0), v_settings.default_tax_rate_bps, 0);
    v_item_tax := ((v_line_net * v_tax_bps::bigint) + 5000) / 10000;
    v_tax_total := v_tax_total + v_item_tax;

    v_computed_items := v_computed_items || jsonb_build_array(jsonb_build_object(
      'productId', v_prod.id,
      'unitId', v_unit_id,
      'unitName', v_unit_name,
      'conv', v_conv,
      'qty', v_qty,
      'baseQty', v_base_qty,
      'unitPrice', v_unit_price,
      'lineNet', v_line_net
    ));
  END LOOP;

  v_inv_disc_amt := ((v_subtotal * p_discount_bps::bigint) + 5000) / 10000;
  IF v_subtotal > 0 AND v_inv_disc_amt > 0 THEN
    v_tax_total := (((v_subtotal - v_inv_disc_amt) * v_tax_total) + (v_subtotal / 2)) / v_subtotal;
  END IF;
  v_total := GREATEST(0, v_subtotal - v_inv_disc_amt) + v_tax_total + p_delivery_fee_piasters;

  PERFORM public.erp_apply_sales_order_upsert(
    'update', v_so.id, v_so.order_number, v_so.customer_id, p_status,
    v_subtotal, p_discount_bps, v_inv_disc_amt,
    COALESCE(v_settings.default_tax_rate_bps, 0), v_tax_total,
    p_delivery_fee_piasters, v_total,
    COALESCE(p_notes, ''), v_so.created_by_uid, NULL, v_computed_items
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'SALES_ORDER_UPDATED', 'sales_order', v_so.id,
    format('Updated sales order %s previousTotal=%s newTotal=%s', v_so.order_number, v_so.total_piasters, v_total),
    jsonb_build_object(
      'orderNumber', v_so.order_number,
      'previousStatus', v_so.status,
      'newStatus', p_status,
      'previousTotalPiasters', v_so.total_piasters,
      'newTotalPiasters', v_total
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'salesOrderId', v_so.id,
    'orderNumber', v_so.order_number,
    'status', p_status,
    'subtotalPiasters', v_subtotal,
    'discountTotalPiasters', v_inv_disc_amt,
    'taxTotalPiasters', v_tax_total,
    'deliveryFeePiasters', p_delivery_fee_piasters,
    'totalPiasters', v_total
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'update_sales_order_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- 5c. Sales Order Cancel Atomic
CREATE OR REPLACE FUNCTION public.cancel_sales_order_atomic(
  p_actor_uid uuid,
  p_sales_order_id text,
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
  v_so public.sales_orders%ROWTYPE;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'SALES_EMPLOYEE', 'ACCOUNTANT']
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

  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'CANCELLATION_REASON_REQUIRED';
  END IF;

  SELECT * INTO v_so
  FROM public.sales_orders
  WHERE id = p_sales_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALES_ORDER_NOT_FOUND:%', p_sales_order_id;
  END IF;

  PERFORM public.erp_apply_sales_order_cancel(v_so.id, v_actor.uid::text, trim(p_reason));

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'SALES_ORDER_CANCELLED', 'sales_order', v_so.id,
    format('Cancelled sales order %s (%s)', v_so.order_number, trim(p_reason)),
    jsonb_build_object('orderNumber', v_so.order_number, 'previousStatus', v_so.status, 'reason', trim(p_reason))
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'salesOrderId', v_so.id,
    'orderNumber', v_so.order_number,
    'status', 'cancelled'
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'cancel_sales_order_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- 5d. Update Customer Credit Limit & Payment Terms Atomic
CREATE OR REPLACE FUNCTION public.update_customer_credit_terms_atomic(
  p_actor_uid uuid,
  p_customer_id text,
  p_credit_limit_piasters bigint DEFAULT NULL,
  p_payment_terms_days integer DEFAULT NULL,
  p_reason text DEFAULT '',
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
  v_next_limit bigint;
  v_next_terms integer;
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

  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'CREDIT_TERMS_REASON_REQUIRED';
  END IF;
  IF p_credit_limit_piasters IS NULL AND p_payment_terms_days IS NULL THEN
    RAISE EXCEPTION 'NO_CREDIT_TERMS_CHANGE_SPECIFIED';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;

  v_next_limit := COALESCE(p_credit_limit_piasters, v_customer.credit_limit_piasters);
  v_next_terms := COALESCE(p_payment_terms_days, v_customer.payment_terms_days);

  PERFORM public.erp_apply_customer_credit_terms_update(
    p_customer_id,
    p_credit_limit_piasters,
    p_payment_terms_days
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'CUSTOMER_CREDIT_TERMS_UPDATED', 'customer', p_customer_id,
    format('Updated credit terms for %s (%s)', v_customer.shop_name, trim(p_reason)),
    jsonb_build_object(
      'previousCreditLimitPiasters', v_customer.credit_limit_piasters,
      'newCreditLimitPiasters', v_next_limit,
      'previousPaymentTermsDays', v_customer.payment_terms_days,
      'newPaymentTermsDays', v_next_terms,
      'reason', trim(p_reason)
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'customerId', p_customer_id,
    'creditLimitPiasters', v_next_limit,
    'paymentTermsDays', v_next_terms
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'update_customer_credit_terms_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- 5e. Upsert Driver Identity Atomic
CREATE OR REPLACE FUNCTION public.upsert_driver_atomic(
  p_actor_uid uuid,
  p_driver_id text DEFAULT NULL,
  p_user_uid uuid DEFAULT NULL,
  p_full_name text DEFAULT '',
  p_phone text DEFAULT '',
  p_vehicle_info text DEFAULT '',
  p_is_active boolean DEFAULT true,
  p_allow_reassignment boolean DEFAULT false,
  p_reason text DEFAULT '',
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
  v_target_driver_id text;
  v_existing_driver public.drivers%ROWTYPE;
  v_driver_user public.admin_users%ROWTYPE;
  v_op text;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER']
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

  IF COALESCE(trim(p_full_name), '') = '' OR COALESCE(trim(p_phone), '') = '' THEN
    RAISE EXCEPTION 'INVALID_DRIVER_INPUT';
  END IF;

  v_target_driver_id := COALESCE(NULLIF(trim(COALESCE(p_driver_id, '')), ''), 'drv-' || gen_random_uuid()::text);

  IF p_user_uid IS NOT NULL THEN
    SELECT * INTO v_driver_user
    FROM public.admin_users
    WHERE uid = p_user_uid
    LIMIT 1;

    IF NOT FOUND OR v_driver_user.status <> 'active' OR v_driver_user.role <> 'DRIVER' THEN
      RAISE EXCEPTION 'INVALID_DRIVER_USER_ACCOUNT';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.drivers
      WHERE user_uid = p_user_uid AND id <> v_target_driver_id
    ) THEN
      RAISE EXCEPTION 'DRIVER_USER_UID_ALREADY_BOUND';
    END IF;
  END IF;

  SELECT * INTO v_existing_driver
  FROM public.drivers
  WHERE id = v_target_driver_id
  FOR UPDATE;

  IF FOUND
     AND v_existing_driver.user_uid IS NOT NULL
     AND p_user_uid IS DISTINCT FROM v_existing_driver.user_uid THEN
    IF v_actor.role <> 'OWNER'
       OR p_allow_reassignment IS NOT TRUE
       OR COALESCE(trim(p_reason), '') = '' THEN
      RAISE EXCEPTION 'DRIVER_UID_REASSIGNMENT_OWNER_REQUIRED';
    END IF;
  END IF;

  v_op := public.erp_apply_driver_upsert(
    v_target_driver_id,
    p_user_uid,
    trim(p_full_name),
    trim(p_phone),
    COALESCE(trim(p_vehicle_info), ''),
    COALESCE(p_is_active, true)
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    CASE WHEN v_op = 'created' THEN 'DRIVER_CREATED' ELSE 'DRIVER_UPDATED' END,
    'driver', v_target_driver_id,
    format('%s driver %s (%s)', CASE WHEN v_op = 'created' THEN 'Created' ELSE 'Updated' END, trim(p_full_name), v_target_driver_id),
    jsonb_build_object(
      'previousUserUid', v_existing_driver.user_uid,
      'newUserUid', p_user_uid,
      'isActive', COALESCE(p_is_active, true),
      'reason', COALESCE(trim(p_reason), '')
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'driverId', v_target_driver_id,
    'operation', v_op,
    'userUid', p_user_uid,
    'isActive', COALESCE(p_is_active, true)
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'upsert_driver_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- 5f. Customer Custom Price Upsert & Deactivate Atomic
CREATE OR REPLACE FUNCTION public.upsert_customer_price_atomic(
  p_actor_uid uuid,
  p_customer_id text,
  p_product_id text,
  p_unit_id text DEFAULT NULL,
  p_custom_price_piasters bigint DEFAULT 0,
  p_is_active boolean DEFAULT true,
  p_reason text DEFAULT '',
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
  v_prod public.products%ROWTYPE;
  v_unit public.product_units%ROWTYPE;
  v_clean_unit_id text := NULLIF(trim(COALESCE(p_unit_id, '')), '');
  v_apply jsonb;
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

  SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_NOT_FOUND:%', p_customer_id;
  END IF;

  SELECT * INTO v_prod FROM public.products WHERE id = p_product_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  IF v_clean_unit_id IS NOT NULL THEN
    SELECT * INTO v_unit
    FROM public.product_units
    WHERE id = v_clean_unit_id AND product_id = p_product_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND:%', v_clean_unit_id;
    END IF;
  END IF;

  v_apply := public.erp_apply_customer_price_upsert(
    NULL, p_customer_id, p_product_id, v_clean_unit_id,
    p_custom_price_piasters, COALESCE(p_is_active, true), v_actor.uid::text
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'CUSTOMER_PRICE_UPSERTED', 'customer_price', v_apply->>'priceId',
    format('Set custom price %s piasters for customer %s product %s', p_custom_price_piasters, p_customer_id, p_product_id),
    jsonb_build_object(
      'customerId', p_customer_id,
      'productId', p_product_id,
      'unitId', v_clean_unit_id,
      'previousPricePiasters', v_apply->'previousPricePiasters',
      'newPricePiasters', p_custom_price_piasters,
      'isActive', COALESCE(p_is_active, true),
      'reason', COALESCE(trim(p_reason), '')
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'customerPriceId', v_apply->>'priceId',
    'operation', v_apply->>'operation',
    'customerId', p_customer_id,
    'productId', p_product_id,
    'unitId', v_clean_unit_id,
    'customPricePiasters', p_custom_price_piasters,
    'isActive', COALESCE(p_is_active, true)
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'upsert_customer_price_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.deactivate_customer_price_atomic(
  p_actor_uid uuid,
  p_customer_price_id text,
  p_reason text DEFAULT '',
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
  v_cp public.customer_prices%ROWTYPE;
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

  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_cp
  FROM public.customer_prices
  WHERE id = p_customer_price_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CUSTOMER_PRICE_NOT_FOUND:%', p_customer_price_id;
  END IF;

  PERFORM public.erp_apply_customer_price_deactivate(v_cp.id, v_actor.uid::text);

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'CUSTOMER_PRICE_DEACTIVATED', 'customer_price', v_cp.id,
    format('Deactivated custom price %s (%s)', v_cp.id, trim(p_reason)),
    jsonb_build_object('customerId', v_cp.customer_id, 'productId', v_cp.product_id, 'reason', trim(p_reason))
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'customerPriceId', v_cp.id,
    'isActive', false
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'deactivate_customer_price_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- 5g. Product Unit Upsert & Deactivate Atomic
CREATE OR REPLACE FUNCTION public.upsert_product_unit_atomic(
  p_actor_uid uuid,
  p_product_id text,
  p_unit_name text,
  p_unit_name_en text DEFAULT '',
  p_conversion_factor integer DEFAULT 1,
  p_selling_price_piasters bigint DEFAULT 0,
  p_barcode text DEFAULT '',
  p_is_default boolean DEFAULT false,
  p_is_active boolean DEFAULT true,
  p_unit_id text DEFAULT NULL,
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
  v_prod public.products%ROWTYPE;
  v_apply jsonb;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'CATALOG_EDITOR']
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

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND:%', p_product_id;
  END IF;

  v_apply := public.erp_apply_product_unit_upsert(
    p_unit_id,
    p_product_id,
    p_unit_name,
    COALESCE(p_unit_name_en, ''),
    p_conversion_factor,
    p_selling_price_piasters,
    COALESCE(p_barcode, ''),
    COALESCE(p_is_default, false),
    COALESCE(p_is_active, true)
  );

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'PRODUCT_UNIT_UPSERTED', 'product_unit', v_apply->>'unitId',
    format('Upserted unit %s for product %s (factor=%s, price=%s)', trim(p_unit_name), p_product_id, p_conversion_factor, p_selling_price_piasters),
    jsonb_build_object(
      'productId', p_product_id,
      'unitName', trim(p_unit_name),
      'conversionFactor', p_conversion_factor,
      'sellingPricePiasters', p_selling_price_piasters,
      'previousSellingPricePiasters', v_apply->'previousSellingPricePiasters',
      'previousConversionFactor', v_apply->'previousConversionFactor',
      'isDefault', COALESCE(p_is_default, false),
      'isActive', COALESCE(p_is_active, true)
    )
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'unitId', v_apply->>'unitId',
    'operation', v_apply->>'operation',
    'productId', p_product_id,
    'conversionFactor', p_conversion_factor,
    'sellingPricePiasters', p_selling_price_piasters,
    'isActive', COALESCE(p_is_active, true)
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'upsert_product_unit_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

CREATE OR REPLACE FUNCTION public.deactivate_product_unit_atomic(
  p_actor_uid uuid,
  p_unit_id text,
  p_reason text DEFAULT '',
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
  v_unit public.product_units%ROWTYPE;
  v_other_active_count integer;
  v_response jsonb;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER', 'CATALOG_EDITOR']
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

  IF COALESCE(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'REASON_REQUIRED';
  END IF;

  SELECT * INTO v_unit
  FROM public.product_units
  WHERE id = p_unit_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_UNIT_NOT_FOUND:%', p_unit_id;
  END IF;

  SELECT COUNT(*) INTO v_other_active_count
  FROM public.product_units
  WHERE product_id = v_unit.product_id
    AND is_active = true
    AND id <> v_unit.id;

  IF v_other_active_count = 0 THEN
    RAISE EXCEPTION 'CANNOT_DEACTIVATE_ONLY_ACTIVE_UNIT';
  END IF;

  PERFORM public.erp_apply_product_unit_deactivate(v_unit.id);

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text, v_actor.email, v_actor.role,
    'PRODUCT_UNIT_DEACTIVATED', 'product_unit', v_unit.id,
    format('Deactivated product unit %s (%s)', v_unit.unit_name, trim(p_reason)),
    jsonb_build_object('productId', v_unit.product_id, 'unitName', v_unit.unit_name, 'reason', trim(p_reason))
  );

  v_response := jsonb_build_object(
    'deduplicated', false,
    'unitId', v_unit.id,
    'productId', v_unit.product_id,
    'isActive', false
  );

  INSERT INTO public.erp_idempotency_keys (idempotency_key, operation, actor_uid, response)
  VALUES (p_idempotency_key, 'deactivate_product_unit_atomic', v_actor.uid::text, v_response);

  RETURN v_response;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Least-Privilege Table Grants for service_role
-- ----------------------------------------------------------------------------

-- sales_orders, sales_order_items, customer_prices, product_units: SELECT only
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
  public.sales_orders,
  public.sales_order_items,
  public.customer_prices,
  public.product_units
FROM service_role;

GRANT SELECT ON TABLE
  public.sales_orders,
  public.sales_order_items,
  public.customer_prices,
  public.product_units
TO service_role;

-- customers: remove credit_limit_piasters & payment_terms_days from service_role UPDATE
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.customers FROM service_role;
GRANT SELECT, UPDATE (
  shop_name, owner_name, phone, whatsapp, address, delivery_area, tax_number,
  is_active, notes, updated_at
) ON TABLE public.customers TO service_role;

-- drivers: remove direct INSERT & user_uid UPDATE from service_role
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.drivers FROM service_role;
GRANT SELECT, UPDATE (
  full_name, phone, vehicle_info, is_active, updated_at
) ON TABLE public.drivers TO service_role;

-- Re-assert TRUNCATE revocation across all public tables
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. Function Execute Privileges
-- ----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.erp_apply_sales_order_conversion(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_sales_order_upsert(text, text, text, text, text, bigint, integer, bigint, integer, bigint, bigint, bigint, text, text, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_sales_order_cancel(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_customer_credit_terms_update(text, bigint, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_driver_upsert(text, uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_customer_price_upsert(text, text, text, text, bigint, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_customer_price_deactivate(text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_product_unit_upsert(text, text, text, text, integer, bigint, text, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_product_unit_deactivate(text) FROM PUBLIC, anon, authenticated, service_role;

DO $$
BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_sales_order_conversion(text, text, text) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_sales_order_upsert(text, text, text, text, text, bigint, integer, bigint, integer, bigint, bigint, bigint, text, text, text, jsonb) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_sales_order_cancel(text, text, text) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_customer_credit_terms_update(text, bigint, integer) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_driver_upsert(text, uuid, text, text, text, boolean) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_customer_price_upsert(text, text, text, text, bigint, boolean, text) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_customer_price_deactivate(text, text) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_product_unit_upsert(text, text, text, text, integer, bigint, text, boolean, boolean) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.erp_apply_product_unit_deactivate(text) TO %I', current_user);
END $$;

REVOKE ALL ON FUNCTION public.create_sales_order_atomic(uuid, text, jsonb, integer, bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_sales_order_atomic(uuid, text, jsonb, integer, bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_sales_order_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_customer_credit_terms_atomic(uuid, text, bigint, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_driver_atomic(uuid, text, uuid, text, text, text, boolean, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_customer_price_atomic(uuid, text, text, text, bigint, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deactivate_customer_price_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_product_unit_atomic(uuid, text, text, text, integer, bigint, text, boolean, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.deactivate_product_unit_atomic(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_invoice_atomic(uuid, text, jsonb, integer, bigint, bigint, text, text, text, boolean, text, text, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_sales_order_atomic(uuid, text, jsonb, integer, bigint, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_sales_order_atomic(uuid, text, jsonb, integer, bigint, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_sales_order_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_customer_credit_terms_atomic(uuid, text, bigint, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_driver_atomic(uuid, text, uuid, text, text, text, boolean, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_customer_price_atomic(uuid, text, text, text, bigint, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.deactivate_customer_price_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_product_unit_atomic(uuid, text, text, text, integer, bigint, text, boolean, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.deactivate_product_unit_atomic(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_invoice_atomic(uuid, text, jsonb, integer, bigint, bigint, text, text, text, boolean, text, text, text, text) TO service_role;

COMMIT;
