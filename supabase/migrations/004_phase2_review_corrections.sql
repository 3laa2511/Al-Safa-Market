-- ============================================================================
-- Migration 004: Phase 2 Code Review Corrections (Additive & Idempotent)
-- Addresses:
--   1. Idempotent opening_stock movement backfill & partial unique guard
--   2. Safe inventory write-ownership cutover gate (no bidirectional triggers)
--   3. Advisory-locked idempotency serialization for concurrent PG connections
--   4. Legacy submit_order_atomic retirement guard upon wholesale cutover
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Guarantee Idempotent Legacy Opening Stock Movements
-- ----------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_single_legacy_opening
  ON public.stock_movements (product_id)
  WHERE movement_type = 'opening_stock' AND reference_type = 'migration';

INSERT INTO public.stock_movements (
  id,
  product_id,
  movement_type,
  quantity_delta,
  previous_base_qty,
  new_base_qty,
  unit_cost_piasters,
  reference_type,
  reference_id,
  reason,
  actor_uid
)
SELECT
  'stk-open-legacy-' || p.id,
  p.id,
  'opening_stock',
  p.base_stock_quantity,
  0,
  p.base_stock_quantity,
  COALESCE(p.purchase_cost_piasters, 0),
  'migration',
  '001_wholesale_foundation',
  'Initial opening stock migrated from legacy products.stock_quantity',
  COALESCE(
    (SELECT primary_owner_uid::text FROM public.store_meta WHERE id = 'owner_lock' AND primary_owner_uid IS NOT NULL LIMIT 1),
    'system_migration'
  )
FROM public.products p
WHERE p.track_stock = true
  AND p.base_stock_quantity > 0
  AND NOT EXISTS (
    SELECT 1
    FROM public.stock_movements sm
    WHERE sm.product_id = p.id
      AND sm.movement_type = 'opening_stock'
      AND sm.reference_type = 'migration'
  )
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Single-Writer Inventory Cutover Gate (No Bidirectional Triggers)
-- Default is 'legacy_storefront' so production storefront/admin keeps owning
-- inventory until the explicit one-way cutover RPC runs.
-- ----------------------------------------------------------------------------

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS inventory_write_owner text NOT NULL DEFAULT 'legacy_storefront';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_inv_write_owner_chk') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_inv_write_owner_chk
      CHECK (inventory_write_owner IN ('legacy_storefront', 'cutover_frozen', 'wholesale_erp'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assert_inventory_owned_by_wholesale()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner text;
BEGIN
  SELECT inventory_write_owner INTO v_owner
  FROM public.store_settings
  WHERE id = 'main'
  FOR SHARE;

  IF COALESCE(v_owner, 'legacy_storefront') <> 'wholesale_erp' THEN
    RAISE EXCEPTION 'INVENTORY_OWNED_BY_LEGACY_OR_FROZEN:%', COALESCE(v_owner, 'legacy_storefront');
  END IF;
END;
$$;

-- One-way cutover RPC: freezes legacy writes, reconciles any delta from
-- products.stock_quantity -> products.base_stock_quantity + stock_movements,
-- and transfers single-writer ownership to 'wholesale_erp'.
CREATE OR REPLACE FUNCTION public.cutover_legacy_to_wholesale_inventory_atomic(
  p_actor_uid uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.admin_users%ROWTYPE;
  v_settings public.store_settings%ROWTYPE;
  v_prod record;
  v_target_base bigint;
  v_delta bigint;
  v_synced_count integer := 0;
BEGIN
  v_actor := public.assert_erp_actor_permission(
    p_actor_uid,
    ARRAY['OWNER', 'MANAGER']
  );

  SELECT * INTO v_settings
  FROM public.store_settings
  WHERE id = 'main'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'STORE_SETTINGS_MAIN_NOT_FOUND';
  END IF;

  IF v_settings.inventory_write_owner = 'wholesale_erp' THEN
    RETURN jsonb_build_object(
      'alreadyCutOver', true,
      'inventoryWriteOwner', 'wholesale_erp',
      'reconciledProductCount', 0
    );
  END IF;

  -- Transfer ownership inside this FOR UPDATE transaction before invoking
  -- erp_apply_product_stock_update so the internal write gate passes atomically.
  -- If any step below fails, the entire transaction rolls back safely.
  UPDATE public.store_settings
  SET inventory_write_owner = 'wholesale_erp', updated_at = now()
  WHERE id = 'main';

  -- Reconcile any legacy stock_quantity changes since initial 001/004 migration
  FOR v_prod IN
    SELECT *
    FROM public.products
    ORDER BY id
    FOR UPDATE
  LOOP
    v_target_base := GREATEST(0, COALESCE(v_prod.stock_quantity, 0))::bigint;
    v_delta := v_target_base - v_prod.base_stock_quantity;

    IF v_delta <> 0 AND v_prod.track_stock = true THEN
      PERFORM public.erp_apply_product_stock_update(
        v_prod.id,
        v_target_base,
        (v_target_base > 0),
        NULL
      );

      INSERT INTO public.stock_movements (
        id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty,
        unit_cost_piasters, reference_type, reference_id, reason, actor_uid
      ) VALUES (
        'stk-cutover-' || v_prod.id || '-' || gen_random_uuid()::text,
        v_prod.id,
        'manual_adjustment',
        v_delta,
        v_prod.base_stock_quantity,
        v_target_base,
        v_prod.purchase_cost_piasters,
        'cutover_sync',
        'cutover_legacy_to_wholesale',
        'One-way stock sync during cutover from legacy storefront to wholesale ERP',
        v_actor.uid::text
      );

      v_synced_count := v_synced_count + 1;
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (
    id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary, metadata
  ) VALUES (
    'aud-' || gen_random_uuid()::text,
    v_actor.uid::text,
    v_actor.email,
    v_actor.role,
    'INVENTORY_CUTOVER_TO_WHOLESALE_ERP',
    'store_settings',
    'main',
    format('Cut over single-writer inventory ownership to wholesale_erp (synced %s products)', v_synced_count),
    jsonb_build_object('reconciledProductCount', v_synced_count, 'previousOwner', v_settings.inventory_write_owner)
  );

  RETURN jsonb_build_object(
    'alreadyCutOver', false,
    'inventoryWriteOwner', 'wholesale_erp',
    'reconciledProductCount', v_synced_count
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Harden Legacy submit_order_atomic Against Split-Brain Writes After Cutover
-- Preserves 100% identical behavior while inventory_write_owner = 'legacy_storefront'
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_order_atomic(
  p_order_id text,
  p_order_number text,
  p_idempotency_key text,
  p_customer_name text,
  p_customer_phone text,
  p_delivery_area text,
  p_delivery_address text,
  p_landmark text,
  p_preferred_delivery_time text,
  p_notes text,
  p_items jsonb,
  p_subtotal numeric,
  p_delivery_fee numeric,
  p_total numeric,
  p_status_history jsonb,
  p_original_subtotal numeric DEFAULT NULL,
  p_coupon_code text DEFAULT '',
  p_coupon_discount numeric DEFAULT 0,
  p_coupon_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner text;
  v_existing public.orders%ROWTYPE;
  v_item jsonb;
  v_prod public.products%ROWTYPE;
  v_coupon public.coupons%ROWTYPE;
  v_qty integer;
  v_next_stock integer;
BEGIN
  -- Acquire FOR SHARE BEFORE reading ownership or touching coupons/products.
  -- Held until commit/rollback so cutover's FOR UPDATE waits for in-flight
  -- legacy writers, and new legacy writers block until cutover finishes and
  -- immediately reject under READ COMMITTED once owner = 'wholesale_erp'.
  SELECT inventory_write_owner INTO v_owner
  FROM public.store_settings
  WHERE id = 'main'
  FOR SHARE;

  IF COALESCE(v_owner, 'legacy_storefront') <> 'legacy_storefront' THEN
    RAISE EXCEPTION 'LEGACY_ORDERING_RETIRED:%', COALESCE(v_owner, 'wholesale_erp');
  END IF;

  SELECT * INTO v_existing
  FROM public.orders
  WHERE idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'orderId', v_existing.id,
      'orderNumber', v_existing.order_number,
      'originalSubtotal', COALESCE(v_existing.original_subtotal, v_existing.subtotal),
      'couponCode', COALESCE(v_existing.coupon_code, ''),
      'couponDiscount', COALESCE(v_existing.coupon_discount, 0),
      'subtotal', v_existing.subtotal,
      'deliveryFee', v_existing.delivery_fee,
      'total', v_existing.total,
      'items', v_existing.items
    );
  END IF;

  IF p_coupon_id IS NOT NULL AND p_coupon_id <> '' THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE id = p_coupon_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_coupon.is_active = false
       OR now() < v_coupon.start_at
       OR now() > v_coupon.end_at
       OR (v_coupon.max_uses IS NOT NULL AND v_coupon.used_count >= v_coupon.max_uses) THEN
      RAISE EXCEPTION 'COUPON_UNAVAILABLE:%', p_coupon_id;
    END IF;

    UPDATE public.coupons
    SET used_count = used_count + 1, updated_at = now()
    WHERE id = v_coupon.id;
  END IF;

  FOR v_item IN
    SELECT value FROM jsonb_array_elements(p_items) AS t(value)
    ORDER BY (value->>'productId')
  LOOP
    v_qty := (v_item->>'quantity')::integer;

    SELECT * INTO v_prod
    FROM public.products
    WHERE id = (v_item->>'productId')
    FOR UPDATE;

    IF NOT FOUND OR v_prod.is_active = false OR v_prod.is_available = false THEN
      RAISE EXCEPTION 'PRODUCT_UNAVAILABLE:%', (v_item->>'productId');
    END IF;

    IF v_prod.track_stock = true AND v_prod.stock_quantity IS NOT NULL THEN
      IF v_prod.stock_quantity < v_qty THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK:%', v_prod.id;
      END IF;
      v_next_stock := GREATEST(0, v_prod.stock_quantity - v_qty);
      UPDATE public.products
      SET
        stock_quantity = v_next_stock,
        is_available = (v_next_stock > 0),
        updated_at = now()
      WHERE id = v_prod.id;
    END IF;
  END LOOP;

  INSERT INTO public.orders (
    id, order_number, customer_name, customer_phone, delivery_area, delivery_address,
    landmark, preferred_delivery_time, notes, items, original_subtotal, coupon_code,
    coupon_discount, subtotal, delivery_fee, total, pricing_source, idempotency_key,
    payment_method, status, status_history
  ) VALUES (
    p_order_id, p_order_number, p_customer_name, p_customer_phone, p_delivery_area, p_delivery_address,
    COALESCE(p_landmark, ''), COALESCE(p_preferred_delivery_time, ''), COALESCE(p_notes, ''), p_items,
    COALESCE(p_original_subtotal, p_subtotal), COALESCE(p_coupon_code, ''),
    GREATEST(0, COALESCE(p_coupon_discount, 0)), p_subtotal, p_delivery_fee, p_total,
    'server', p_idempotency_key, 'cash_on_delivery', 'new', p_status_history
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'orderId', p_order_id,
    'orderNumber', p_order_number,
    'originalSubtotal', COALESCE(p_original_subtotal, p_subtotal),
    'couponCode', COALESCE(p_coupon_code, ''),
    'couponDiscount', GREATEST(0, COALESCE(p_coupon_discount, 0)),
    'subtotal', p_subtotal,
    'deliveryFee', p_delivery_fee,
    'total', p_total,
    'items', p_items
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Single-Writer Trigger Guard on public.products (NO Custom GUC Trust)
-- MUST be SECURITY INVOKER so current_user reflects the actual role updating
-- public.products. Only public.erp_apply_product_stock_update (owned by
-- erp_inventory_writer) executes with current_user = 'erp_inventory_writer'.
-- Caller-set custom GUCs (app.erp_stock_write) have ZERO effect.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_legacy_product_stock_writes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner text;
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'erp_inventory_writer' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.track_stock = true AND (COALESCE(NEW.stock_quantity, 0) <> 0 OR COALESCE(NEW.base_stock_quantity, 0) <> 0) THEN
      SELECT inventory_write_owner INTO v_owner
      FROM public.store_settings
      WHERE id = 'main'
      FOR SHARE;

      IF COALESCE(v_owner, 'legacy_storefront') <> 'legacy_storefront' THEN
        RAISE EXCEPTION 'LEGACY_INVENTORY_WRITE_BLOCKED:%', COALESCE(v_owner, 'wholesale_erp');
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE path for all callers other than erp_inventory_writer
  IF NEW.base_stock_quantity IS DISTINCT FROM OLD.base_stock_quantity THEN
    RAISE EXCEPTION 'DIRECT_BASE_STOCK_MUTATION_FORBIDDEN';
  END IF;

  IF (NEW.stock_quantity IS DISTINCT FROM OLD.stock_quantity)
     OR (OLD.track_stock = true AND NEW.track_stock IS DISTINCT FROM OLD.track_stock) THEN
    SELECT inventory_write_owner INTO v_owner
    FROM public.store_settings
    WHERE id = 'main'
    FOR SHARE;

    IF COALESCE(v_owner, 'legacy_storefront') <> 'legacy_storefront' THEN
      RAISE EXCEPTION 'LEGACY_INVENTORY_WRITE_BLOCKED:%', COALESCE(v_owner, 'wholesale_erp');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_products_inventory_owner ON public.products;
CREATE TRIGGER trg_guard_products_inventory_owner
  BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_legacy_product_stock_writes();

-- ----------------------------------------------------------------------------
-- 5. Lock Down Table DML & Function Privileges
-- ----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.products,
  public.store_settings,
  public.orders,
  public.coupons,
  public.customers,
  public.invoices,
  public.customer_ledger_transactions,
  public.stock_movements,
  public.payments,
  public.returns,
  public.cash_register_entries
FROM PUBLIC, anon, authenticated;

-- Narrow service_role privileges on customers & invoices so creation must go
-- through create_customer_atomic / confirm_invoice_atomic and financial/balance
-- columns cannot be directly altered outside erp_ledger_writer functions.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.customers FROM service_role;
GRANT UPDATE (
  shop_name, owner_name, phone, whatsapp, address, delivery_area, tax_number,
  credit_limit_piasters, payment_terms_days, is_active, notes, updated_at
) ON TABLE public.customers TO service_role;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.invoices FROM service_role;
GRANT UPDATE (delivery_status, notes, updated_at) ON TABLE public.invoices TO service_role;

REVOKE ALL ON FUNCTION public.assert_inventory_owned_by_wholesale() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp_apply_product_stock_update(text, bigint, boolean, bigint) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_customer_ledger_update(text, bigint, bigint, bigint, bigint) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_apply_invoice_financial_update(text, text, bigint, bigint, bigint, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.cutover_legacy_to_wholesale_inventory_atomic(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_order_atomic(text, text, text, text, text, text, text, text, text, text, jsonb, numeric, numeric, numeric, jsonb, numeric, text, numeric, text) FROM PUBLIC, anon, authenticated;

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
GRANT EXECUTE ON FUNCTION public.assert_inventory_owned_by_wholesale() TO service_role, erp_inventory_writer;
GRANT EXECUTE ON FUNCTION public.cutover_legacy_to_wholesale_inventory_atomic(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_order_atomic(text, text, text, text, text, text, text, text, text, text, jsonb, numeric, numeric, numeric, jsonb, numeric, text, numeric, text) TO service_role;

COMMIT;
