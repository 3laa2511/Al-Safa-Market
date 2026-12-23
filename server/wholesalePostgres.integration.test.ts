import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const LEGACY_SCHEMA_SQL = fs
  .readFileSync(path.join(ROOT_DIR, 'supabase/schema.sql'), 'utf8')
  .replace(/CREATE EXTENSION IF NOT EXISTS pgcrypto;\s*/g, '');
const MIGRATION_001 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/001_wholesale_foundation.sql'),
  'utf8'
);
const MIGRATION_002 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/002_wholesale_rpcs.sql'),
  'utf8'
);
const MIGRATION_003 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/003_wholesale_rls_and_grants.sql'),
  'utf8'
);
const MIGRATION_004 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/004_phase2_review_corrections.sql'),
  'utf8'
);
const MIGRATION_005 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/005_phase2_financial_security_remediation.sql'),
  'utf8'
);
const MIGRATION_006 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/006_phase2_remaining_privilege_hardening.sql'),
  'utf8'
);
const MIGRATION_007 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/007_phase2_1_app_integration_remediation.sql'),
  'utf8'
);
const ROLLBACK_999 = fs.readFileSync(
  path.join(ROOT_DIR, 'supabase/migrations/999_rollback_wholesale_additive.sql'),
  'utf8'
);

async function createBootstrappedPg(): Promise<PGlite> {
  const db = new PGlite();

  // Bootstrap minimal Supabase environment stubs (auth, storage, roles, publication)
  // so production SQL files execute verbatim in local PostgreSQL.
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE SCHEMA IF NOT EXISTS storage;

    CREATE OR REPLACE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE TABLE IF NOT EXISTS storage.buckets (
      id text PRIMARY KEY,
      name text NOT NULL,
      public boolean NOT NULL DEFAULT false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );

    CREATE TABLE IF NOT EXISTS storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text,
      name text
    );

    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN BYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        CREATE PUBLICATION supabase_realtime;
      END IF;
    END $$;

    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
  `);

  return db;
}

async function seedLegacyProductionSnapshot(db: PGlite) {
  await db.exec(`
    INSERT INTO public.store_settings (
      id, store_name_ar, store_name_en, delivery_fee, free_delivery_threshold, minimum_order, is_open
    ) VALUES (
      'main', 'الصفا ماركت', 'Al Safa Market', 25.50, 500.00, 100.00, true
    );

    INSERT INTO public.categories (id, name, name_ar, name_en, sort_order)
    VALUES
      ('cat-oil', 'زيوت', 'زيوت وسمن', 'Oils & Ghee', 1),
      ('cat-dry', 'بقوليات', 'أرز ومكرونة', 'Dry Goods', 2);

    INSERT INTO public.products (
      id, name, name_ar, name_en, category_id, price, unit, stock_quantity, track_stock, is_active, is_available
    ) VALUES
      ('prod-tea', 'شاي فاخر', 'شاي فاخر 250 جم', 'Premium Tea 250g', 'cat-dry', 120.00, 'عبوة', 0, true, true, true),
      ('prod-sugar', 'سكر أبيض', 'سكر أبيض 1 كجم', 'White Sugar 1kg', 'cat-dry', 10.00, 'كيس', 50, true, true, true),
      ('prod-oil', 'زيت ذرة', 'زيت ذرة 1 لتر', 'Corn Oil 1L', 'cat-oil', 85.00, 'زجاجة', 40, true, true, true),
      ('prod-untracked', 'خدمة تغليف', 'تغليف خاص', 'Custom Packaging', 'cat-dry', 5.00, 'خدمة', 25, false, true, true);

    INSERT INTO public.orders (
      id, order_number, customer_name, customer_phone, delivery_area, delivery_address,
      items, subtotal, delivery_fee, total, pricing_source, idempotency_key, status
    ) VALUES (
      'ord-legacy-1', 'SF-260101-1001', 'أحمد محمود', '01012345678', 'الحي الأول', 'شارع النصر 12',
      '[{"productId":"prod-oil","quantity":2,"unitPrice":85,"lineTotal":170}]'::jsonb,
      170.00, 25.50, 195.50, 'server', 'legacy-idem-1', 'delivered'
    );

    INSERT INTO public.store_meta (id, primary_owner_uid, primary_owner_email)
    VALUES ('owner_lock', '11111111-1111-4111-8111-111111111111', 'alaa.moagaza2016@gmail.com');

    INSERT INTO public.admin_users (uid, email, display_name, role, status)
    VALUES
      ('11111111-1111-4111-8111-111111111111', 'alaa.moagaza2016@gmail.com', 'Owner', 'OWNER', 'active'),
      ('22222222-2222-4222-8222-222222222222', 'cat@example.com', 'Legacy Cat', 'CATALOG_EDITOR', 'active'),
      ('33333333-3333-4333-8333-333333333333', 'ord@example.com', 'Legacy Ord', 'ORDER_MANAGER', 'active');

    INSERT INTO public.audit_logs (id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary)
    VALUES ('aud-legacy-1', '11111111-1111-4111-8111-111111111111', 'alaa.moagaza2016@gmail.com', 'OWNER', 'OWNER_LOCK_INIT', 'store_meta', 'owner_lock', 'Legacy lock');
  `);
}

describe('Wholesale PostgreSQL Migrations, RPCs, Concurrency, Idempotency & RLS (PGlite)', () => {
  let db: PGlite;

  const UID_OWNER = '11111111-1111-4111-8111-111111111111';
  const UID_MANAGER = '44444444-4444-4444-8444-444444444444';
  const UID_SALES = '55555555-5555-4555-8555-555555555555';
  const UID_WAREHOUSE = '66666666-6666-4666-8666-666666666666';
  const UID_ACCOUNTANT = '77777777-7777-4777-8777-777777777777';
  const UID_DRIVER_1 = '88888888-8888-4888-8888-888888888881';
  const UID_DRIVER_2 = '88888888-8888-4888-8888-888888888882';

  before(async () => {
    db = await createBootstrappedPg();
    await db.exec(LEGACY_SCHEMA_SQL);
    await seedLegacyProductionSnapshot(db);
    await db.exec(MIGRATION_001);
    await db.exec(MIGRATION_002);
    await db.exec(MIGRATION_003);
    await db.exec(MIGRATION_004);
    await db.exec(MIGRATION_005);
    await db.exec(MIGRATION_006);
    await db.exec(MIGRATION_007);

    // Seed wholesale ERP staff & drivers (drivers & extra units via audited Migration 006 RPCs)
    await db.exec(`
      INSERT INTO public.admin_users (uid, email, display_name, role, status) VALUES
        ('${UID_MANAGER}', 'manager@example.com', 'Manager', 'MANAGER', 'active'),
        ('${UID_SALES}', 'sales@example.com', 'Sales Rep', 'SALES_EMPLOYEE', 'active'),
        ('${UID_WAREHOUSE}', 'warehouse@example.com', 'Warehouse', 'WAREHOUSE_EMPLOYEE', 'active'),
        ('${UID_ACCOUNTANT}', 'accountant@example.com', 'Accountant', 'ACCOUNTANT', 'active'),
        ('${UID_DRIVER_1}', 'driver1@example.com', 'Driver One', 'DRIVER', 'active'),
        ('${UID_DRIVER_2}', 'driver2@example.com', 'Driver Two', 'DRIVER', 'active');

      SELECT public.upsert_driver_atomic(
        '${UID_OWNER}'::uuid, 'drv-1', '${UID_DRIVER_1}'::uuid,
        'سائق ١ - كريم', '01011112221', 'نقل 123', true, false,
        'Seed driver 1', 'idem-seed-drv-1'
      );
      SELECT public.upsert_driver_atomic(
        '${UID_OWNER}'::uuid, 'drv-2', '${UID_DRIVER_2}'::uuid,
        'سائق ٢ - طارق', '01011112222', 'نقل 456', true, false,
        'Seed driver 2', 'idem-seed-drv-2'
      );

      -- Add carton unit (1 carton = 12 pieces) for prod-tea via audited RPC
      SELECT public.upsert_product_unit_atomic(
        '${UID_OWNER}'::uuid, 'prod-tea', 'كرتونة (12 عبوة)', 'Carton (12 pcs)',
        12, 13000, '', false, true, 'pu-tea-carton', 'idem-seed-pu-tea-carton'
      );
    `);
  });

  after(async () => {
    await db.close();
  });

  it('Deliverable 10: preserves 100% of legacy rows and backfills integer piasters & product units safely', async () => {
    const settingsRes = await db.query<{
      store_name_ar: string;
      delivery_fee: string;
      delivery_fee_piasters: string;
      business_name_ar: string;
    }>(`SELECT store_name_ar, delivery_fee::text, delivery_fee_piasters::text, business_name_ar FROM public.store_settings WHERE id = 'main'`);
    assert.equal(settingsRes.rows[0].store_name_ar, 'الصفا ماركت');
    assert.equal(settingsRes.rows[0].delivery_fee, '25.50');
    assert.equal(settingsRes.rows[0].delivery_fee_piasters, '2550');
    assert.equal(settingsRes.rows[0].business_name_ar, '[BUSINESS_NAME]');

    const ordersRes = await db.query<{ count: string }>(`SELECT count(*)::text FROM public.orders WHERE id = 'ord-legacy-1'`);
    assert.equal(ordersRes.rows[0].count, '1');

    const lockRes = await db.query<{ primary_owner_email: string }>(
      `SELECT primary_owner_email FROM public.store_meta WHERE id = 'owner_lock'`
    );
    assert.equal(lockRes.rows[0].primary_owner_email, 'alaa.moagaza2016@gmail.com');

    const prodRes = await db.query<{
      id: string;
      wholesale_price_piasters: string;
      base_stock_quantity: string;
      base_unit: string;
    }>(`SELECT id, wholesale_price_piasters::text, base_stock_quantity::text, base_unit FROM public.products ORDER BY id`);
    const sugar = prodRes.rows.find((p) => p.id === 'prod-sugar');
    assert.ok(sugar);
    assert.equal(sugar.wholesale_price_piasters, '1000');
    assert.equal(sugar.base_stock_quantity, '50');
    assert.equal(sugar.base_unit, 'كيس');

    const unitsRes = await db.query<{ count: string }>(
      `SELECT count(*)::text FROM public.product_units WHERE is_default = true`
    );
    assert.equal(unitsRes.rows[0].count, '4');
  });

  it('Correction 1 & 4: creates idempotent opening_stock movements (positive/zero/untracked/rerun) and enforces single-writer cutover without touching historical orders', async () => {
    // 1. Verify opening_stock movements exist ONLY for tracked products with positive balance (prod-sugar, prod-oil)
    const openMoves = await db.query<{
      product_id: string;
      movement_type: string;
      previous_base_qty: string;
      quantity_delta: string;
      new_base_qty: string;
      reference_type: string;
      reference_id: string;
    }>(
      `SELECT product_id, movement_type, previous_base_qty::text, quantity_delta::text, new_base_qty::text, reference_type, reference_id
       FROM public.stock_movements WHERE movement_type = 'opening_stock' ORDER BY product_id`
    );
    assert.equal(openMoves.rows.length, 2);
    assert.deepEqual(
      openMoves.rows.map((r) => ({
        product_id: r.product_id,
        prev: r.previous_base_qty,
        delta: r.quantity_delta,
        next: r.new_base_qty,
        refType: r.reference_type,
        refId: r.reference_id,
      })),
      [
        { product_id: 'prod-oil', prev: '0', delta: '40', next: '40', refType: 'migration', refId: '001_wholesale_foundation' },
        { product_id: 'prod-sugar', prev: '0', delta: '50', next: '50', refType: 'migration', refId: '001_wholesale_foundation' },
      ]
    );

    // Zero stock (prod-tea) and non-tracked product (prod-untracked) MUST NOT have opening_stock movements
    const nonEligible = await db.query<{ count: string }>(
      `SELECT count(*)::text FROM public.stock_movements WHERE product_id IN ('prod-tea', 'prod-untracked')`
    );
    assert.equal(nonEligible.rows[0].count, '0');

    // 2. Rerun MIGRATION_004 + MIGRATION_005 + MIGRATION_006 + MIGRATION_007 idempotently -> still exact same 2 opening_stock rows & preserved stock balances
    await db.exec(MIGRATION_004);
    await db.exec(MIGRATION_005);
    await db.exec(MIGRATION_006);
    await db.exec(MIGRATION_007);
    const afterRerunCount = await db.query<{ count: string }>(
      `SELECT count(*)::text FROM public.stock_movements WHERE movement_type = 'opening_stock'`
    );
    assert.equal(afterRerunCount.rows[0].count, '2');

    // Direct duplicate migration opening_stock insert blocked by partial unique index
    await assert.rejects(
      db.query(
        `INSERT INTO public.stock_movements (id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty, reference_type, reference_id, actor_uid)
         VALUES ('stk-dup-attempt', 'prod-sugar', 'opening_stock', 50, 0, 50, 'migration', '001_wholesale_foundation', '11111111-1111-4111-8111-111111111111')`
      ),
      /duplicate key/
    );

    // 3. Before cutover: inventory_write_owner = 'legacy_storefront' -> wholesale stock mutations MUST BE BLOCKED
    await assert.rejects(
      db.query(
        `SELECT public.receive_stock_purchase_atomic($1::uuid, 'Supplier', 'INV', $2::jsonb, 'Blocked pre-cutover', 'idem-pre-cutover-blocked')`,
        [UID_WAREHOUSE, JSON.stringify([{ productId: 'prod-tea', quantity: 1, unitCostPiasters: 100 }])]
      ),
      /INVENTORY_OWNED_BY_LEGACY_OR_FROZEN:legacy_storefront/
    );

    // Verify submit_order_atomic acquires RowShareLock (FOR SHARE) on store_settings during its transaction
    await db.exec('BEGIN');
    try {
      await db.query(
        `SELECT public.submit_order_atomic('ord-legacy-live', 'SF-261206-9001', 'idem-legacy-live', 'عميل قديم', '01055556666', 'وسط البلد', 'شارع 9', '', '', '', $1::jsonb, 170.00, 25.50, 195.50, '[]'::jsonb)`,
        [JSON.stringify([{ productId: 'prod-oil', quantity: 2 }])]
      );
      const lockModes = await db.query<{ mode: string }>(
        `SELECT mode FROM pg_locks WHERE relation = 'public.store_settings'::regclass AND pid = pg_backend_pid()`
      );
      assert.equal(
        lockModes.rows.some((r) => r.mode === 'RowShareLock'),
        true,
        'submit_order_atomic must hold RowShareLock (FOR SHARE) on store_settings until commit'
      );
      await db.exec('COMMIT');
    } catch (e) {
      await db.exec('ROLLBACK');
      throw e;
    }

    const oilMid = await db.query<{ stock_quantity: number; base_stock_quantity: string }>(
      `SELECT stock_quantity, base_stock_quantity::text FROM public.products WHERE id = 'prod-oil'`
    );
    assert.equal(oilMid.rows[0].stock_quantity, 38);
    assert.equal(oilMid.rows[0].base_stock_quantity, '40');

    // Direct legacy admin UPDATE on stock_quantity works while inventory_write_owner = 'legacy_storefront'
    await db.query(`UPDATE public.products SET stock_quantity = 38 WHERE id = 'prod-oil'`);

    // 4. Execute one-way cutover (syncs prod-oil 40 -> 38 delta=-2 into stock_movements and flips owner -> 'wholesale_erp')
    const cutoverRes = await db.query<{ res: any }>(
      `SELECT public.cutover_legacy_to_wholesale_inventory_atomic($1::uuid) AS res`,
      [UID_OWNER]
    );
    assert.equal(cutoverRes.rows[0].res.alreadyCutOver, false);
    assert.equal(cutoverRes.rows[0].res.inventoryWriteOwner, 'wholesale_erp');
    assert.equal(cutoverRes.rows[0].res.reconciledProductCount, 1);

    // Rerun cutover is idempotent
    const cutoverDup = await db.query<{ res: any }>(
      `SELECT public.cutover_legacy_to_wholesale_inventory_atomic($1::uuid) AS res`,
      [UID_OWNER]
    );
    assert.equal(cutoverDup.rows[0].res.alreadyCutOver, true);

    // Restore prod-oil back to 40 so downstream tests start cleanly at 40
    await db.query(
      `SELECT public.adjust_stock_atomic($1::uuid, 'prod-oil', 2, 'Restore test baseline after cutover check', 'manual_adjustment', false, 'idem-cutover-oil-restore')`,
      [UID_WAREHOUSE]
    );

    // Legacy submit_order_atomic is now retired and cannot mutate inventory after cutover
    await assert.rejects(
      db.query(
        `SELECT public.submit_order_atomic('ord-legacy-after', 'SF-261206-9002', 'idem-legacy-after', 'عميل', '01055556666', 'وسط', 'شارع 9', '', '', '', $1::jsonb, 85.00, 25.50, 110.50, '[]'::jsonb)`,
        [JSON.stringify([{ productId: 'prod-oil', quantity: 1 }])]
      ),
      /LEGACY_ORDERING_RETIRED:wholesale_erp/
    );

    // Direct legacy UPDATE/INSERT of tracked stock_quantity & direct base_stock_quantity mutation are blocked at DB trigger level
    await assert.rejects(
      db.query(`UPDATE public.products SET stock_quantity = 999 WHERE id = 'prod-oil'`),
      /LEGACY_INVENTORY_WRITE_BLOCKED:wholesale_erp/
    );
    await assert.rejects(
      db.query(`UPDATE public.products SET base_stock_quantity = 999 WHERE id = 'prod-oil'`),
      /DIRECT_BASE_STOCK_MUTATION_FORBIDDEN/
    );
    await assert.rejects(
      db.query(
        `INSERT INTO public.products (id, name, category_id, price, stock_quantity, track_stock, is_active, is_available)
         VALUES ('prod-legacy-post-cutover', 'Blocked Direct Stock', 'cat-dry', 10.00, 15, true, true, true)`
      ),
      /LEGACY_INVENTORY_WRITE_BLOCKED:wholesale_erp/
    );

    // Historical legacy orders remain readable and unmodified
    const legacyTotals = await db.query<{ id: string; total: string }>(
      `SELECT id, total::text FROM public.orders WHERE id IN ('ord-legacy-1', 'ord-legacy-live') ORDER BY id`
    );
    assert.equal(legacyTotals.rows.length, 2);
    assert.equal(legacyTotals.rows[0].total, '195.50');
    assert.equal(legacyTotals.rows[1].total, '195.50');
  });

  it('Deliverables 8 & 9: executes full wholesale stock receive -> carton+custom price invoice -> driver collection -> pending handover -> accountant reconciliation -> return & cancellation', async () => {
    // 1. Warehouse receives 10 cartons of Tea (10 * 12 = 120 base pieces)
    const purRes = await db.query<{ res: any }>(
      `SELECT public.receive_stock_purchase_atomic($1::uuid, $2, $3, $4::jsonb, $5, $6) AS res`,
      [
        UID_WAREHOUSE,
        'شركة النيل للشاي',
        'SUP-INV-77',
        JSON.stringify([{ productId: 'prod-tea', unitId: 'pu-tea-carton', quantity: 10, unitCostPiasters: 9600 }]),
        'Initial carton batch',
        'idem-pur-1',
      ]
    );
    assert.equal(purRes.rows[0].res.deduplicated, false);
    assert.equal(purRes.rows[0].res.totalCostPiasters, 96000);

    // Duplicate purchase retry must deduplicate without double adding stock
    const purDup = await db.query<{ res: any }>(
      `SELECT public.receive_stock_purchase_atomic($1::uuid, $2, $3, $4::jsonb, $5, $6) AS res`,
      [
        UID_WAREHOUSE,
        'شركة النيل للشاي',
        'SUP-INV-77',
        JSON.stringify([{ productId: 'prod-tea', unitId: 'pu-tea-carton', quantity: 10, unitCostPiasters: 9600 }]),
        'Initial carton batch',
        'idem-pur-1',
      ]
    );
    assert.equal(purDup.rows[0].res.deduplicated, true);

    const teaAfterPur = await db.query<{ base_stock_quantity: string }>(
      `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-tea'`
    );
    assert.equal(teaAfterPur.rows[0].base_stock_quantity, '120');

    // 2. Accountant creates wholesale customer with opening balance 50.00 EGP (5000 piasters)
    const custRes = await db.query<{ res: any }>(
      `SELECT public.create_customer_atomic($1::uuid, $2, $3, $4, '', 'شارع السوق', 'الحي الثاني', '', 50000, 14, 5000, '', $5) AS res`,
      [UID_ACCOUNTANT, 'سوبر ماركت البركة', 'الحاج مصطفى', '01099887766', 'idem-cust-baraka']
    );
    const custId = custRes.rows[0].res.customerId as string;

    // Add customer-specific custom carton price on prod-tea (110.00 EGP = 11000 piasters instead of 13000) via audited RPC
    await db.query(
      `SELECT public.upsert_customer_price_atomic($1::uuid, $2, 'prod-tea', 'pu-tea-carton', 11000, true, 'VIP carton pricing', 'idem-seed-cp-1')`,
      [UID_MANAGER, custId]
    );

    // 3. Sales confirms invoice: 2 cartons tea (2 * 11000 = 22000) + 5 bags sugar (5 * 1000 = 5000) = 27000
    // Upfront cash = 5000 piasters -> remaining = 22000 piasters
    const invItems = [
      { productId: 'prod-tea', unitId: 'pu-tea-carton', quantity: 2 },
      { productId: 'prod-sugar', quantity: 5 },
    ];
    const invRes = await db.query<{ res: any }>(
      `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 5000, 'cash', '', '', false, '', 'First wholesale order', NULL, $4) AS res`,
      [UID_SALES, custId, JSON.stringify(invItems), 'idem-inv-1']
    );
    const inv = invRes.rows[0].res;
    assert.equal(inv.deduplicated, false);
    assert.equal(inv.totalPiasters, 27000);
    assert.equal(inv.paidPiasters, 5000);
    assert.equal(inv.remainingPiasters, 22000);

    // Verify idempotency retry does NOT double-deduct stock or ledger
    const invDup = await db.query<{ res: any }>(
      `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 5000, 'cash', '', '', false, '', 'First wholesale order', NULL, $4) AS res`,
      [UID_SALES, custId, JSON.stringify(invItems), 'idem-inv-1']
    );
    assert.equal(invDup.rows[0].res.deduplicated, true);
    assert.equal(invDup.rows[0].res.invoiceId, inv.invoiceId);

    const stockCheck = await db.query<{ id: string; base_stock_quantity: string }>(
      `SELECT id, base_stock_quantity::text FROM public.products WHERE id IN ('prod-tea', 'prod-sugar') ORDER BY id`
    );
    assert.equal(stockCheck.rows.find((r) => r.id === 'prod-tea')?.base_stock_quantity, '96'); // 120 - 24
    assert.equal(stockCheck.rows.find((r) => r.id === 'prod-sugar')?.base_stock_quantity, '45'); // 50 - 5

    // Verify company cash has ONLY the 5000 upfront cash
    const cashAfterInv = await db.query<{ net: string }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE -amount_piasters END), 0)::text AS net FROM public.cash_register_entries`
    );
    assert.equal(cashAfterInv.rows[0].net, '5000');

    // 4. Assign delivery to Driver 1
    const delAssignRes = await db.query<{ res: any }>(
      `SELECT public.assign_driver_delivery_atomic($1::uuid, $2, 'drv-1', 'idem-del-assign-1') AS res`,
      [UID_WAREHOUSE, inv.invoiceId]
    );
    const deliveryId = delAssignRes.rows[0].res.deliveryId as string;
    assert.equal(delAssignRes.rows[0].res.amountToCollectPiasters, 22000);

    // 5. Driver 1 marks delivered and collects 22000 piasters
    const delDoneRes = await db.query<{ res: any }>(
      `SELECT public.update_delivery_status_atomic($1::uuid, $2, 'delivered', 22000, 'Signed by owner', '', 'idem-del-done-1') AS res`,
      [UID_DRIVER_1, deliveryId]
    );
    assert.equal(delDoneRes.rows[0].res.driverHeldCashPiasters, 22000);

    // CRITICAL CHECK: Company cash MUST STILL BE 5000 and invoice remaining MUST STILL BE 22000
    const cashBeforeRecon = await db.query<{ net: string }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE -amount_piasters END), 0)::text AS net FROM public.cash_register_entries`
    );
    assert.equal(cashBeforeRecon.rows[0].net, '5000');

    const invBeforeRecon = await db.query<{ remaining_piasters: string }>(
      `SELECT remaining_piasters::text FROM public.invoices WHERE id = $1`,
      [inv.invoiceId]
    );
    assert.equal(invBeforeRecon.rows[0].remaining_piasters, '22000');

    // 6. Driver submits handover (held cash -> 0, pending_reconciliation)
    const hovRes = await db.query<{ res: any }>(
      `SELECT public.submit_driver_cash_handover_atomic($1::uuid, 'drv-1', 22000, $2, 'End of route', 'idem-hov-1') AS res`,
      [UID_DRIVER_1, deliveryId]
    );
    const handoverId = hovRes.rows[0].res.handoverId as string;
    assert.equal(hovRes.rows[0].res.remainingDriverHeldCashPiasters, 0);
    assert.equal(hovRes.rows[0].res.status, 'pending_reconciliation');

    // Driver attempting self-reconciliation must fail
    await assert.rejects(
      db.query(
        `SELECT public.reconcile_driver_cash_handover_atomic($1::uuid, $2, 22000, '[]'::jsonb, 'Self', 'idem-recon-bad')`,
        [UID_DRIVER_1, handoverId]
      ),
      /FORBIDDEN_ROLE:DRIVER/
    );

    // 7. Accountant reconciles handover -> company cash becomes 27000, invoice becomes 'paid', customer balance returns to 5000
    const reconRes = await db.query<{ res: any }>(
      `SELECT public.reconcile_driver_cash_handover_atomic($1::uuid, $2, 22000, '[]'::jsonb, 'Counted & matched', 'idem-recon-1') AS res`,
      [UID_ACCOUNTANT, handoverId]
    );
    assert.equal(reconRes.rows[0].res.reconciledPiasters, 22000);
    assert.equal(reconRes.rows[0].res.variancePiasters, 0);

    // Duplicate reconciliation check
    const reconDup = await db.query<{ res: any }>(
      `SELECT public.reconcile_driver_cash_handover_atomic($1::uuid, $2, 22000, '[]'::jsonb, 'Counted & matched', 'idem-recon-1') AS res`,
      [UID_ACCOUNTANT, handoverId]
    );
    assert.equal(reconDup.rows[0].res.deduplicated, true);

    const cashAfterRecon = await db.query<{ net: string }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE -amount_piasters END), 0)::text AS net FROM public.cash_register_entries`
    );
    assert.equal(cashAfterRecon.rows[0].net, '27000');

    const invAfterRecon = await db.query<{ status: string; paid_piasters: string; remaining_piasters: string }>(
      `SELECT status, paid_piasters::text, remaining_piasters::text FROM public.invoices WHERE id = $1`,
      [inv.invoiceId]
    );
    assert.equal(invAfterRecon.rows[0].status, 'paid');
    assert.equal(invAfterRecon.rows[0].paid_piasters, '27000');
    assert.equal(invAfterRecon.rows[0].remaining_piasters, '0');

    // 8. Partial Return (1 carton tea good -> restores +12 pieces, credit_to_account) + Damaged Return (2 sugar -> cash_refund, NO stock restore)
    const invItemsRows = await db.query<{ id: string; product_id: string }>(
      `SELECT id, product_id FROM public.invoice_items WHERE invoice_id = $1`,
      [inv.invoiceId]
    );
    const teaItemId = invItemsRows.rows.find((r) => r.product_id === 'prod-tea')!.id;
    const sugarItemId = invItemsRows.rows.find((r) => r.product_id === 'prod-sugar')!.id;

    const ret1 = await db.query<{ res: any }>(
      `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'credit_to_account', 'Excess stock', 'idem-ret-1') AS res`,
      [
        UID_MANAGER,
        inv.invoiceId,
        JSON.stringify([{ invoiceItemId: teaItemId, unitId: 'pu-tea-carton', quantity: 1, isDamaged: false }]),
      ]
    );
    assert.equal(ret1.rows[0].res.totalReturnPiasters, 11000);
    assert.equal(ret1.rows[0].res.returnType, 'partial_return');

    // Damaged return on 2 bags of sugar with cash refund (2 * 1000 = 2000)
    const ret2 = await db.query<{ res: any }>(
      `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Torn bags on arrival', 'idem-ret-2') AS res`,
      [
        UID_ACCOUNTANT,
        inv.invoiceId,
        JSON.stringify([{ invoiceItemId: sugarItemId, quantity: 2, isDamaged: true }]),
      ]
    );
    assert.equal(ret2.rows[0].res.totalReturnPiasters, 2000);
    assert.equal(ret2.rows[0].res.returnType, 'damaged_goods');

    // Tea restored 96 -> 108; Sugar stayed 45 (damaged did NOT restore sellable stock!)
    const stockAfterReturns = await db.query<{ id: string; base_stock_quantity: string }>(
      `SELECT id, base_stock_quantity::text FROM public.products WHERE id IN ('prod-tea', 'prod-sugar')`
    );
    assert.equal(stockAfterReturns.rows.find((r) => r.id === 'prod-tea')?.base_stock_quantity, '108');
    assert.equal(stockAfterReturns.rows.find((r) => r.id === 'prod-sugar')?.base_stock_quantity, '45');

    // Company cash dropped 27000 -> 25000 after 2000 cash refund
    const cashAfterRefund = await db.query<{ net: string }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE -amount_piasters END), 0)::text AS net FROM public.cash_register_entries`
    );
    assert.equal(cashAfterRefund.rows[0].net, '25000');

    // Customer balance check: opening(5000) + inv(27000) - upfront(5000) - handover(22000) - ret1(11000) - ret2_credit(2000) + ret2_cash_debit(2000) = -6000 (60 EGP store credit!)
    const balView = await db.query<{
      authoritative_balance_piasters: string;
      cached_balance_piasters: string;
      drift_piasters: string;
    }>(
      `SELECT authoritative_balance_piasters::text, cached_balance_piasters::text, drift_piasters::text FROM public.customer_balances_view WHERE customer_id = $1`,
      [custId]
    );
    assert.equal(balView.rows[0].authoritative_balance_piasters, '-6000');
    assert.equal(balView.rows[0].cached_balance_piasters, '-6000');
    assert.equal(balView.rows[0].drift_piasters, '0');

    // 9. Invoice cancellation before delivery restores stock & reverses ledger cleanly
    const invCancelTarget = await db.query<{ res: any }>(
      `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', 'Will cancel', NULL, 'idem-inv-cancel-target') AS res`,
      [UID_SALES, custId, JSON.stringify([{ productId: 'prod-sugar', quantity: 5 }])]
    );
    const sugarBeforeCancel = await db.query<{ base_stock_quantity: string }>(
      `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-sugar'`
    );
    assert.equal(sugarBeforeCancel.rows[0].base_stock_quantity, '40');

    const cancelRes = await db.query<{ res: any }>(
      `SELECT public.cancel_confirmed_invoice_atomic($1::uuid, $2, 'Customer changed order before dispatch', 'idem-cancel-1') AS res`,
      [UID_MANAGER, invCancelTarget.rows[0].res.invoiceId]
    );
    assert.equal(cancelRes.rows[0].res.status, 'cancelled');
    assert.equal(cancelRes.rows[0].res.newCustomerBalancePiasters, -6000);

    const sugarAfterCancel = await db.query<{ base_stock_quantity: string }>(
      `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-sugar'`
    );
    assert.equal(sugarAfterCancel.rows[0].base_stock_quantity, '45');
  });

  it('Security & Triggers: blocks ledger/balance tampering, unprivileged overrides, anon RPCs, and enforces strict DRIVER RLS isolation', async () => {
    // 1. Direct UPDATE/DELETE on immutable ledger & stock_movements must fail
    await assert.rejects(
      db.query(`UPDATE public.customer_ledger_transactions SET debit_piasters = 0`),
      /IMMUTABLE_LEDGER_RECORD/
    );
    await assert.rejects(
      db.query(`DELETE FROM public.stock_movements`),
      /IMMUTABLE_LEDGER_RECORD/
    );
    await assert.rejects(
      db.query(`UPDATE public.customers SET cached_balance_piasters = 0`),
      /DIRECT_BALANCE_MUTATION_FORBIDDEN/
    );

    // 2. Sales Employee cannot apply >5% discount (e.g., 1000 bps) or exceed credit limit
    const custRes = await db.query<{ id: string }>(
      `SELECT id FROM public.customers WHERE phone = '01099887766' LIMIT 1`
    );
    const custId = custRes.rows[0].id;

    await assert.rejects(
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 1000, 0, 0, 'cash', 'Trying discount', '', false, '', '', NULL, 'idem-bad-disc')`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-sugar', quantity: 1 }])]
      ),
      /DISCOUNT_APPROVAL_REQUIRED/
    );

    // 3. Manager WITH discount + neg-stock reason still rejected if credit limit exceeded without credit override reason
    await assert.rejects(
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 1000, 0, 0, 'cash', 'Approved VIP 10% disc', '', true, 'Next truck arriving today', '', NULL, 'idem-mgr-no-credit-reason')`,
        [UID_MANAGER, custId, JSON.stringify([{ productId: 'prod-oil', quantity: 42 }])]
      ),
      /CREDIT_LIMIT_EXCEEDED/
    );

    // Manager WITH discount, credit, and negative-stock override reasons succeeds
    const overrideInv = await db.query<{ res: any }>(
      `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 1000, 0, 0, 'cash', 'Approved VIP 10% disc', 'Manager bulk oil credit override', true, 'Next truck arriving today', '', NULL, 'idem-mgr-override') AS res`,
      [UID_MANAGER, custId, JSON.stringify([{ productId: 'prod-oil', quantity: 42 }])] // 40 in stock -> -2 base stock!
    );
    assert.equal(overrideInv.rows[0].res.discountTotalPiasters, 35700); // 10% of 42 * 8500 (357000)

    const oilStock = await db.query<{ base_stock_quantity: string; stock_quantity: number }>(
      `SELECT base_stock_quantity::text, stock_quantity FROM public.products WHERE id = 'prod-oil'`
    );
    assert.equal(oilStock.rows[0].base_stock_quantity, '-2');
    assert.equal(oilStock.rows[0].stock_quantity, 0);

    // Restore oil stock back (+10 -> 8) so negative deficit reconciles cleanly
    await db.query(
      `SELECT public.adjust_stock_atomic($1::uuid, 'prod-oil', 10, 'Restock truck arrived', 'opening_stock', false, 'idem-oil-restock')`,
      [UID_WAREHOUSE]
    );
    const oilRestored = await db.query<{ base_stock_quantity: string }>(
      `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-oil'`
    );
    assert.equal(oilRestored.rows[0].base_stock_quantity, '8');

    // 4. Anon role cannot execute SECURITY DEFINER RPCs or read customers
    await db.exec('BEGIN');
    try {
      await db.exec('SET LOCAL ROLE anon');
      await assert.rejects(
        db.query(`SELECT public.create_customer_atomic($1::uuid, 'X', 'Y', '01000000000')`, [UID_OWNER]),
        /permission denied/
      );
    } finally {
      await db.exec('ROLLBACK');
    }

    await db.exec('BEGIN');
    try {
      await db.exec('SET LOCAL ROLE anon');
      await assert.rejects(
        db.query(`SELECT * FROM public.customers`),
        /permission denied/
      );
    } finally {
      await db.exec('ROLLBACK');
    }

    // 5. DRIVER 2 under authenticated RLS sees ZERO of DRIVER 1's deliveries and cannot read expenses
    await db.exec('BEGIN');
    try {
      await db.exec('SET LOCAL ROLE authenticated');
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [UID_DRIVER_2]);
      const drv2Deliveries = await db.query<{ id: string }>(`SELECT id FROM public.deliveries`);
      assert.equal(drv2Deliveries.rows.length, 0);
      const drv2OwnProfile = await db.query<{ id: string }>(`SELECT id FROM public.drivers`);
      assert.deepEqual(drv2OwnProfile.rows.map((r) => r.id), ['drv-2']);
      const drv2Expenses = await db.query<{ id: string }>(`SELECT id FROM public.expenses`);
      assert.equal(drv2Expenses.rows.length, 0); // RLS hides expenses from DRIVER
    } finally {
      await db.exec('ROLLBACK');
    }

    // 6. Adversarial Task 1 Security Tests: custom GUC bypass, direct write gate, role escalation & search_path pinning
    await db.exec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
          CREATE ROLE app_user NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
        END IF;
      END $$;
      GRANT USAGE ON SCHEMA public TO app_user;
    `);

    const expectRoleRejection = async (
      roleName: string,
      withBypassGucs: boolean,
      fn: () => Promise<unknown>,
      pattern: RegExp
    ) => {
      await db.exec('BEGIN');
      try {
        await db.exec(`SET LOCAL SESSION AUTHORIZATION ${roleName}`);
        if (withBypassGucs) {
          await db.query(`SELECT set_config('app.erp_stock_write', 'on', true)`);
          await db.query(`SELECT set_config('app.erp_ledger_write', 'on', true)`);
        }
        await assert.rejects(fn, pattern);
      } finally {
        await db.exec('ROLLBACK');
        await db.exec('SET SESSION AUTHORIZATION postgres');
      }
    };

    const invRowRes = await db.query<{ id: string }>(
      `SELECT id FROM public.invoices WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [custId]
    );
    const invId = invRowRes.rows[0].id;

    // 6a. Ordinary roles (app_user, authenticated, anon) cannot write products/orders/coupons/store_settings/customers/invoices or bypass via custom GUCs
    for (const roleName of ['app_user', 'authenticated', 'anon'] as const) {
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`UPDATE public.products SET base_stock_quantity = 999 WHERE id = 'prod-oil'`),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`UPDATE public.store_settings SET inventory_write_owner = 'legacy_storefront' WHERE id = 'main'`),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`UPDATE public.customers SET cached_balance_piasters = 0 WHERE id = $1`, [custId]),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`UPDATE public.invoices SET paid_piasters = 999, status = 'paid' WHERE id = $1`, [invId]),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`DELETE FROM public.invoices WHERE id = $1`, [invId]),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`SELECT public.erp_apply_product_stock_update('prod-oil', 999, true, NULL)`),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`SELECT public.erp_apply_customer_ledger_update($1, 0, 0, 0, 0)`, [custId]),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`SELECT public.erp_apply_invoice_financial_update($1, 'paid', 999, 0, 0, NULL, NULL, NULL)`, [invId]),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.exec(`SET LOCAL ROLE erp_inventory_writer`),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.exec(`SET LOCAL ROLE erp_ledger_writer`),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`SELECT public.adjust_stock_atomic($1::uuid, 'prod-oil', 1, 'forged', 'manual_adjustment', false, 'idem-bad-role')`, [UID_OWNER]),
        /permission denied/
      );
      await expectRoleRejection(
        roleName,
        true,
        () => db.query(`SELECT public.record_financial_adjustment_atomic($1::uuid, $2, 'credit', 100, 'forged', 'idem-bad-adj-role')`, [UID_OWNER, custId]),
        /permission denied/
      );
    }

    // 6b. Even service_role with SET LOCAL app.erp_stock_write/app.erp_ledger_write = 'on' CANNOT bypass triggers, call internal write gates, or escalate roles
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`UPDATE public.products SET base_stock_quantity = 999 WHERE id = 'prod-oil'`),
      /DIRECT_BASE_STOCK_MUTATION_FORBIDDEN/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`UPDATE public.products SET stock_quantity = 999 WHERE id = 'prod-oil'`),
      /LEGACY_INVENTORY_WRITE_BLOCKED:wholesale_erp/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(
        `INSERT INTO public.customers (id, customer_code, shop_name, phone, opening_balance_piasters, cached_balance_piasters, created_by_uid)
         VALUES ('cust-forged', 'CUST-99999', 'Forged Shop', '01000000001', 0, 50000, 'forged')`
      ),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(
        `INSERT INTO public.invoices (id, invoice_number, customer_id, status, delivery_status, subtotal_piasters, total_piasters, paid_piasters, returned_piasters, remaining_piasters, created_by_uid, idempotency_key)
         VALUES ('inv-forged', 'INV-999999', $1, 'confirmed', 'pending', 1000, 1000, 0, 0, 1000, 'forged', 'idem-inv-forged')`,
        [custId]
      ),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`UPDATE public.customers SET cached_balance_piasters = 0 WHERE id = $1`, [custId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`UPDATE public.customers SET total_purchases_piasters = 0 WHERE id = $1`, [custId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`UPDATE public.invoices SET paid_piasters = 999 WHERE id = $1`, [invId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`UPDATE public.invoices SET status = 'paid' WHERE id = $1`, [invId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`DELETE FROM public.customers WHERE id = $1`, [custId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`DELETE FROM public.invoices WHERE id = $1`, [invId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`SELECT public.erp_apply_product_stock_update('prod-oil', 999, true, NULL)`),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`SELECT public.erp_apply_customer_ledger_update($1, 0, 0, 0, 0)`, [custId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.query(`SELECT public.erp_apply_invoice_financial_update($1, 'paid', 999, 0, 0, NULL, NULL, NULL)`, [invId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.exec(`SET LOCAL ROLE erp_inventory_writer`),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      true,
      () => db.exec(`SET LOCAL ROLE erp_ledger_writer`),
      /permission denied/
    );

    // 6b-2. Even postgres/table-owner setting app.erp_ledger_write = 'on' hits trigger guards on direct financial mutations
    await expectRoleRejection(
      'postgres',
      true,
      () => db.query(`UPDATE public.customers SET cached_balance_piasters = 0 WHERE id = $1`, [custId]),
      /DIRECT_BALANCE_MUTATION_FORBIDDEN/
    );
    await expectRoleRejection(
      'postgres',
      true,
      () => db.query(`UPDATE public.invoices SET paid_piasters = 999 WHERE id = $1`, [invId]),
      /INVOICE_DIRECT_FINANCIAL_UPDATE_FORBIDDEN/
    );
    await expectRoleRejection(
      'postgres',
      true,
      () => db.query(`UPDATE public.invoices SET total_piasters = 999 WHERE id = $1`, [invId]),
      /INVOICE_FINANCIAL_SNAPSHOT_IMMUTABLE/
    );
    await expectRoleRejection(
      'postgres',
      true,
      () => db.query(`DELETE FROM public.invoices WHERE id = $1`, [invId]),
      /INVOICE_DELETE_FORBIDDEN/
    );

    // 6c. Authorized service_role non-financial column updates & authorized customer/invoice/stock/ledger RPCs work cleanly
    await db.exec('BEGIN');
    try {
      await db.exec('SET LOCAL SESSION AUTHORIZATION service_role');
      await db.query(`UPDATE public.customers SET notes = 'Verified wholesale customer note' WHERE id = $1`, [custId]);
      await db.query(`UPDATE public.invoices SET notes = 'Verified gate pass note' WHERE id = $1`, [invId]);
      await db.exec('ROLLBACK');
    } catch (err) {
      await db.exec('ROLLBACK');
      throw err;
    } finally {
      await db.exec('SET SESSION AUTHORIZATION postgres');
    }

    await db.query(`UPDATE public.products SET is_active = false WHERE id = 'prod-oil'`);
    await db.exec('BEGIN');
    try {
      await db.exec('SET LOCAL SESSION AUTHORIZATION service_role');
      const authAdj = await db.query<{ res: { newBaseQty: number } }>(
        `SELECT public.adjust_stock_atomic($1::uuid, 'prod-oil', 2, 'Authorized inactive adjustment', 'manual_adjustment', false, 'idem-auth-inactive-adj') AS res`,
        [UID_WAREHOUSE]
      );
      assert.equal(authAdj.rows[0].res.newBaseQty, 10);

      // Authorized customer & invoice creation RPCs work under service_role despite INSERT revoke
      const rpcCustRes = await db.query<{ res: { customerId: string; openingBalancePiasters: number } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'متجر RPC المعتمد', 'ياسر', '01055443322', '', 'شارع التحرير', 'المعادي', '', 50000, 14, 2500, 'Created via RPC as service_role', 'idem-sr-rpc-cust') AS res`,
        [UID_ACCOUNTANT]
      );
      const srCustId = rpcCustRes.rows[0].res.customerId;
      assert.equal(rpcCustRes.rows[0].res.openingBalancePiasters, 2500);

      const rpcInvRes = await db.query<{ res: { invoiceId: string; totalPiasters: number; paidPiasters: number; remainingPiasters: number } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 1000, 'cash', '', '', false, '', 'Invoice via RPC as service_role', NULL, 'idem-sr-rpc-inv') AS res`,
        [UID_SALES, srCustId, JSON.stringify([{ productId: 'prod-sugar', quantity: 3 }])]
      );
      assert.equal(rpcInvRes.rows[0].res.totalPiasters, 3000);
      assert.equal(rpcInvRes.rows[0].res.paidPiasters, 1000);
      assert.equal(rpcInvRes.rows[0].res.remainingPiasters, 2000);

      const srBalView = await db.query<{ authoritative_balance_piasters: string; cached_balance_piasters: string; drift_piasters: string }>(
        `SELECT authoritative_balance_piasters::text, cached_balance_piasters::text, drift_piasters::text
         FROM public.customer_balances_view WHERE customer_id = $1`,
        [srCustId]
      );
      assert.equal(srBalView.rows[0].authoritative_balance_piasters, '4500');
      assert.equal(srBalView.rows[0].cached_balance_piasters, '4500');
      assert.equal(srBalView.rows[0].drift_piasters, '0');

      const authFinAdj = await db.query<{ res: { newCustomerBalancePiasters: number } }>(
        `SELECT public.record_financial_adjustment_atomic($1::uuid, $2, 'debit', 500, 'Authorized service_role adjustment', 'idem-auth-fin-adj') AS res`,
        [UID_ACCOUNTANT, custId]
      );
      assert.equal(typeof authFinAdj.rows[0].res.newCustomerBalancePiasters, 'number');

      const reconAuth = await db.query<{ res: { driftPiasters: number } }>(
        `SELECT public.reconcile_customer_balance($1::uuid, $2) AS res`,
        [UID_ACCOUNTANT, custId]
      );
      assert.equal(reconAuth.rows[0].res.driftPiasters, 0);
      await db.exec('COMMIT');
    } catch (err) {
      await db.exec('ROLLBACK');
      throw err;
    } finally {
      await db.exec('SET SESSION AUTHORIZATION postgres');
    }
    await db.query(`UPDATE public.products SET is_active = true WHERE id = 'prod-oil'`);

    // 6d. Verify trigger functions are SECURITY INVOKER, internal writer functions are owned by narrow writer roles,
    //     all SECURITY DEFINER functions pin search_path, and non-owner roles have zero writer memberships
    const fnAudit = await db.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      owner_name: string;
    }>(
      `SELECT p.proname, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) AS owner_name
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN (
           'guard_legacy_product_stock_writes',
           'erp_apply_product_stock_update',
           'erp_forbid_mutation',
           'erp_guard_customer_cached_aggregates',
           'erp_guard_invoice_mutation',
           'erp_apply_customer_ledger_update',
           'erp_apply_invoice_financial_update',
           'assert_inventory_owned_by_wholesale',
           'cutover_legacy_to_wholesale_inventory_atomic',
           'submit_order_atomic',
           'reconcile_customer_balance',
           'create_customer_atomic',
           'confirm_invoice_atomic',
           'record_payment_atomic',
           'reconcile_driver_cash_handover_atomic',
           'adjust_stock_atomic',
           'receive_stock_purchase_atomic',
           'cancel_confirmed_invoice_atomic',
           'process_return_atomic',
            'record_financial_adjustment_atomic',
            'record_expense_atomic',
            'close_cash_register_atomic',
            'erp_is_product_unit_referenced',
            'erp_guard_sales_order_mutation',
            'erp_guard_sales_order_item_mutation',
            'erp_guard_driver_mutation',
            'erp_guard_customer_prices_mutation',
            'erp_guard_product_units_mutation',
            'erp_apply_sales_order_conversion',
            'erp_apply_sales_order_upsert',
            'erp_apply_sales_order_cancel',
            'erp_apply_customer_credit_terms_update',
            'erp_apply_driver_upsert',
            'erp_apply_customer_price_upsert',
            'erp_apply_customer_price_deactivate',
            'erp_apply_product_unit_upsert',
            'erp_apply_product_unit_deactivate',
            'create_sales_order_atomic',
            'update_sales_order_atomic',
            'cancel_sales_order_atomic',
            'update_customer_credit_terms_atomic',
            'upsert_driver_atomic',
            'upsert_customer_price_atomic',
            'deactivate_customer_price_atomic',
            'upsert_product_unit_atomic',
            'deactivate_product_unit_atomic'
          )`
    );

    for (const trigFnName of [
      'guard_legacy_product_stock_writes',
      'erp_forbid_mutation',
      'erp_guard_customer_cached_aggregates',
      'erp_guard_invoice_mutation',
      'erp_guard_sales_order_mutation',
      'erp_guard_sales_order_item_mutation',
      'erp_guard_driver_mutation',
      'erp_guard_customer_prices_mutation',
      'erp_guard_product_units_mutation',
    ]) {
      const trigFn = fnAudit.rows.find((r) => r.proname === trigFnName);
      assert.ok(trigFn, `${trigFnName} must exist`);
      assert.equal(trigFn.prosecdef, false, `${trigFnName} MUST be SECURITY INVOKER`);
      assert.ok(trigFn.proconfig?.includes('search_path=public, pg_temp'), `${trigFnName} must pin search_path`);
    }

    const stockWriterFn = fnAudit.rows.find((r) => r.proname === 'erp_apply_product_stock_update');
    assert.ok(stockWriterFn);
    assert.equal(stockWriterFn.prosecdef, true);
    assert.equal(stockWriterFn.owner_name, 'erp_inventory_writer');
    assert.ok(stockWriterFn.proconfig?.includes('search_path=public, pg_temp'));

    for (const ledgerWriterFnName of [
      'erp_apply_customer_ledger_update',
      'erp_apply_invoice_financial_update',
      'erp_apply_sales_order_conversion',
      'erp_apply_sales_order_upsert',
      'erp_apply_sales_order_cancel',
      'erp_apply_customer_credit_terms_update',
      'erp_apply_driver_upsert',
      'erp_apply_customer_price_upsert',
      'erp_apply_customer_price_deactivate',
      'erp_apply_product_unit_upsert',
      'erp_apply_product_unit_deactivate',
    ]) {
      const lwFn = fnAudit.rows.find((r) => r.proname === ledgerWriterFnName);
      assert.ok(lwFn, `${ledgerWriterFnName} must exist`);
      assert.equal(lwFn.prosecdef, true);
      assert.equal(lwFn.owner_name, 'erp_ledger_writer');
      assert.ok(lwFn.proconfig?.includes('search_path=public, pg_temp'));
    }

    for (const fn of fnAudit.rows.filter((r) => r.prosecdef)) {
      assert.ok(
        fn.proconfig?.includes('search_path=public, pg_temp'),
        `${fn.proname} must pin search_path=public, pg_temp`
      );
    }

    const roleMemAudit = await db.query<{
      sr_inv: boolean;
      sr_led: boolean;
      auth_inv: boolean;
      auth_led: boolean;
      anon_inv: boolean;
      anon_led: boolean;
    }>(
      `SELECT
         pg_has_role('service_role', 'erp_inventory_writer', 'MEMBER') AS sr_inv,
         pg_has_role('service_role', 'erp_ledger_writer', 'MEMBER') AS sr_led,
         pg_has_role('authenticated', 'erp_inventory_writer', 'MEMBER') AS auth_inv,
         pg_has_role('authenticated', 'erp_ledger_writer', 'MEMBER') AS auth_led,
         pg_has_role('anon', 'erp_inventory_writer', 'MEMBER') AS anon_inv,
         pg_has_role('anon', 'erp_ledger_writer', 'MEMBER') AS anon_led`
    );
    assert.deepEqual(roleMemAudit.rows[0], {
      sr_inv: false,
      sr_led: false,
      auth_inv: false,
      auth_led: false,
      anon_inv: false,
      anon_led: false,
    });

    // Verify table privilege matrix: zero INSERT/UPDATE/DELETE/TRUNCATE for service_role on Migration 006 hardened tables
    const privAudit = await db.query<{
      sr_cust_ins: boolean;
      sr_inv_ins: boolean;
      sr_cust_del: boolean;
      sr_inv_del: boolean;
      lw_cust_ins: boolean;
      lw_inv_ins: boolean;
      iw_cust_ins: boolean;
      iw_inv_ins: boolean;
      sr_cust_sel: boolean;
      sr_inv_sel: boolean;
      sr_inv_upd_del_status: boolean;
      sr_inv_upd_notes: boolean;
      sr_aud_ins: boolean;
      sr_led_ins: boolean;
      sr_pay_ins: boolean;
      sr_ret_ins: boolean;
      sr_stk_ins: boolean;
      sr_cash_ins: boolean;
      sr_so_ins: boolean;
      sr_so_upd: boolean;
      sr_so_del: boolean;
      sr_soi_ins: boolean;
      sr_cp_ins: boolean;
      sr_cp_upd: boolean;
      sr_cp_del: boolean;
      sr_pu_ins: boolean;
      sr_pu_upd: boolean;
      sr_pu_del: boolean;
      sr_cust_upd_limit: boolean;
      sr_cust_upd_terms: boolean;
      sr_drv_ins: boolean;
      sr_drv_upd_uid: boolean;
      sr_drv_upd_name: boolean;
      sr_drv_del: boolean;
    }>(
      `SELECT
         has_table_privilege('service_role', 'public.customers', 'INSERT') AS sr_cust_ins,
         has_table_privilege('service_role', 'public.invoices', 'INSERT') AS sr_inv_ins,
         has_table_privilege('service_role', 'public.customers', 'DELETE') AS sr_cust_del,
         has_table_privilege('service_role', 'public.invoices', 'DELETE') AS sr_inv_del,
         has_table_privilege('erp_ledger_writer', 'public.customers', 'INSERT') AS lw_cust_ins,
         has_table_privilege('erp_ledger_writer', 'public.invoices', 'INSERT') AS lw_inv_ins,
         has_table_privilege('erp_inventory_writer', 'public.customers', 'INSERT') AS iw_cust_ins,
         has_table_privilege('erp_inventory_writer', 'public.invoices', 'INSERT') AS iw_inv_ins,
         has_table_privilege('service_role', 'public.customers', 'SELECT') AS sr_cust_sel,
         has_table_privilege('service_role', 'public.invoices', 'SELECT') AS sr_inv_sel,
         has_column_privilege('service_role', 'public.invoices', 'delivery_status', 'UPDATE') AS sr_inv_upd_del_status,
         has_column_privilege('service_role', 'public.invoices', 'notes', 'UPDATE') AS sr_inv_upd_notes,
         has_table_privilege('service_role', 'public.audit_logs', 'INSERT') AS sr_aud_ins,
         has_table_privilege('service_role', 'public.customer_ledger_transactions', 'INSERT') AS sr_led_ins,
         has_table_privilege('service_role', 'public.payments', 'INSERT') AS sr_pay_ins,
         has_table_privilege('service_role', 'public.returns', 'INSERT') AS sr_ret_ins,
         has_table_privilege('service_role', 'public.stock_movements', 'INSERT') AS sr_stk_ins,
         has_table_privilege('service_role', 'public.cash_register_entries', 'INSERT') AS sr_cash_ins,
         has_table_privilege('service_role', 'public.sales_orders', 'INSERT') AS sr_so_ins,
         has_table_privilege('service_role', 'public.sales_orders', 'UPDATE') AS sr_so_upd,
         has_table_privilege('service_role', 'public.sales_orders', 'DELETE') AS sr_so_del,
         has_table_privilege('service_role', 'public.sales_order_items', 'INSERT') AS sr_soi_ins,
         has_table_privilege('service_role', 'public.customer_prices', 'INSERT') AS sr_cp_ins,
         has_table_privilege('service_role', 'public.customer_prices', 'UPDATE') AS sr_cp_upd,
         has_table_privilege('service_role', 'public.customer_prices', 'DELETE') AS sr_cp_del,
         has_table_privilege('service_role', 'public.product_units', 'INSERT') AS sr_pu_ins,
         has_table_privilege('service_role', 'public.product_units', 'UPDATE') AS sr_pu_upd,
         has_table_privilege('service_role', 'public.product_units', 'DELETE') AS sr_pu_del,
         has_column_privilege('service_role', 'public.customers', 'credit_limit_piasters', 'UPDATE') AS sr_cust_upd_limit,
         has_column_privilege('service_role', 'public.customers', 'payment_terms_days', 'UPDATE') AS sr_cust_upd_terms,
         has_table_privilege('service_role', 'public.drivers', 'INSERT') AS sr_drv_ins,
         has_column_privilege('service_role', 'public.drivers', 'user_uid', 'UPDATE') AS sr_drv_upd_uid,
         has_column_privilege('service_role', 'public.drivers', 'full_name', 'UPDATE') AS sr_drv_upd_name,
         has_table_privilege('service_role', 'public.drivers', 'DELETE') AS sr_drv_del`
    );
    assert.deepEqual(privAudit.rows[0], {
      sr_cust_ins: false,
      sr_inv_ins: false,
      sr_cust_del: false,
      sr_inv_del: false,
      lw_cust_ins: false,
      lw_inv_ins: false,
      iw_cust_ins: false,
      iw_inv_ins: false,
      sr_cust_sel: true,
      sr_inv_sel: true,
      sr_inv_upd_del_status: false,
      sr_inv_upd_notes: true,
      sr_aud_ins: false,
      sr_led_ins: false,
      sr_pay_ins: false,
      sr_ret_ins: false,
      sr_stk_ins: false,
      sr_cash_ins: false,
      sr_so_ins: false,
      sr_so_upd: false,
      sr_so_del: false,
      sr_soi_ins: false,
      sr_cp_ins: false,
      sr_cp_upd: false,
      sr_cp_del: false,
      sr_pu_ins: false,
      sr_pu_upd: false,
      sr_pu_del: false,
      sr_cust_upd_limit: false,
      sr_cust_upd_terms: false,
      sr_drv_ins: false,
      sr_drv_upd_uid: false,
      sr_drv_upd_name: true,
      sr_drv_del: false,
    });

    // 6e. Migration 006 functional & security workflows: sales_orders, credit terms, driver identity, customer_prices, product_units, cascade delete
    await expectRoleRejection(
      'service_role',
      false,
      () => db.query(`UPDATE public.customers SET credit_limit_piasters = 9999999 WHERE id = $1`, [custId]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      false,
      () => db.query(`UPDATE public.drivers SET user_uid = $1 WHERE id = 'drv-1'`, [UID_OWNER]),
      /permission denied/
    );
    await expectRoleRejection(
      'service_role',
      false,
      () => db.query(`INSERT INTO public.sales_orders (id, order_number, customer_id, subtotal_piasters, total_piasters, created_by_uid) VALUES ('so-bad', 'SO-BAD', $1, 100, 100, 'x')`, [custId]),
      /permission denied/
    );
    await expectRoleRejection(
      'postgres',
      false,
      () => db.query(`UPDATE public.customers SET credit_limit_piasters = 9999999 WHERE id = $1`, [custId]),
      /DIRECT_CUSTOMER_CREDIT_TERMS_MUTATION_FORBIDDEN/
    );
    await expectRoleRejection(
      'postgres',
      false,
      () => db.query(`UPDATE public.drivers SET user_uid = $1 WHERE id = 'drv-1'`, [UID_OWNER]),
      /DIRECT_DRIVER_USER_UID_MUTATION_FORBIDDEN/
    );

    // Sales order create -> update -> convert via confirm_invoice_atomic -> immutable
    const soCreate = await db.query<{ res: { salesOrderId: string; totalPiasters: number } }>(
      `SELECT public.create_sales_order_atomic($1::uuid, $2, $3::jsonb, 0, 0, 'draft', '', 'Draft order', 'idem-so-create-1') AS res`,
      [UID_SALES, custId, JSON.stringify([{ productId: 'prod-sugar', quantity: 2 }])]
    );
    const soId = soCreate.rows[0].res.salesOrderId;
    assert.equal(soCreate.rows[0].res.totalPiasters, 2000);

    const soUpd = await db.query<{ res: { totalPiasters: number; status: string } }>(
      `SELECT public.update_sales_order_atomic($1::uuid, $2, $3::jsonb, 0, 0, 'pending_approval', '', 'Updated qty', 'idem-so-upd-1') AS res`,
      [UID_SALES, soId, JSON.stringify([{ productId: 'prod-sugar', quantity: 3 }])]
    );
    assert.equal(soUpd.rows[0].res.totalPiasters, 3000);
    assert.equal(soUpd.rows[0].res.status, 'pending_approval');

    const soInv = await db.query<{ res: { invoiceId: string } }>(
      `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 3000, 'cash', '', '', false, '', 'From SO', $4, 'idem-so-conv-1') AS res`,
      [UID_SALES, custId, JSON.stringify([{ productId: 'prod-sugar', quantity: 3 }]), soId]
    );
    const soRowAfter = await db.query<{ status: string; converted_invoice_id: string }>(
      `SELECT status, converted_invoice_id FROM public.sales_orders WHERE id = $1`,
      [soId]
    );
    assert.deepEqual(soRowAfter.rows[0], { status: 'confirmed', converted_invoice_id: soInv.rows[0].res.invoiceId });

    await assert.rejects(
      db.query(
        `SELECT public.update_customer_credit_terms_atomic($1::uuid, $2, 600000, 21, 'Sales attempt', 'idem-cred-sales-fail')`,
        [UID_SALES, custId]
      ),
      /FORBIDDEN_ROLE:SALES_EMPLOYEE/
    );
    const credUpd = await db.query<{ res: { creditLimitPiasters: number; paymentTermsDays: number } }>(
      `SELECT public.update_customer_credit_terms_atomic($1::uuid, $2, 600000, 21, 'Accountant approved expansion', 'idem-cred-acct-ok') AS res`,
      [UID_ACCOUNTANT, custId]
    );
    assert.equal(credUpd.rows[0].res.creditLimitPiasters, 600000);
    assert.equal(credUpd.rows[0].res.paymentTermsDays, 21);

    // Second conversion or update on confirmed SO fails cleanly
    await assert.rejects(
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', 'Double conv', $4, 'idem-so-conv-2')`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-sugar', quantity: 1 }]), soId]
      ),
      /SALES_ORDER_NOT_CONVERTIBLE:confirmed/
    );

    // Product unit conversion_factor locked once referenced by invoice_items
    await assert.rejects(
      db.query(
        `SELECT public.upsert_product_unit_atomic($1::uuid, 'prod-tea', 'كرتونة (12 عبوة)', 'Carton', 24, 13000, '', false, true, 'pu-tea-carton', 'idem-pu-lock-fail')`,
        [UID_MANAGER]
      ),
      /PRODUCT_UNIT_CONVERSION_FACTOR_LOCKED_BY_HISTORY/
    );

    // Unused product DELETE still triggers ON DELETE CASCADE on product_units & customer_prices under service_role
    await db.exec(`
      INSERT INTO public.products (id, name, category_id, price, unit, stock_quantity, track_stock, is_active, is_available, is_demo)
      VALUES ('prod-demo-cascade', 'Demo Cascade', 'cat-dry', 20.00, 'قطعة', 0, false, true, true, true);
      SELECT public.upsert_product_unit_atomic('${UID_OWNER}'::uuid, 'prod-demo-cascade', 'قطعة', 'Piece', 1, 2000, '', true, true, 'pu-demo-cascade', 'idem-pu-demo-casc');
      SELECT public.upsert_customer_price_atomic('${UID_OWNER}'::uuid, '${custId}', 'prod-demo-cascade', 'pu-demo-cascade', 1800, true, 'Demo custom price', 'idem-cp-demo-casc');
    `);
    await db.exec('BEGIN');
    try {
      await db.exec('SET LOCAL SESSION AUTHORIZATION service_role');
      await db.query(`DELETE FROM public.products WHERE id = 'prod-demo-cascade'`);
      await db.exec('COMMIT');
    } catch (err) {
      await db.exec('ROLLBACK');
      throw err;
    } finally {
      await db.exec('SET SESSION AUTHORIZATION postgres');
    }
    const leftoverCascade = await db.query<{ pu: string; cp: string }>(
      `SELECT
         (SELECT count(*)::text FROM public.product_units WHERE product_id = 'prod-demo-cascade') AS pu,
         (SELECT count(*)::text FROM public.customer_prices WHERE product_id = 'prod-demo-cascade') AS cp`
    );
    assert.deepEqual(leftoverCascade.rows[0], { pu: '0', cp: '0' });
  });

  it('Deliverable 7: handles concurrent invoice stock races, credit-limit races, and overpayment races safely without ledger drift', async () => {
    // Create bounded customer: credit limit 20,000 piasters (200 EGP), 0 opening balance
    const custRes = await db.query<{ res: any }>(
      `SELECT public.create_customer_atomic($1::uuid, 'متجر التنافس', 'سعيد', '01122334455', '', '', '', '', 20000, 7, 0, '', 'idem-cust-race') AS res`,
      [UID_MANAGER]
    );
    const raceCustId = custRes.rows[0].res.customerId as string;

    // Product prod-race created with 0 stock and funded via wholesale ERP adjust_stock_atomic to 10 pieces
    await db.exec(`
      INSERT INTO public.products (id, name, category_id, price, wholesale_price_piasters, base_stock_quantity, stock_quantity, track_stock, is_active, is_available)
      VALUES ('prod-race', 'Race Item', 'cat-dry', 10.00, 1000, 0, 0, true, true, false);
    `);
    await db.query(
      `SELECT public.adjust_stock_atomic($1::uuid, 'prod-race', 10, 'Initial race fixture stock', 'opening_stock', false, 'idem-race-seed')`,
      [UID_WAREHOUSE]
    );

    // Race A: 3 concurrent invoice requests each wanting 4 pieces (12 total requested, only 10 in stock)
    const stockRaces = await Promise.allSettled([
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'race-stk-1') AS res`,
        [UID_SALES, raceCustId, JSON.stringify([{ productId: 'prod-race', quantity: 4 }])]
      ),
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'race-stk-2') AS res`,
        [UID_SALES, raceCustId, JSON.stringify([{ productId: 'prod-race', quantity: 4 }])]
      ),
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'race-stk-3') AS res`,
        [UID_SALES, raceCustId, JSON.stringify([{ productId: 'prod-race', quantity: 4 }])]
      ),
    ]);

    const fulfilledStock = stockRaces.filter((r) => r.status === 'fulfilled');
    const rejectedStock = stockRaces.filter((r) => r.status === 'rejected');
    assert.equal(fulfilledStock.length, 2);
    assert.equal(rejectedStock.length, 1);
    assert.match(String((rejectedStock[0] as PromiseRejectedResult).reason), /INSUFFICIENT_STOCK/);

    // Now race-stk-1 & race-stk-2 used 8000 piasters of the 20,000 credit limit (remaining credit = 12,000)
    // Race B: 2 concurrent invoices on prod-sugar (1000 each) for qty=7 (7000 piasters each = 14000 > 12000 remaining credit)
    const creditRaces = await Promise.allSettled([
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'race-crd-1') AS res`,
        [UID_SALES, raceCustId, JSON.stringify([{ productId: 'prod-sugar', quantity: 7 }])]
      ),
      db.query(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'race-crd-2') AS res`,
        [UID_SALES, raceCustId, JSON.stringify([{ productId: 'prod-sugar', quantity: 7 }])]
      ),
    ]);

    assert.equal(creditRaces.filter((r) => r.status === 'fulfilled').length, 1);
    const rejectedCredit = creditRaces.filter((r) => r.status === 'rejected');
    assert.equal(rejectedCredit.length, 1);
    assert.match(String((rejectedCredit[0] as PromiseRejectedResult).reason), /CREDIT_LIMIT_EXCEEDED/);

    // Race C: 2 concurrent payments against the 7,000 invoice each trying to pay 5,000 (10,000 > 7,000)
    const fulfilledCreditInvId = (
      (creditRaces.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>).value.rows[0].res
    ).invoiceId as string;

    const payRaces = await Promise.allSettled([
      db.query(
        `SELECT public.record_payment_atomic($1::uuid, $2, 5000, 'cash', $3, '', '', 'race-pay-1') AS res`,
        [UID_ACCOUNTANT, raceCustId, fulfilledCreditInvId]
      ),
      db.query(
        `SELECT public.record_payment_atomic($1::uuid, $2, 5000, 'cash', $3, '', '', 'race-pay-2') AS res`,
        [UID_ACCOUNTANT, raceCustId, fulfilledCreditInvId]
      ),
    ]);

    assert.equal(payRaces.filter((r) => r.status === 'fulfilled').length, 1);
    const rejectedPay = payRaces.filter((r) => r.status === 'rejected');
    assert.equal(rejectedPay.length, 1);
    assert.match(String((rejectedPay[0] as PromiseRejectedResult).reason), /OVERPAYMENT_NOT_ALLOWED/);

    // Final reconciliation check: ZERO drift
    const reconCheck = await db.query<{ res: any }>(
      `SELECT public.reconcile_customer_balance($1::uuid, $2) AS res`,
      [UID_ACCOUNTANT, raceCustId]
    );
    assert.equal(reconCheck.rows[0].res.driftPiasters, 0);
    assert.equal(reconCheck.rows[0].res.authoritativeBalancePiasters, 10000); // 4000 + 4000 + 7000 - 5000
  });

  it('Deliverable 12 (Phase 2.1): verifies WAREHOUSE_EMPLOYEE unit RPCs, atomic admin/order/flag RPCs, DRIVER linking, audit rollback, and product FK 23503 handling', async () => {
    // 1. WAREHOUSE_EMPLOYEE can upsert and deactivate product_units; DRIVER & SALES_EMPLOYEE are rejected
    const whUnit = await db.query<{ res: { unitId: string; isActive: boolean } }>(
      `SELECT public.upsert_product_unit_atomic($1::uuid, 'prod-sugar', 'شيكارة 5 كجم', 'Sack 5kg', 5, 4800, 'BAR-WH-5', false, true, 'pu-wh-sack', 'idem-007-wh-pu-1') AS res`,
      [UID_WAREHOUSE]
    );
    assert.equal(whUnit.rows[0].res.unitId, 'pu-wh-sack');
    assert.equal(whUnit.rows[0].res.isActive, true);

    await assert.rejects(
      db.query(
        `SELECT public.upsert_product_unit_atomic($1::uuid, 'prod-sugar', 'شيكارة ثانية', 'Sack 2', 2, 2000, '', false, true, 'pu-drv-fail', 'idem-007-drv-pu')`,
        [UID_DRIVER_1]
      ),
      /FORBIDDEN_ROLE:DRIVER/
    );
    await assert.rejects(
      db.query(
        `SELECT public.upsert_product_unit_atomic($1::uuid, 'prod-sugar', 'شيكارة ثانية', 'Sack 2', 2, 2000, '', false, true, 'pu-sales-fail', 'idem-007-sales-pu')`,
        [UID_SALES]
      ),
      /FORBIDDEN_ROLE:SALES_EMPLOYEE/
    );

    const whDeact = await db.query<{ res: { isActive: boolean } }>(
      `SELECT public.deactivate_product_unit_atomic($1::uuid, 'pu-wh-sack', 'Warehouse phase out', 'idem-007-wh-deact') AS res`,
      [UID_WAREHOUSE]
    );
    assert.equal(whDeact.rows[0].res.isActive, false);

    // 2. Owner bootstrap rejects second UID & writes 0 extra audit rows
    const beforeOwnerAud = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.audit_logs WHERE action = 'OWNER_BOOTSTRAPPED'`
    );
    await assert.rejects(
      db.query(
        `SELECT public.bootstrap_primary_owner_atomic($1::uuid, 'alaa.moagaza2016@gmail.com', 'Attacker', 'alaa.moagaza2016@gmail.com')`,
        ['99999999-9999-4999-8999-999999999991']
      ),
      /PRIMARY_OWNER_UID_MISMATCH/
    );
    const afterOwnerAud = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.audit_logs WHERE action = 'OWNER_BOOTSTRAPPED'`
    );
    assert.equal(afterOwnerAud.rows[0].c, beforeOwnerAud.rows[0].c);

    // 3. Atomic DRIVER invite -> accept (creates linked driver & zero storefront permissions) -> role change/disable -> revoke
    await assert.rejects(
      db.query(
        `SELECT public.create_admin_invitation_atomic($1::uuid, 'inv-drv-fail', 'drvfail@example.com', 'NoPhone', 'DRIVER', '{}'::jsonb, now() + interval '7 days', 'alaa.moagaza2016@gmail.com', '', '', 'idem-inv-drv-fail')`,
        [UID_OWNER]
      ),
      /DRIVER_PROVISIONING_FIELDS_REQUIRED/
    );

    const uidNewDriver = '88888888-8888-4888-8888-888888888899';
    const invDrvRes = await db.query<{ res: { invitationId: string } }>(
      `SELECT public.create_admin_invitation_atomic(
         $1::uuid, 'inv-drv-new', 'driver.new@example.com', 'سائق جديد', 'DRIVER',
         '{"manageOrders":true,"manageAdmins":true}'::jsonb, now() + interval '7 days',
         'alaa.moagaza2016@gmail.com', '01055566677', 'نقل 999', 'idem-inv-drv-new'
       ) AS res`,
      [UID_OWNER]
    );
    assert.equal(invDrvRes.rows[0].res.invitationId, 'inv-drv-new');

    const acceptDrv = await db.query<{ res: { accepted: boolean; role: string; driverId: string; permissions: Record<string, boolean> } }>(
      `SELECT public.accept_admin_invitation_atomic($1::uuid, 'driver.new@example.com', 'سائق جديد') AS res`,
      [uidNewDriver]
    );
    assert.equal(acceptDrv.rows[0].res.accepted, true);
    assert.equal(acceptDrv.rows[0].res.role, 'DRIVER');
    assert.equal(Boolean(acceptDrv.rows[0].res.driverId), true);
    assert.equal(acceptDrv.rows[0].res.permissions.manageOrders, false);
    assert.equal(acceptDrv.rows[0].res.permissions.manageAdmins, false);

    const drvRowAfterAccept = await db.query<{ user_uid: string; is_active: boolean; phone: string }>(
      `SELECT user_uid::text, is_active, phone FROM public.drivers WHERE id = $1`,
      [acceptDrv.rows[0].res.driverId]
    );
    assert.equal(drvRowAfterAccept.rows[0].user_uid, uidNewDriver);
    assert.equal(drvRowAfterAccept.rows[0].is_active, true);
    assert.equal(drvRowAfterAccept.rows[0].phone, '01055566677');

    // Demote DRIVER to SALES_EMPLOYEE -> drivers row becomes inactive atomically
    await db.query(
      `SELECT public.update_admin_user_role_atomic($1::uuid, $2::uuid, 'SALES_EMPLOYEE', '{"manageOrders":true,"manageAdmins":true}'::jsonb, 'active', 'alaa.moagaza2016@gmail.com', NULL, '', '', 'idem-role-sales-1')`,
      [UID_OWNER, uidNewDriver]
    );
    const drvAfterDemote = await db.query<{ is_active: boolean }>(
      `SELECT is_active FROM public.drivers WHERE user_uid = $1::uuid`,
      [uidNewDriver]
    );
    assert.equal(drvAfterDemote.rows[0].is_active, false);

    // Promote back to DRIVER active -> drivers row reactivates atomically
    await db.query(
      `SELECT public.update_admin_user_role_atomic($1::uuid, $2::uuid, 'DRIVER', '{}'::jsonb, 'active', 'alaa.moagaza2016@gmail.com', NULL, '', '', 'idem-role-drv-2')`,
      [UID_OWNER, uidNewDriver]
    );
    const drvAfterReactivate = await db.query<{ is_active: boolean }>(
      `SELECT is_active FROM public.drivers WHERE user_uid = $1::uuid`,
      [uidNewDriver]
    );
    assert.equal(drvAfterReactivate.rows[0].is_active, true);

    // Revoke access -> admin status='revoked', drivers.is_active=false, and re-inviting/accepting fails ADMIN_REVOKED_OR_DISABLED
    await db.query(
      `SELECT public.revoke_admin_user_access_atomic($1::uuid, $2::uuid, 'alaa.moagaza2016@gmail.com', 'idem-rev-drv-new')`,
      [UID_OWNER, uidNewDriver]
    );
    const revokedUserCheck = await db.query<{ status: string }>(
      `SELECT status FROM public.admin_users WHERE uid = $1::uuid`,
      [uidNewDriver]
    );
    assert.equal(revokedUserCheck.rows[0].status, 'revoked');
    const drvAfterRevoke = await db.query<{ is_active: boolean }>(
      `SELECT is_active FROM public.drivers WHERE user_uid = $1::uuid`,
      [uidNewDriver]
    );
    assert.equal(drvAfterRevoke.rows[0].is_active, false);

    await db.query(
      `SELECT public.create_admin_invitation_atomic($1::uuid, 'inv-rev-retry', 'driver.new@example.com', 'سائق', 'SALES_EMPLOYEE', '{"manageOrders":true}'::jsonb, now() + interval '7 days', 'alaa.moagaza2016@gmail.com', '', '', 'idem-inv-rev-retry')`,
      [UID_OWNER]
    );
    await assert.rejects(
      db.query(
        `SELECT public.accept_admin_invitation_atomic($1::uuid, 'driver.new@example.com', 'سائق')`,
        [uidNewDriver]
      ),
      /ADMIN_REVOKED_OR_DISABLED/
    );
    await db.query(
      `SELECT public.revoke_admin_invitation_atomic($1::uuid, 'inv-rev-retry', 'idem-cleanup-rev-retry')`,
      [UID_OWNER]
    );

    // 4. update_admin_order_status_atomic & update_product_flags_atomic atomicity + simulated audit rollback
    const ordStatusRes = await db.query<{ res: { ok: boolean; status: string; deduplicated: boolean } }>(
      `SELECT public.update_admin_order_status_atomic($1::uuid, 'ord-legacy-1', 'confirmed', 'تأكيد إداري', 'idem-007-ord-1') AS res`,
      [UID_SALES]
    );
    assert.equal(ordStatusRes.rows[0].res.status, 'confirmed');
    assert.equal(ordStatusRes.rows[0].res.deduplicated, false);

    const ordDedupRes = await db.query<{ res: { deduplicated: boolean } }>(
      `SELECT public.update_admin_order_status_atomic($1::uuid, 'ord-legacy-1', 'delivered', 'Should deduplicate', 'idem-007-ord-1') AS res`,
      [UID_SALES]
    );
    assert.equal(ordDedupRes.rows[0].res.deduplicated, true);

    // Failed flags update post-cutover (is_available on track_stock=true) writes ZERO audit rows
    const audBeforeFlagFail = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.audit_logs WHERE action = 'PRODUCT_FLAGS_UPDATED' AND target_id = 'prod-sugar'`
    );
    await assert.rejects(
      db.query(
        `SELECT public.update_product_flags_atomic($1::uuid, 'prod-sugar', NULL, false, NULL, NULL, NULL, 'idem-flag-fail-1')`,
        [UID_OWNER]
      ),
      /LEGACY_STOCK_WRITE_RETIRED/
    );
    const audAfterFlagFail = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.audit_logs WHERE action = 'PRODUCT_FLAGS_UPDATED' AND target_id = 'prod-sugar'`
    );
    assert.equal(audAfterFlagFail.rows[0].c, audBeforeFlagFail.rows[0].c);

    // Simulated audit failure trigger rolls back BOTH order update AND flag update atomically!
    await db.exec(`
      CREATE OR REPLACE FUNCTION public.test_fail_audit_insert_fn()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF NEW.action IN ('ORDER_STATUS_UPDATED', 'PRODUCT_FLAGS_UPDATED') THEN
          RAISE EXCEPTION 'SIMULATED_AUDIT_INSERT_FAILURE';
        END IF;
        RETURN NEW;
      END;
      $$;
      DROP TRIGGER IF EXISTS trg_test_fail_audit_insert ON public.audit_logs;
      CREATE TRIGGER trg_test_fail_audit_insert
        BEFORE INSERT ON public.audit_logs
        FOR EACH ROW EXECUTE FUNCTION public.test_fail_audit_insert_fn();
    `);
    try {
      await assert.rejects(
        db.query(
          `SELECT public.update_admin_order_status_atomic($1::uuid, 'ord-legacy-1', 'preparing', 'Must rollback', 'idem-007-ord-rb')`,
          [UID_OWNER]
        ),
        /SIMULATED_AUDIT_INSERT_FAILURE/
      );
      const ordStatusAfterRb = await db.query<{ status: string }>(
        `SELECT status FROM public.orders WHERE id = 'ord-legacy-1'`
      );
      assert.equal(ordStatusAfterRb.rows[0].status, 'confirmed');

      await assert.rejects(
        db.query(
          `SELECT public.update_product_flags_atomic($1::uuid, 'prod-sugar', NULL, NULL, true, NULL, NULL, 'idem-flag-rb')`,
          [UID_OWNER]
        ),
        /SIMULATED_AUDIT_INSERT_FAILURE/
      );
      const sugarFeaturedAfterRb = await db.query<{ is_featured: boolean }>(
        `SELECT is_featured FROM public.products WHERE id = 'prod-sugar'`
      );
      assert.equal(sugarFeaturedAfterRb.rows[0].is_featured, false);
    } finally {
      await db.exec(`
        DROP TRIGGER IF EXISTS trg_test_fail_audit_insert ON public.audit_logs;
        DROP FUNCTION IF EXISTS public.test_fail_audit_insert_fn();
      `);
    }

    // Now without failure trigger, flag update commits + 1 audit row
    await db.query(
      `SELECT public.update_product_flags_atomic($1::uuid, 'prod-sugar', NULL, NULL, true, NULL, NULL, 'idem-flag-ok')`,
      [UID_WAREHOUSE]
    );
    const sugarFeaturedOk = await db.query<{ is_featured: boolean }>(
      `SELECT is_featured FROM public.products WHERE id = 'prod-sugar'`
    );
    assert.equal(sugarFeaturedOk.rows[0].is_featured, true);

    // 5. Deleting a referenced product throws 23503 / 23001 (preventing silent or inconsistent deletion)
    await assert.rejects(
      db.query(`DELETE FROM public.products WHERE id = 'prod-sugar'`),
      (err: any) => err?.code === '23503' || err?.code === '23001'
    );
  });

  it('Deliverable 5: rollback script aborts when live financial rows exist and cleanly removes all wholesale tables, functions, roles, memberships & sequences while preserving legacy data', async () => {
    // 1. Live wholesale DB must REFUSE rollback
    await assert.rejects(db.exec(ROLLBACK_999), /ROLLBACK_ABORTED_LIVE_FINANCIAL_DATA_EXISTS/);

    // 2. Fresh migrated DB with zero live wholesale financial rows rolls back cleanly without losing legacy data
    const cleanDb = await createBootstrappedPg();
    try {
      await cleanDb.exec(LEGACY_SCHEMA_SQL);
      await seedLegacyProductionSnapshot(cleanDb);
      await cleanDb.exec(MIGRATION_001);
      await cleanDb.exec(MIGRATION_002);
      await cleanDb.exec(MIGRATION_003);
      await cleanDb.exec(MIGRATION_004);
      await cleanDb.exec(MIGRATION_005);
      await cleanDb.exec(MIGRATION_006);
      await cleanDb.exec(MIGRATION_007);

      // Before rollback: verify both internal writer roles and their owner memberships exist
      const preRoles = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text FROM pg_roles WHERE rolname IN ('erp_inventory_writer', 'erp_ledger_writer')`
      );
      assert.equal(preRoles.rows[0].count, '2');

      const preMemberships = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text
         FROM pg_auth_members am
         JOIN pg_roles r ON r.oid = am.roleid
         WHERE r.rolname IN ('erp_inventory_writer', 'erp_ledger_writer')`
      );
      assert.equal(Number(preMemberships.rows[0].count) >= 2, true);

      await cleanDb.exec(ROLLBACK_999);

      // Legacy orders, products, audit_logs, and store_settings remain completely intact
      const legacyOrd = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text FROM public.orders WHERE id = 'ord-legacy-1'`
      );
      assert.equal(legacyOrd.rows[0].count, '1');

      const legacyAud = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text FROM public.audit_logs WHERE id = 'aud-legacy-1'`
      );
      assert.equal(legacyAud.rows[0].count, '1');

      const legacyProd = await cleanDb.query<{ count: string; sugar_stock: number; tea_stock: number }>(
        `SELECT count(*)::text,
                MAX(CASE WHEN id = 'prod-sugar' THEN stock_quantity END) AS sugar_stock,
                MAX(CASE WHEN id = 'prod-tea' THEN stock_quantity END) AS tea_stock
         FROM public.products WHERE id IN ('prod-sugar', 'prod-tea')`
      );
      assert.equal(legacyProd.rows[0].count, '2');
      assert.equal(legacyProd.rows[0].sugar_stock, 50);
      assert.equal(legacyProd.rows[0].tea_stock, 0);

      const legacySettings = await cleanDb.query<{ inventory_write_owner: string }>(
        `SELECT inventory_write_owner FROM public.store_settings WHERE id = 'main'`
      );
      assert.equal(legacySettings.rows[0].inventory_write_owner, 'legacy_storefront');

      // All wholesale tables, views, functions, sequences, roles, and memberships are cleanly removed
      const leftoverRelations = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relname IN (
             'customers', 'customer_prices', 'customer_ledger_transactions',
             'sales_orders', 'sales_order_items', 'invoices', 'invoice_items',
             'payments', 'drivers', 'deliveries', 'delivery_items', 'driver_cash_handovers',
             'returns', 'return_items', 'expenses', 'cash_register_entries', 'cash_register_closings',
             'product_units', 'stock_purchases', 'stock_purchase_items', 'stock_movements',
             'erp_idempotency_keys', 'customer_balances_view', 'driver_cash_summary_view',
             'purchase_number_seq', 'return_number_seq', 'handover_number_seq', 'delivery_number_seq',
             'payment_number_seq', 'invoice_number_seq', 'sales_order_number_seq', 'customer_code_seq'
           )`
      );
      assert.equal(leftoverRelations.rows[0].count, '0');

      const leftoverFunctions = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname IN (
             'create_customer_atomic', 'confirm_invoice_atomic', 'reconcile_customer_balance',
             'erp_apply_product_stock_update', 'erp_apply_customer_ledger_update', 'erp_apply_invoice_financial_update',
             'guard_legacy_product_stock_writes', 'erp_guard_invoice_mutation',
             'erp_guard_customer_cached_aggregates', 'erp_forbid_mutation', 'erp_forbid_truncate',
             'write_audit_log_atomic', 'current_active_erp_role', 'assert_inventory_owned_by_wholesale',
             'assert_erp_actor_permission',
             'erp_is_product_unit_referenced', 'erp_guard_sales_order_mutation',
             'erp_guard_sales_order_item_mutation', 'erp_guard_driver_mutation',
             'erp_guard_customer_prices_mutation', 'erp_guard_product_units_mutation',
             'erp_apply_sales_order_conversion', 'erp_apply_sales_order_upsert',
             'erp_apply_sales_order_cancel', 'erp_apply_customer_credit_terms_update',
             'erp_apply_driver_upsert', 'erp_apply_customer_price_upsert',
             'erp_apply_customer_price_deactivate', 'erp_apply_product_unit_upsert',
             'erp_apply_product_unit_deactivate',
             'create_sales_order_atomic', 'update_sales_order_atomic', 'cancel_sales_order_atomic',
             'update_customer_credit_terms_atomic', 'upsert_driver_atomic',
             'upsert_customer_price_atomic', 'deactivate_customer_price_atomic',
             'upsert_product_unit_atomic', 'deactivate_product_unit_atomic',
             'bootstrap_primary_owner_atomic', 'accept_admin_invitation_atomic',
             'create_admin_invitation_atomic', 'update_admin_user_role_atomic',
             'revoke_admin_invitation_atomic', 'revoke_admin_user_access_atomic',
             'update_admin_order_status_atomic', 'update_product_flags_atomic',
             'erp_sanitize_admin_permissions'
           )`
      );
      assert.equal(leftoverFunctions.rows[0].count, '0');

      const leftoverInviteCols = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'admin_invitations'
           AND column_name IN ('driver_phone', 'driver_vehicle_info')`
      );
      assert.equal(leftoverInviteCols.rows[0].count, '0');

      const leftoverAuditTriggers = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text
         FROM pg_trigger t
         JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relname = 'audit_logs'
           AND t.tgname IN ('trg_audit_logs_immutable', 'trg_audit_logs_no_truncate')`
      );
      assert.equal(leftoverAuditTriggers.rows[0].count, '0');

      const postRoles = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text FROM pg_roles WHERE rolname IN ('erp_inventory_writer', 'erp_ledger_writer')`
      );
      assert.equal(postRoles.rows[0].count, '0');

      const postMemberships = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text
         FROM pg_auth_members am
         JOIN pg_roles r ON r.oid = am.roleid
         JOIN pg_roles m ON m.oid = am.member
         WHERE r.rolname IN ('erp_inventory_writer', 'erp_ledger_writer')
            OR m.rolname IN ('erp_inventory_writer', 'erp_ledger_writer')`
      );
      assert.equal(postMemberships.rows[0].count, '0');

      // Re-applying 001..007 after clean rollback must succeed cleanly with zero leftover conflicts
      await cleanDb.exec(MIGRATION_001);
      await cleanDb.exec(MIGRATION_002);
      await cleanDb.exec(MIGRATION_003);
      await cleanDb.exec(MIGRATION_004);
      await cleanDb.exec(MIGRATION_005);
      await cleanDb.exec(MIGRATION_006);
      await cleanDb.exec(MIGRATION_007);
      const reappliedRoles = await cleanDb.query<{ count: string }>(
        `SELECT count(*)::text FROM pg_roles WHERE rolname IN ('erp_inventory_writer', 'erp_ledger_writer')`
      );
      assert.equal(reappliedRoles.rows[0].count, '2');
    } finally {
      await cleanDb.close();
    }
  });
});
