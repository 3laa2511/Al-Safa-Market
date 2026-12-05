-- ============================================================================
-- Al Safa Market (الصفا ماركت) — Supabase PostgreSQL Schema, RLS & Atomic RPCs
-- Run this entire script ONCE in Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core Store & Catalog Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.store_settings (
  id text PRIMARY KEY DEFAULT 'main',
  store_name_ar text NOT NULL DEFAULT 'الصفا ماركت',
  store_name_en text NOT NULL DEFAULT 'Al Safa Market',
  store_subtitle_ar text DEFAULT 'بقالة طازجة وتوصيل سريع لباب البيت',
  store_subtitle_en text DEFAULT 'Fresh Groceries & Fast Home Delivery',
  logo_url text NOT NULL DEFAULT '',
  logo_path text DEFAULT '',
  whatsapp_number text NOT NULL DEFAULT '20XXXXXXXXXX',
  phone_number text NOT NULL DEFAULT '01XXXXXXXXX',
  contact_email text NOT NULL DEFAULT 'Alaa.moagaza2016@gmail.com',
  address text NOT NULL DEFAULT '',
  address_en text DEFAULT '',
  opening_hours text NOT NULL DEFAULT '',
  opening_hours_en text DEFAULT '',
  delivery_info text NOT NULL DEFAULT '',
  delivery_info_en text DEFAULT '',
  estimated_delivery_time_ar text DEFAULT '٣٠ - ٤٥ دقيقة',
  estimated_delivery_time_en text DEFAULT '30 - 45 mins',
  is_open boolean NOT NULL DEFAULT true,
  online_ordering_enabled boolean NOT NULL DEFAULT true,
  delivery_fee numeric(10,2) NOT NULL DEFAULT 20 CHECK (delivery_fee >= 0 AND delivery_fee <= 10000),
  free_delivery_threshold numeric(10,2) NOT NULL DEFAULT 350 CHECK (free_delivery_threshold >= 0 AND free_delivery_threshold <= 100000),
  minimum_order numeric(10,2) NOT NULL DEFAULT 50 CHECK (minimum_order >= 0 AND minimum_order <= 100000),
  delivery_areas jsonb NOT NULL DEFAULT '[]'::jsonb,
  primary_color text NOT NULL DEFAULT '#F97316',
  secondary_color text NOT NULL DEFAULT '#14181E',
  accent_color text NOT NULL DEFAULT '#22C55E',
  background_color text DEFAULT '#0B0D10',
  surface_color text DEFAULT '#14181E',
  text_color text DEFAULT '#F4F5F7',
  hero_title text NOT NULL DEFAULT '',
  hero_title_en text DEFAULT '',
  hero_subtitle text NOT NULL DEFAULT '',
  hero_subtitle_en text DEFAULT '',
  hero_image_url text NOT NULL DEFAULT '',
  hero_image_path text DEFAULT '',
  promo_banner_text text NOT NULL DEFAULT '',
  promo_banner_text_en text DEFAULT '',
  show_promo_banner boolean NOT NULL DEFAULT true,
  announcement_ar text DEFAULT '',
  announcement_en text DEFAULT '',
  show_announcement_bar boolean NOT NULL DEFAULT true,
  show_categories_section boolean NOT NULL DEFAULT true,
  show_featured_section boolean NOT NULL DEFAULT true,
  show_offers_section boolean NOT NULL DEFAULT true,
  show_popular_section boolean NOT NULL DEFAULT true,
  show_new_section boolean NOT NULL DEFAULT true,
  banners jsonb NOT NULL DEFAULT '[]'::jsonb,
  homepage_sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  products_per_row integer NOT NULL DEFAULT 4 CHECK (products_per_row IN (2, 3, 4)),
  default_sort text NOT NULL DEFAULT 'default',
  show_unavailable_products boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id text PRIMARY KEY,
  name text NOT NULL,
  name_ar text DEFAULT '',
  name_en text DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  image_path text DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0 AND sort_order <= 10000),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_categories_active_sort
  ON public.categories (is_active, sort_order);

CREATE TABLE IF NOT EXISTS public.products (
  id text PRIMARY KEY,
  name text NOT NULL,
  name_ar text DEFAULT '',
  name_en text DEFAULT '',
  description text NOT NULL DEFAULT '',
  description_ar text DEFAULT '',
  description_en text DEFAULT '',
  sku text DEFAULT '',
  package_size text DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  image_path text DEFAULT '',
  gallery_images jsonb NOT NULL DEFAULT '[]'::jsonb,
  category_id text NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  price numeric(12,2) NOT NULL CHECK (price > 0 AND price <= 1000000),
  sale_price numeric(12,2) CHECK (sale_price IS NULL OR (sale_price > 0 AND sale_price < price)),
  discount_type text NOT NULL DEFAULT 'none' CHECK (discount_type IN ('none', 'percentage', 'fixed')),
  discount_value numeric(12,2) CHECK (discount_value IS NULL OR discount_value >= 0),
  discount_start_at timestamptz,
  discount_end_at timestamptz,
  unit text NOT NULL DEFAULT 'قطعة',
  stock_quantity integer CHECK (stock_quantity IS NULL OR stock_quantity >= 0),
  track_stock boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_available boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  is_popular boolean NOT NULL DEFAULT false,
  is_new boolean NOT NULL DEFAULT false,
  badges jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0 AND sort_order <= 10000),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_public_sort
  ON public.products (is_active, is_available, sort_order);
CREATE INDEX IF NOT EXISTS idx_products_category
  ON public.products (category_id);

CREATE TABLE IF NOT EXISTS public.promotions (
  id text PRIMARY KEY,
  title_ar text NOT NULL,
  title_en text NOT NULL DEFAULT '',
  description_ar text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  badge_ar text NOT NULL DEFAULT '',
  badge_en text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  image_path text DEFAULT '',
  discount_type text NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(12,2) NOT NULL CHECK (
    discount_value > 0 AND (discount_type <> 'percentage' OR discount_value <= 95)
  ),
  product_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  category_id text DEFAULT '',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promotions_active_sort
  ON public.promotions (is_active, sort_order);

CREATE TABLE IF NOT EXISTS public.coupons (
  id text PRIMARY KEY,
  code text NOT NULL UNIQUE,
  description_ar text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  discount_type text NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(12,2) NOT NULL CHECK (
    discount_value > 0 AND (discount_type <> 'percentage' OR discount_value <= 95)
  ),
  min_order_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  max_discount_amount numeric(12,2) CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  start_at timestamptz NOT NULL DEFAULT now(),
  end_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coupons_upper_code
  ON public.coupons (upper(code));

-- ----------------------------------------------------------------------------
-- 2. Orders, RBAC & Audit Logs
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.orders (
  id text PRIMARY KEY,
  order_number text NOT NULL UNIQUE,
  customer_name text NOT NULL,
  customer_phone text NOT NULL CHECK (customer_phone ~ '^01[0125][0-9]{8}$'),
  delivery_area text NOT NULL,
  delivery_address text NOT NULL,
  landmark text NOT NULL DEFAULT '',
  preferred_delivery_time text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  items jsonb NOT NULL,
  original_subtotal numeric(12,2) CHECK (original_subtotal IS NULL OR original_subtotal > 0),
  coupon_code text NOT NULL DEFAULT '',
  coupon_discount numeric(12,2) NOT NULL DEFAULT 0 CHECK (coupon_discount >= 0),
  subtotal numeric(12,2) NOT NULL CHECK (subtotal > 0),
  delivery_fee numeric(12,2) NOT NULL CHECK (delivery_fee >= 0),
  total numeric(12,2) NOT NULL CHECK (total > 0),
  pricing_source text NOT NULL DEFAULT 'server' CHECK (pricing_source IN ('server', 'client')),
  idempotency_key text UNIQUE,
  payment_method text NOT NULL DEFAULT 'cash_on_delivery',
  status text NOT NULL DEFAULT 'new' CHECK (
    status IN ('new', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled')
  ),
  status_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Safe idempotent column additions if orders table already existed from v1
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS original_subtotal numeric(12,2),
  ADD COLUMN IF NOT EXISTS coupon_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS coupon_discount numeric(12,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_orders_created_desc
  ON public.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_number_phone
  ON public.orders (order_number, customer_phone);

CREATE TABLE IF NOT EXISTS public.store_meta (
  id text PRIMARY KEY,
  primary_owner_uid uuid,
  primary_owner_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_users (
  uid uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  display_name text DEFAULT '',
  role text NOT NULL CHECK (
    role IN ('OWNER', 'MANAGER', 'CATALOG_EDITOR', 'ORDER_MANAGER', 'SUPPORT_VIEWER')
  ),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'revoked')),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  invited_by text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.admin_invitations (
  id text PRIMARY KEY,
  email text NOT NULL,
  display_name text DEFAULT '',
  role text NOT NULL CHECK (role IN ('MANAGER', 'CATALOG_EDITOR', 'ORDER_MANAGER', 'SUPPORT_VIEWER')),
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_invitations_email_status
  ON public.admin_invitations (lower(email), status);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  actor_uid text NOT NULL,
  actor_email text NOT NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  summary text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_desc
  ON public.audit_logs (created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. Atomic Transactional Order RPC (Server Service-Role Only)
-- ----------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.submit_order_atomic(
  text, text, text, text, text, text, text, text, text, text, jsonb, numeric, numeric, numeric, jsonb
);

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
SET search_path = public
AS $$
DECLARE
  v_existing public.orders%ROWTYPE;
  v_item jsonb;
  v_prod public.products%ROWTYPE;
  v_coupon public.coupons%ROWTYPE;
  v_qty integer;
  v_next_stock integer;
BEGIN
  -- 1. Idempotency check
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

  -- 2. Lock optional promo coupon row and atomically verify/increment usage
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
    SET
      used_count = used_count + 1,
      updated_at = now()
    WHERE id = v_coupon.id;
  END IF;

  -- 3. Lock referenced products in deterministic order and atomically validate/decrement stock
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

  -- 4. Insert authoritative server-priced order
  INSERT INTO public.orders (
    id,
    order_number,
    customer_name,
    customer_phone,
    delivery_area,
    delivery_address,
    landmark,
    preferred_delivery_time,
    notes,
    items,
    original_subtotal,
    coupon_code,
    coupon_discount,
    subtotal,
    delivery_fee,
    total,
    pricing_source,
    idempotency_key,
    payment_method,
    status,
    status_history
  ) VALUES (
    p_order_id,
    p_order_number,
    p_customer_name,
    p_customer_phone,
    p_delivery_area,
    p_delivery_address,
    COALESCE(p_landmark, ''),
    COALESCE(p_preferred_delivery_time, ''),
    COALESCE(p_notes, ''),
    p_items,
    COALESCE(p_original_subtotal, p_subtotal),
    COALESCE(p_coupon_code, ''),
    GREATEST(0, COALESCE(p_coupon_discount, 0)),
    p_subtotal,
    p_delivery_fee,
    p_total,
    'server',
    p_idempotency_key,
    'cash_on_delivery',
    'new',
    p_status_history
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

REVOKE ALL ON FUNCTION public.submit_order_atomic FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_order_atomic TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Row-Level Security (Strict Fail-Closed)
-- Public storefront reads catalog only; all writes & sensitive reads go through
-- authenticated Vercel / Node API routes using SUPABASE_SERVICE_ROLE_KEY.
-- ----------------------------------------------------------------------------

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS public_read_store_settings ON public.store_settings;
CREATE POLICY public_read_store_settings
  ON public.store_settings
  FOR SELECT
  USING (id = 'main');

DROP POLICY IF EXISTS public_read_active_categories ON public.categories;
CREATE POLICY public_read_active_categories
  ON public.categories
  FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS public_read_available_products ON public.products;
CREATE POLICY public_read_available_products
  ON public.products
  FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS public_read_active_promotions ON public.promotions;
CREATE POLICY public_read_active_promotions
  ON public.promotions
  FOR SELECT
  USING (is_active = true);

-- Enable Realtime on public catalog tables
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.store_settings;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.categories;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.promotions;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Supabase Storage Bucket for Catalog & Branding Images
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'store-assets',
  'store-assets',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS public_read_store_assets ON storage.objects;
CREATE POLICY public_read_store_assets
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'store-assets');
