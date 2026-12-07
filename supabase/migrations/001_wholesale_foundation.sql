-- ============================================================================
-- Migration 001: Wholesale Distribution Foundation (Additive & Backward-Safe)
-- Target: PostgreSQL 15+ (Supabase & Local PostgreSQL Test Verification)
-- Convention: ALL monetary values are stored in INTEGER PIASTERS (BIGINT).
--             1 EGP = 100 piasters. Tax & discount rates use BASIS POINTS (bps, 1% = 100 bps).
-- Safety: Strictly additive. Preserves all legacy tables, columns, rows,
--         owner lock, admin users, categories, products, orders, and audit logs.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Safe Additive Columns on Legacy Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS business_name_ar text NOT NULL DEFAULT '[BUSINESS_NAME]',
  ADD COLUMN IF NOT EXISTS business_name_en text NOT NULL DEFAULT '[BUSINESS_NAME]',
  ADD COLUMN IF NOT EXISTS tax_registration_number text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS commercial_register text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS invoice_footer_ar text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS invoice_footer_en text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS default_tax_rate_bps integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS max_sales_discount_bps integer NOT NULL DEFAULT 500,
  ADD COLUMN IF NOT EXISTS allow_negative_stock boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_credit_limit_piasters bigint NOT NULL DEFAULT 500000,
  ADD COLUMN IF NOT EXISTS default_payment_terms_days integer NOT NULL DEFAULT 14,
  ADD COLUMN IF NOT EXISTS delivery_fee_piasters bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'EGP';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_tax_bps_chk') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_tax_bps_chk CHECK (default_tax_rate_bps BETWEEN 0 AND 10000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_max_disc_bps_chk') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_max_disc_bps_chk CHECK (max_sales_discount_bps BETWEEN 0 AND 10000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_credit_limit_chk') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_credit_limit_chk CHECK (default_credit_limit_piasters BETWEEN 0 AND 100000000000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_payment_terms_chk') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_payment_terms_chk CHECK (default_payment_terms_days BETWEEN 0 AND 365);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_delivery_fee_piasters_chk') THEN
    ALTER TABLE public.store_settings
      ADD CONSTRAINT store_settings_delivery_fee_piasters_chk CHECK (delivery_fee_piasters BETWEEN 0 AND 100000000000);
  END IF;
END $$;

-- Backfill delivery_fee_piasters from legacy numeric delivery_fee safely
UPDATE public.store_settings
SET delivery_fee_piasters = ROUND(COALESCE(delivery_fee, 0) * 100)::bigint
WHERE delivery_fee_piasters = 0 AND COALESCE(delivery_fee, 0) > 0;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS barcode text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS base_unit text NOT NULL DEFAULT 'قطعة',
  ADD COLUMN IF NOT EXISTS purchase_cost_piasters bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wholesale_price_piasters bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_stock_alert integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS base_stock_quantity bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_rate_bps integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_purchase_cost_piasters_chk') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_purchase_cost_piasters_chk CHECK (purchase_cost_piasters BETWEEN 0 AND 100000000000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_wholesale_price_piasters_chk') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_wholesale_price_piasters_chk CHECK (wholesale_price_piasters BETWEEN 0 AND 100000000000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_min_stock_alert_chk') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_min_stock_alert_chk CHECK (min_stock_alert >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_tax_rate_bps_chk') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_tax_rate_bps_chk CHECK (tax_rate_bps BETWEEN 0 AND 10000);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products (barcode) WHERE barcode <> '';
CREATE INDEX IF NOT EXISTS idx_products_sku ON public.products (sku) WHERE sku <> '';

-- Backfill wholesale columns on legacy products without overwriting existing non-zero values
UPDATE public.products
SET
  base_unit = COALESCE(NULLIF(trim(unit), ''), 'قطعة'),
  wholesale_price_piasters = CASE
    WHEN wholesale_price_piasters = 0 THEN ROUND(COALESCE(price, 0) * 100)::bigint
    ELSE wholesale_price_piasters
  END,
  base_stock_quantity = CASE
    WHEN base_stock_quantity = 0 AND COALESCE(stock_quantity, 0) > 0 THEN stock_quantity::bigint
    ELSE base_stock_quantity
  END;

-- Expand admin_users & admin_invitations roles non-destructively (preserving legacy roles)
ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.admin_users'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.admin_users DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;

  ALTER TABLE public.admin_users
    ADD CONSTRAINT admin_users_role_wholesale_chk CHECK (
      role IN (
        'OWNER',
        'MANAGER',
        'SALES_EMPLOYEE',
        'WAREHOUSE_EMPLOYEE',
        'ACCOUNTANT',
        'DRIVER',
        'CATALOG_EDITOR',
        'ORDER_MANAGER',
        'SUPPORT_VIEWER'
      )
    );

  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.admin_invitations'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.admin_invitations DROP CONSTRAINT IF EXISTS %I', c.conname);
  END LOOP;

  ALTER TABLE public.admin_invitations
    ADD CONSTRAINT admin_invitations_role_wholesale_chk CHECK (
      role IN (
        'MANAGER',
        'SALES_EMPLOYEE',
        'WAREHOUSE_EMPLOYEE',
        'ACCOUNTANT',
        'DRIVER',
        'CATALOG_EDITOR',
        'ORDER_MANAGER',
        'SUPPORT_VIEWER'
      )
    );
END $$;

-- ----------------------------------------------------------------------------
-- 2. Sequential Business Document Number Sequences
-- ----------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.customer_code_seq START 1001;
CREATE SEQUENCE IF NOT EXISTS public.sales_order_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.invoice_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.payment_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.delivery_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.handover_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.return_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.purchase_number_seq START 1;

-- ----------------------------------------------------------------------------
-- 3. Multi-Unit Products, Stock Purchases & Immutable Stock Movements
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.product_units (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  unit_name text NOT NULL,
  unit_name_en text NOT NULL DEFAULT '',
  conversion_factor integer NOT NULL CHECK (conversion_factor >= 1 AND conversion_factor <= 100000),
  selling_price_piasters bigint NOT NULL CHECK (selling_price_piasters >= 1 AND selling_price_piasters <= 100000000000),
  barcode text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, unit_name)
);

CREATE INDEX IF NOT EXISTS idx_product_units_product
  ON public.product_units (product_id, is_active);

-- Backfill a default base-unit record (factor = 1) for every existing product
INSERT INTO public.product_units (
  id,
  product_id,
  unit_name,
  unit_name_en,
  conversion_factor,
  selling_price_piasters,
  barcode,
  is_default,
  is_active
)
SELECT
  'pu-' || p.id,
  p.id,
  COALESCE(NULLIF(trim(p.base_unit), ''), 'قطعة'),
  '',
  1,
  GREATEST(1, COALESCE(NULLIF(p.wholesale_price_piasters, 0), ROUND(COALESCE(p.price, 1) * 100)::bigint)),
  COALESCE(p.barcode, ''),
  true,
  true
FROM public.products p
ON CONFLICT (product_id, unit_name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.stock_purchases (
  id text PRIMARY KEY,
  purchase_number text NOT NULL UNIQUE,
  supplier_name text NOT NULL,
  supplier_invoice_ref text NOT NULL DEFAULT '',
  total_cost_piasters bigint NOT NULL CHECK (total_cost_piasters >= 0 AND total_cost_piasters <= 100000000000),
  notes text NOT NULL DEFAULT '',
  received_by_uid text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_purchase_items (
  id text PRIMARY KEY,
  purchase_id text NOT NULL REFERENCES public.stock_purchases(id) ON DELETE RESTRICT,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  unit_id text REFERENCES public.product_units(id) ON DELETE SET NULL,
  unit_name_snapshot text NOT NULL,
  conversion_factor integer NOT NULL CHECK (conversion_factor >= 1),
  quantity integer NOT NULL CHECK (quantity >= 1),
  base_quantity bigint NOT NULL CHECK (base_quantity >= 1),
  unit_cost_piasters bigint NOT NULL CHECK (unit_cost_piasters >= 0 AND unit_cost_piasters <= 100000000000),
  line_total_cost_piasters bigint NOT NULL CHECK (line_total_cost_piasters >= 0 AND line_total_cost_piasters <= 100000000000)
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (
    movement_type IN (
      'opening_stock',
      'purchase_receive',
      'invoice_deduct',
      'invoice_cancel_restore',
      'return_restore',
      'damaged_write_off',
      'manual_adjustment'
    )
  ),
  quantity_delta bigint NOT NULL,
  previous_base_qty bigint NOT NULL,
  new_base_qty bigint NOT NULL,
  unit_cost_piasters bigint NOT NULL DEFAULT 0 CHECK (unit_cost_piasters >= 0),
  reference_type text NOT NULL,
  reference_id text NOT NULL,
  reason text NOT NULL DEFAULT '',
  actor_uid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_created
  ON public.stock_movements (product_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_single_legacy_opening
  ON public.stock_movements (product_id)
  WHERE movement_type = 'opening_stock' AND reference_type = 'migration';

-- Idempotent opening_stock movement for every tracked legacy product with positive opening stock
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
-- 4. Wholesale Customers, Custom Prices & Immutable Sub-Ledger
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.customers (
  id text PRIMARY KEY,
  customer_code text NOT NULL UNIQUE,
  shop_name text NOT NULL,
  owner_name text NOT NULL DEFAULT '',
  phone text NOT NULL,
  whatsapp text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  delivery_area text NOT NULL DEFAULT '',
  tax_number text NOT NULL DEFAULT '',
  credit_limit_piasters bigint NOT NULL DEFAULT 0 CHECK (credit_limit_piasters BETWEEN 0 AND 100000000000),
  payment_terms_days integer NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 365),
  opening_balance_piasters bigint NOT NULL DEFAULT 0 CHECK (opening_balance_piasters BETWEEN -100000000000 AND 100000000000),
  cached_balance_piasters bigint NOT NULL DEFAULT 0 CHECK (cached_balance_piasters BETWEEN -100000000000 AND 100000000000),
  total_purchases_piasters bigint NOT NULL DEFAULT 0 CHECK (total_purchases_piasters >= 0),
  total_payments_piasters bigint NOT NULL DEFAULT 0 CHECK (total_payments_piasters >= 0),
  total_returns_piasters bigint NOT NULL DEFAULT 0 CHECK (total_returns_piasters >= 0),
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '',
  created_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers (phone);
CREATE INDEX IF NOT EXISTS idx_customers_active_name ON public.customers (is_active, shop_name);

CREATE TABLE IF NOT EXISTS public.customer_prices (
  id text PRIMARY KEY,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  unit_id text REFERENCES public.product_units(id) ON DELETE CASCADE,
  custom_price_piasters bigint NOT NULL CHECK (custom_price_piasters >= 1 AND custom_price_piasters <= 100000000000),
  is_active boolean NOT NULL DEFAULT true,
  updated_by_uid text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_prices_unique_key
  ON public.customer_prices (customer_id, product_id, COALESCE(unit_id, ''));

CREATE TABLE IF NOT EXISTS public.customer_ledger_transactions (
  id text PRIMARY KEY,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  entry_type text NOT NULL CHECK (
    entry_type IN (
      'opening_balance',
      'invoice_debit',
      'payment_credit',
      'return_credit',
      'invoice_cancel_credit',
      'cash_refund_debit',
      'manual_adjustment_debit',
      'manual_adjustment_credit'
    )
  ),
  debit_piasters bigint NOT NULL DEFAULT 0 CHECK (debit_piasters BETWEEN 0 AND 100000000000),
  credit_piasters bigint NOT NULL DEFAULT 0 CHECK (credit_piasters BETWEEN 0 AND 100000000000),
  reference_type text NOT NULL,
  reference_id text NOT NULL,
  description text NOT NULL DEFAULT '',
  actor_uid text NOT NULL,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_ledger_single_side_chk CHECK (
    (debit_piasters > 0 AND credit_piasters = 0)
    OR (credit_piasters > 0 AND debit_piasters = 0)
    OR (entry_type = 'opening_balance' AND debit_piasters = 0 AND credit_piasters = 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_customer_ledger_cust_created
  ON public.customer_ledger_transactions (customer_id, created_at DESC);

CREATE OR REPLACE VIEW public.customer_balances_view AS
SELECT
  c.id AS customer_id,
  c.customer_code,
  c.shop_name,
  c.credit_limit_piasters,
  c.cached_balance_piasters,
  COALESCE(SUM(l.debit_piasters - l.credit_piasters), 0)::bigint AS authoritative_balance_piasters,
  (c.cached_balance_piasters - COALESCE(SUM(l.debit_piasters - l.credit_piasters), 0))::bigint AS drift_piasters
FROM public.customers c
LEFT JOIN public.customer_ledger_transactions l ON l.customer_id = c.id
GROUP BY c.id, c.customer_code, c.shop_name, c.credit_limit_piasters, c.cached_balance_piasters;

-- ----------------------------------------------------------------------------
-- 5. Wholesale Sales Orders, Invoices & Payments
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.sales_orders (
  id text PRIMARY KEY,
  order_number text NOT NULL UNIQUE,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'pending_approval', 'confirmed', 'cancelled')
  ),
  subtotal_piasters bigint NOT NULL DEFAULT 0 CHECK (subtotal_piasters >= 0),
  discount_bps integer NOT NULL DEFAULT 0 CHECK (discount_bps BETWEEN 0 AND 10000),
  discount_total_piasters bigint NOT NULL DEFAULT 0 CHECK (discount_total_piasters >= 0),
  tax_rate_bps integer NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  tax_total_piasters bigint NOT NULL DEFAULT 0 CHECK (tax_total_piasters >= 0),
  delivery_fee_piasters bigint NOT NULL DEFAULT 0 CHECK (delivery_fee_piasters >= 0),
  total_piasters bigint NOT NULL DEFAULT 0 CHECK (total_piasters >= 0),
  notes text NOT NULL DEFAULT '',
  converted_invoice_id text DEFAULT '',
  created_by_uid text NOT NULL,
  cancelled_by_uid text DEFAULT '',
  cancellation_reason text DEFAULT '',
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_order_items (
  id text PRIMARY KEY,
  sales_order_id text NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  unit_id text REFERENCES public.product_units(id) ON DELETE SET NULL,
  unit_name_snapshot text NOT NULL,
  conversion_factor integer NOT NULL CHECK (conversion_factor >= 1),
  quantity integer NOT NULL CHECK (quantity >= 1),
  base_quantity bigint NOT NULL CHECK (base_quantity >= 1),
  unit_price_piasters bigint NOT NULL CHECK (unit_price_piasters >= 1),
  line_total_piasters bigint NOT NULL CHECK (line_total_piasters >= 0)
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id text PRIMARY KEY,
  invoice_number text NOT NULL UNIQUE,
  sales_order_id text REFERENCES public.sales_orders(id) ON DELETE SET NULL,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'confirmed' CHECK (
    status IN ('confirmed', 'partially_paid', 'paid', 'cancelled', 'partially_returned', 'returned')
  ),
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (
    delivery_status IN ('pending', 'assigned', 'out_for_delivery', 'delivered', 'failed', 'cancelled')
  ),
  subtotal_piasters bigint NOT NULL CHECK (subtotal_piasters >= 0 AND subtotal_piasters <= 100000000000),
  discount_bps integer NOT NULL DEFAULT 0 CHECK (discount_bps BETWEEN 0 AND 10000),
  discount_total_piasters bigint NOT NULL DEFAULT 0 CHECK (discount_total_piasters >= 0 AND discount_total_piasters <= 100000000000),
  tax_rate_bps integer NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  tax_total_piasters bigint NOT NULL DEFAULT 0 CHECK (tax_total_piasters >= 0 AND tax_total_piasters <= 100000000000),
  delivery_fee_piasters bigint NOT NULL DEFAULT 0 CHECK (delivery_fee_piasters >= 0 AND delivery_fee_piasters <= 100000000000),
  total_piasters bigint NOT NULL CHECK (total_piasters >= 0 AND total_piasters <= 100000000000),
  paid_piasters bigint NOT NULL DEFAULT 0 CHECK (paid_piasters >= 0),
  returned_piasters bigint NOT NULL DEFAULT 0 CHECK (returned_piasters >= 0),
  remaining_piasters bigint NOT NULL CHECK (remaining_piasters >= 0),
  payment_terms_days integer NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 365),
  due_date timestamptz,
  credit_override_applied boolean NOT NULL DEFAULT false,
  discount_override_applied boolean NOT NULL DEFAULT false,
  negative_stock_override_applied boolean NOT NULL DEFAULT false,
  approved_by_uid text NOT NULL DEFAULT '',
  approval_reason text NOT NULL DEFAULT '',
  cancelled_at timestamptz,
  cancelled_by_uid text NOT NULL DEFAULT '',
  cancellation_reason text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by_uid text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invoices_customer_created
  ON public.invoices (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_status
  ON public.invoices (status, delivery_status);

CREATE TABLE IF NOT EXISTS public.invoice_items (
  id text PRIMARY KEY,
  invoice_id text NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot text NOT NULL,
  unit_id text REFERENCES public.product_units(id) ON DELETE SET NULL,
  unit_name_snapshot text NOT NULL,
  conversion_factor integer NOT NULL CHECK (conversion_factor >= 1),
  quantity integer NOT NULL CHECK (quantity >= 1),
  base_quantity bigint NOT NULL CHECK (base_quantity >= 1),
  returned_base_quantity bigint NOT NULL DEFAULT 0 CHECK (returned_base_quantity >= 0 AND returned_base_quantity <= base_quantity),
  unit_price_piasters bigint NOT NULL CHECK (unit_price_piasters >= 1 AND unit_price_piasters <= 100000000000),
  cost_price_snapshot_piasters bigint NOT NULL DEFAULT 0 CHECK (cost_price_snapshot_piasters >= 0),
  line_discount_bps integer NOT NULL DEFAULT 0 CHECK (line_discount_bps BETWEEN 0 AND 10000),
  line_discount_piasters bigint NOT NULL DEFAULT 0 CHECK (line_discount_piasters >= 0),
  line_total_piasters bigint NOT NULL CHECK (line_total_piasters >= 0),
  price_source text NOT NULL DEFAULT 'wholesale' CHECK (price_source IN ('wholesale', 'unit', 'customer_custom')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice
  ON public.invoice_items (invoice_id);

CREATE TABLE IF NOT EXISTS public.payments (
  id text PRIMARY KEY,
  payment_number text NOT NULL UNIQUE,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  invoice_id text REFERENCES public.invoices(id) ON DELETE RESTRICT,
  amount_piasters bigint NOT NULL CHECK (amount_piasters > 0 AND amount_piasters <= 100000000000),
  payment_method text NOT NULL CHECK (
    payment_method IN ('cash', 'bank_transfer', 'vodafone_cash', 'cheque', 'driver_handover')
  ),
  source_type text NOT NULL DEFAULT 'office' CHECK (
    source_type IN ('office', 'invoice_upfront', 'driver_handover')
  ),
  handover_id text NOT NULL DEFAULT '',
  reference_number text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  received_by_uid text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_customer_created
  ON public.payments (customer_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Drivers, Deliveries & 5-Stage Cash Reconciliation
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.drivers (
  id text PRIMARY KEY,
  user_uid uuid UNIQUE,
  full_name text NOT NULL,
  phone text NOT NULL,
  vehicle_info text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  held_cash_piasters bigint NOT NULL DEFAULT 0 CHECK (held_cash_piasters >= 0),
  total_collected_piasters bigint NOT NULL DEFAULT 0 CHECK (total_collected_piasters >= 0),
  total_handed_over_piasters bigint NOT NULL DEFAULT 0 CHECK (total_handed_over_piasters >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.deliveries (
  id text PRIMARY KEY,
  delivery_number text NOT NULL UNIQUE,
  invoice_id text NOT NULL UNIQUE REFERENCES public.invoices(id) ON DELETE RESTRICT,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  driver_id text NOT NULL REFERENCES public.drivers(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'assigned' CHECK (
    status IN ('assigned', 'out_for_delivery', 'delivered', 'failed', 'cancelled')
  ),
  amount_to_collect_piasters bigint NOT NULL DEFAULT 0 CHECK (amount_to_collect_piasters >= 0),
  collected_by_driver_piasters bigint NOT NULL DEFAULT 0 CHECK (collected_by_driver_piasters >= 0),
  reconciled_by_accountant_piasters bigint NOT NULL DEFAULT 0 CHECK (reconciled_by_accountant_piasters >= 0),
  assigned_by_uid text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz,
  delivered_at timestamptz,
  failure_reason text NOT NULL DEFAULT '',
  proof_notes text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deliveries_driver_status
  ON public.deliveries (driver_id, status);

CREATE TABLE IF NOT EXISTS public.delivery_items (
  id text PRIMARY KEY,
  delivery_id text NOT NULL REFERENCES public.deliveries(id) ON DELETE CASCADE,
  invoice_item_id text NOT NULL REFERENCES public.invoice_items(id) ON DELETE RESTRICT,
  product_id text NOT NULL,
  product_name_snapshot text NOT NULL,
  unit_name_snapshot text NOT NULL,
  ordered_quantity integer NOT NULL CHECK (ordered_quantity >= 1),
  delivered_quantity integer NOT NULL DEFAULT 0 CHECK (delivered_quantity >= 0)
);

CREATE TABLE IF NOT EXISTS public.driver_cash_handovers (
  id text PRIMARY KEY,
  handover_number text NOT NULL UNIQUE,
  driver_id text NOT NULL REFERENCES public.drivers(id) ON DELETE RESTRICT,
  delivery_id text REFERENCES public.deliveries(id) ON DELETE RESTRICT,
  handed_over_piasters bigint NOT NULL CHECK (handed_over_piasters > 0 AND handed_over_piasters <= 100000000000),
  reconciled_piasters bigint NOT NULL DEFAULT 0 CHECK (reconciled_piasters >= 0),
  variance_piasters bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending_reconciliation' CHECK (
    status IN ('pending_reconciliation', 'reconciled', 'disputed')
  ),
  submitted_by_uid text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reconciled_by_uid text NOT NULL DEFAULT '',
  reconciled_at timestamptz,
  notes text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_handovers_driver_status
  ON public.driver_cash_handovers (driver_id, status);

CREATE OR REPLACE VIEW public.driver_cash_summary_view AS
SELECT
  d.id AS driver_id,
  d.full_name,
  d.phone,
  COALESCE(SUM(del.amount_to_collect_piasters), 0)::bigint AS total_due_from_customers_piasters,
  d.total_collected_piasters AS total_collected_by_driver_piasters,
  d.held_cash_piasters,
  d.total_handed_over_piasters,
  COALESCE((
    SELECT SUM(h.reconciled_piasters)
    FROM public.driver_cash_handovers h
    WHERE h.driver_id = d.id AND h.status = 'reconciled'
  ), 0)::bigint AS total_reconciled_by_accountant_piasters,
  COALESCE((
    SELECT SUM(h.handed_over_piasters)
    FROM public.driver_cash_handovers h
    WHERE h.driver_id = d.id AND h.status = 'pending_reconciliation'
  ), 0)::bigint AS pending_reconciliation_piasters
FROM public.drivers d
LEFT JOIN public.deliveries del ON del.driver_id = d.id AND del.status <> 'cancelled'
GROUP BY d.id, d.full_name, d.phone, d.total_collected_piasters, d.held_cash_piasters, d.total_handed_over_piasters;

-- ----------------------------------------------------------------------------
-- 7. Returns, Damaged Goods, Expenses & Company Cash Register
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.returns (
  id text PRIMARY KEY,
  return_number text NOT NULL UNIQUE,
  invoice_id text NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  return_type text NOT NULL CHECK (return_type IN ('full_return', 'partial_return', 'damaged_goods')),
  refund_mode text NOT NULL CHECK (refund_mode IN ('credit_to_account', 'cash_refund')),
  total_return_piasters bigint NOT NULL CHECK (total_return_piasters > 0 AND total_return_piasters <= 100000000000),
  reason text NOT NULL DEFAULT '',
  created_by_uid text NOT NULL,
  approved_by_uid text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.return_items (
  id text PRIMARY KEY,
  return_id text NOT NULL REFERENCES public.returns(id) ON DELETE RESTRICT,
  invoice_item_id text NOT NULL REFERENCES public.invoice_items(id) ON DELETE RESTRICT,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  unit_id text REFERENCES public.product_units(id) ON DELETE SET NULL,
  conversion_factor integer NOT NULL CHECK (conversion_factor >= 1),
  quantity integer NOT NULL CHECK (quantity >= 1),
  base_quantity bigint NOT NULL CHECK (base_quantity >= 1),
  is_damaged boolean NOT NULL DEFAULT false,
  restore_stock boolean NOT NULL DEFAULT true,
  unit_refund_piasters bigint NOT NULL CHECK (unit_refund_piasters >= 0),
  line_refund_piasters bigint NOT NULL CHECK (line_refund_piasters >= 0)
);

CREATE TABLE IF NOT EXISTS public.expenses (
  id text PRIMARY KEY,
  category text NOT NULL,
  description text NOT NULL,
  amount_piasters bigint NOT NULL CHECK (amount_piasters > 0 AND amount_piasters <= 100000000000),
  payment_source text NOT NULL DEFAULT 'cash_register' CHECK (
    payment_source IN ('cash_register', 'bank_transfer', 'other')
  ),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  recorded_by_uid text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cash_register_entries (
  id text PRIMARY KEY,
  entry_type text NOT NULL CHECK (
    entry_type IN (
      'opening_float',
      'customer_payment',
      'driver_handover_reconciled',
      'expense_outflow',
      'cash_refund_outflow',
      'manual_adjustment'
    )
  ),
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  amount_piasters bigint NOT NULL CHECK (amount_piasters > 0 AND amount_piasters <= 100000000000),
  reference_type text NOT NULL,
  reference_id text NOT NULL,
  description text NOT NULL DEFAULT '',
  actor_uid text NOT NULL,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cash_register_closings (
  id text PRIMARY KEY,
  closing_date date NOT NULL UNIQUE,
  expected_cash_piasters bigint NOT NULL,
  counted_cash_piasters bigint NOT NULL CHECK (counted_cash_piasters >= 0),
  variance_piasters bigint NOT NULL,
  notes text NOT NULL DEFAULT '',
  closed_by_uid text NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 8. Immutability & Financial Integrity Triggers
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

CREATE OR REPLACE FUNCTION public.erp_forbid_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_LEDGER_RECORD:% cannot be modified or deleted', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_customer_ledger_immutable ON public.customer_ledger_transactions;
CREATE TRIGGER trg_customer_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.customer_ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_stock_movements_immutable ON public.stock_movements;
CREATE TRIGGER trg_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_cash_register_entries_immutable ON public.cash_register_entries;
CREATE TRIGGER trg_cash_register_entries_immutable
  BEFORE UPDATE OR DELETE ON public.cash_register_entries
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_payments_immutable ON public.payments;
CREATE TRIGGER trg_payments_immutable
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

DROP TRIGGER IF EXISTS trg_returns_immutable ON public.returns;
CREATE TRIGGER trg_returns_immutable
  BEFORE UPDATE OR DELETE ON public.returns
  FOR EACH ROW EXECUTE FUNCTION public.erp_forbid_mutation();

-- MUST remain SECURITY INVOKER so current_user reflects the actual role modifying
-- public.customers. Only erp_apply_customer_ledger_update (owned by erp_ledger_writer)
-- executes with current_user = 'erp_ledger_writer'. Custom GUCs have ZERO effect.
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
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_guard_balance ON public.customers;
CREATE TRIGGER trg_customers_guard_balance
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_customer_cached_aggregates();

-- MUST remain SECURITY INVOKER so current_user reflects the actual role modifying
-- public.invoices. Only erp_apply_invoice_financial_update (owned by erp_ledger_writer)
-- executes with current_user = 'erp_ledger_writer'. Custom GUCs have ZERO effect.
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
    OR NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at
    OR NEW.cancelled_by_uid IS DISTINCT FROM OLD.cancelled_by_uid
    OR NEW.cancellation_reason IS DISTINCT FROM OLD.cancellation_reason
  ) AND current_user IS DISTINCT FROM 'erp_ledger_writer' THEN
    RAISE EXCEPTION 'INVOICE_DIRECT_FINANCIAL_UPDATE_FORBIDDEN';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_guard ON public.invoices;
CREATE TRIGGER trg_invoices_guard
  BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.erp_guard_invoice_mutation();

COMMIT;
