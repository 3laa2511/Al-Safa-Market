// ============================================================================
// Wholesale ERP — Real Multi-Connection PostgreSQL Concurrency & Rollback Suite
//
// IMPORTANT (Safe by Construction):
//   - Only reads TEST_POSTGRES_URL (NEVER falls back to DATABASE_URL).
//   - Refuses to run against non-_test/_disposable DB names or Supabase/prod hosts.
//   - Requires explicit ALLOW_DISPOSABLE_TEST_DB_RESET=1 before resetting schema.
//   - When TEST_POSTGRES_URL is not configured, Node explicitly skips this suite
//     and never fakes concurrency verification as passing.
// ============================================================================

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import {
  resolveSafeTestPostgresConfig,
  verifyConnectedDisposableDatabase,
  type PgTestConnectionConfig,
} from './pgTestSafety.js';

const PG_RESOLUTION = resolveSafeTestPostgresConfig(process.env);

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const LEGACY_SCHEMA_SQL = fs.readFileSync(path.join(ROOT_DIR, 'supabase/schema.sql'), 'utf8');
const MIGRATION_001 = fs.readFileSync(path.join(ROOT_DIR, 'supabase/migrations/001_wholesale_foundation.sql'), 'utf8');
const MIGRATION_002 = fs.readFileSync(path.join(ROOT_DIR, 'supabase/migrations/002_wholesale_rpcs.sql'), 'utf8');
const MIGRATION_003 = fs.readFileSync(path.join(ROOT_DIR, 'supabase/migrations/003_wholesale_rls_and_grants.sql'), 'utf8');
const MIGRATION_004 = fs.readFileSync(path.join(ROOT_DIR, 'supabase/migrations/004_phase2_review_corrections.sql'), 'utf8');
const MIGRATION_005 = fs.readFileSync(path.join(ROOT_DIR, 'supabase/migrations/005_phase2_financial_security_remediation.sql'), 'utf8');

const UID_OWNER = '11111111-1111-4111-8111-111111111111';
const UID_SALES = '55555555-5555-4555-8555-555555555555';
const UID_WAREHOUSE = '66666666-6666-4666-8666-666666666666';
const UID_ACCOUNTANT = '77777777-7777-4777-8777-777777777777';
const UID_DRIVER_1 = '88888888-8888-4888-8888-888888888881';

async function bootstrapRealPgSchema(client: Client, config: PgTestConnectionConfig) {
  await verifyConnectedDisposableDatabase(client, config);

  await client.query(`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;`);

  await client.query(`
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

  await client.query(LEGACY_SCHEMA_SQL);

  await client.query(`
    INSERT INTO public.store_settings (
      id, store_name_ar, store_name_en, delivery_fee, free_delivery_threshold, minimum_order, is_open
    ) VALUES (
      'main', 'الصفا ماركت', 'Al Safa Market', 25.00, 500.00, 100.00, true
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.categories (id, name, name_ar, name_en, sort_order)
    VALUES ('cat-pg', 'جملة', 'مواد غذائية', 'Wholesale Groceries', 1)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.store_meta (id, primary_owner_uid, primary_owner_email)
    VALUES ('owner_lock', '${UID_OWNER}', 'owner@example.com')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.admin_users (uid, email, display_name, role, status) VALUES
      ('${UID_OWNER}', 'owner@example.com', 'Owner', 'OWNER', 'active')
    ON CONFLICT (uid) DO NOTHING;
  `);

  await client.query(MIGRATION_001);
  await client.query(MIGRATION_002);
  await client.query(MIGRATION_003);
  await client.query(MIGRATION_004);
  await client.query(MIGRATION_005);

  await client.query(`
    INSERT INTO public.admin_users (uid, email, display_name, role, status) VALUES
      ('${UID_SALES}', 'sales@example.com', 'Sales Rep', 'SALES_EMPLOYEE', 'active'),
      ('${UID_WAREHOUSE}', 'warehouse@example.com', 'Warehouse', 'WAREHOUSE_EMPLOYEE', 'active'),
      ('${UID_ACCOUNTANT}', 'accountant@example.com', 'Accountant', 'ACCOUNTANT', 'active'),
      ('${UID_DRIVER_1}', 'driver1@example.com', 'Driver One', 'DRIVER', 'active')
    ON CONFLICT (uid) DO NOTHING;

    INSERT INTO public.drivers (id, user_uid, full_name, phone, vehicle_info)
    VALUES ('drv-pg-1', '${UID_DRIVER_1}', 'سائق اختبار ١', '01099001122', 'نقل 100')
    ON CONFLICT (id) DO NOTHING;
  `);
}

async function seedWholesaleProduct(
  client: Client,
  id: string,
  name: string,
  priceEgp: number,
  wholesalePricePiasters: number,
  initialBaseStock: number
) {
  await client.query(
    `INSERT INTO public.products (id, name, category_id, price, wholesale_price_piasters, base_stock_quantity, stock_quantity, track_stock, is_active, is_available)
     VALUES ($1, $2, 'cat-pg', $3, $4, 0, 0, true, true, false)`,
    [id, name, priceEgp, wholesalePricePiasters]
  );
  if (initialBaseStock > 0) {
    await client.query(
      `SELECT public.adjust_stock_atomic($1::uuid, $2, $3, 'Test fixture initial stock', 'opening_stock', false, $4)`,
      [UID_WAREHOUSE, id, initialBaseStock, `seed-${id}-${Date.now()}`]
    );
  }
}

describe(
  'Wholesale Real Multi-Connection PostgreSQL Concurrency & Cutover Race Tests',
  { skip: !PG_RESOLUTION.runnable },
  () => {
    let conn1: Client;
    let conn2: Client;
    let conn3: Client;

    before(async () => {
      if (!PG_RESOLUTION.runnable) return;
      const url = PG_RESOLUTION.config.url;
      conn1 = new Client({ connectionString: url });
      conn2 = new Client({ connectionString: url });
      conn3 = new Client({ connectionString: url });
      await Promise.all([conn1.connect(), conn2.connect(), conn3.connect()]);
      await bootstrapRealPgSchema(conn1, PG_RESOLUTION.config);
    });

    after(async () => {
      await Promise.allSettled([conn1?.end(), conn2?.end(), conn3?.end()]);
    });

    it('0A & 0B (Cutover Lock Serialization): prevents post-cutover legacy writes in both lock arrival orders', async () => {
      // Seed product in legacy_storefront mode BEFORE cutover
      await conn1.query(`
        INSERT INTO public.products (id, name, category_id, price, wholesale_price_piasters, base_stock_quantity, stock_quantity, track_stock, is_active, is_available)
        VALUES ('prod-pg-cutover-race', 'Cutover Race Oil', 'cat-pg', 50.00, 5000, 20, 20, true, true, true);
      `);

      // Case A: In-flight legacy submit_order_atomic acquires FOR SHARE first; cutover FOR UPDATE MUST wait until commit
      await conn1.query('BEGIN');
      await conn1.query(
        `SELECT public.submit_order_atomic('ord-pg-inflight', 'SF-PG-1001', 'pg-idem-inflight', 'عميل جاري', '01012345678', 'الحي', 'عنوان طويل 12', '', '', '', $1::jsonb, 150.00, 25.00, 175.00, '[]'::jsonb)`,
        [JSON.stringify([{ productId: 'prod-pg-cutover-race', quantity: 3 }])]
      );

      // Launch cutover on conn2 (must block on store_settings FOR UPDATE while conn1 holds FOR SHARE)
      const cutoverPromise = conn2.query<{ res: any }>(
        `SELECT public.cutover_legacy_to_wholesale_inventory_atomic($1::uuid) AS res`,
        [UID_OWNER]
      );

      // Deterministically observe conn2 waiting on a PostgreSQL Lock in pg_stat_activity
      let observedBlocked = false;
      for (let i = 0; i < 20; i += 1) {
        const stat = await conn3.query<{ wait_event_type: string | null }>(
          `SELECT wait_event_type FROM pg_stat_activity
           WHERE pid <> pg_backend_pid()
             AND query LIKE '%cutover_legacy_to_wholesale_inventory_atomic%'
             AND state = 'active'`
        );
        if (stat.rows.some((r) => r.wait_event_type === 'Lock')) {
          observedBlocked = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal(observedBlocked, true, 'cutover must block on store_settings lock while legacy tx is in-flight');

      // Now commit conn1 -> conn2 unblocks, syncs 20 -> 17 (-3), and switches owner -> 'wholesale_erp'
      await conn1.query('COMMIT');
      const cutoverRes = await cutoverPromise;
      assert.equal(cutoverRes.rows[0].res.inventoryWriteOwner, 'wholesale_erp');
      assert.equal(cutoverRes.rows[0].res.reconciledProductCount, 1);

      const postCutoverA = await conn3.query<{ stock_quantity: number; base_stock_quantity: string }>(
        `SELECT stock_quantity, base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-cutover-race'`
      );
      assert.equal(postCutoverA.rows[0].stock_quantity, 17);
      assert.equal(postCutoverA.rows[0].base_stock_quantity, '17');

      // Case B: Reset to legacy_storefront ONLY for the reverse-order race test (cutover acquires FOR UPDATE first)
      await conn1.query(`UPDATE public.store_settings SET inventory_write_owner = 'legacy_storefront' WHERE id = 'main'`);

      await conn1.query('BEGIN');
      await conn1.query(
        `SELECT public.cutover_legacy_to_wholesale_inventory_atomic($1::uuid) AS res`,
        [UID_OWNER]
      );

      // New legacy checkout on conn2 arrives while cutover holds FOR UPDATE; it must block and then reject after commit!
      const lateLegacyOrder = conn2.query(
        `SELECT public.submit_order_atomic('ord-pg-late', 'SF-PG-1002', 'pg-idem-late', 'عميل متأخر', '01012345678', 'الحي', 'عنوان طويل 12', '', '', '', $1::jsonb, 100.00, 25.00, 125.00, '[]'::jsonb)`,
        [JSON.stringify([{ productId: 'prod-pg-cutover-race', quantity: 2 }])]
      );

      let observedLegacyBlocked = false;
      for (let i = 0; i < 20; i += 1) {
        const stat = await conn3.query<{ wait_event_type: string | null }>(
          `SELECT wait_event_type FROM pg_stat_activity
           WHERE pid <> pg_backend_pid()
             AND query LIKE '%submit_order_atomic%'
             AND state = 'active'`
        );
        if (stat.rows.some((r) => r.wait_event_type === 'Lock')) {
          observedLegacyBlocked = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal(observedLegacyBlocked, true, 'late legacy submit_order_atomic must block on store_settings lock');

      // Commit cutover on conn1 -> conn2 unblocks, reads wholesale_erp, and rejects!
      await conn1.query('COMMIT');
      await assert.rejects(lateLegacyOrder, /LEGACY_ORDERING_RETIRED:wholesale_erp/);

      // Direct legacy admin stock UPDATE is also blocked by database trigger
      await assert.rejects(
        conn2.query(`UPDATE public.products SET stock_quantity = 999 WHERE id = 'prod-pg-cutover-race'`),
        /LEGACY_INVENTORY_WRITE_BLOCKED:wholesale_erp/
      );

      const postCutoverB = await conn3.query<{ stock_quantity: number; base_stock_quantity: string }>(
        `SELECT stock_quantity, base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-cutover-race'`
      );
      assert.equal(postCutoverB.rows[0].stock_quantity, 17);
      assert.equal(postCutoverB.rows[0].base_stock_quantity, '17');
    });

    it('1. Two simultaneous invoices on independent connections compete for limited stock (no negative stock, single deduction)', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-stock', 'Stock Race Oil', 10.0, 1000, 10);
      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل مخزون متزامن', 'علي', '01010001001', '', '', '', '', 500000, 14, 0, '', 'pg-cust-stock') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      const items = JSON.stringify([{ productId: 'prod-pg-stock', quantity: 6 }]);
      const results = await Promise.allSettled([
        conn1.query<{ res: any }>(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-race-stk-1') AS res`,
          [UID_SALES, custId, items]
        ),
        conn2.query<{ res: any }>(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-race-stk-2') AS res`,
          [UID_SALES, custId, items]
        ),
      ]);

      const ok = results.filter((r) => r.status === 'fulfilled');
      const err = results.filter((r) => r.status === 'rejected');
      assert.equal(ok.length, 1);
      assert.equal(err.length, 1);
      assert.match(String((err[0] as PromiseRejectedResult).reason), /INSUFFICIENT_STOCK/);

      const stockRow = await conn3.query<{ base_stock_quantity: string }>(
        `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-stock'`
      );
      assert.equal(stockRow.rows[0].base_stock_quantity, '4');

      const moves = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.stock_movements WHERE product_id = 'prod-pg-stock' AND movement_type = 'invoice_deduct'`
      );
      assert.equal(moves.rows[0].count, '1');

      const recon = await conn3.query<{ res: { driftPiasters: number } }>(
        `SELECT public.reconcile_customer_balance($1::uuid, $2) AS res`,
        [UID_ACCOUNTANT, custId]
      );
      assert.equal(recon.rows[0].res.driftPiasters, 0);
    });

    it('2. Two simultaneous payments on independent connections against one invoice prevent overpayment & double cash entries', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-pay', 'Pay Race Item', 100.0, 10000, 20);
      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل سداد متزامن', 'حسن', '01010001002', '', '', '', '', 500000, 14, 0, '', 'pg-cust-pay') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      const invRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-inv-for-pay-race') AS res`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-pay', quantity: 1 }])]
      );
      const invoiceId = invRes.rows[0].res.invoiceId;

      const results = await Promise.allSettled([
        conn1.query(
          `SELECT public.record_payment_atomic($1::uuid, $2, 7000, 'cash', $3, '', '', 'pg-pay-race-1') AS res`,
          [UID_ACCOUNTANT, custId, invoiceId]
        ),
        conn2.query(
          `SELECT public.record_payment_atomic($1::uuid, $2, 7000, 'cash', $3, '', '', 'pg-pay-race-2') AS res`,
          [UID_ACCOUNTANT, custId, invoiceId]
        ),
      ]);

      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      const rejected = results.filter((r) => r.status === 'rejected');
      assert.equal(rejected.length, 1);
      assert.match(String((rejected[0] as PromiseRejectedResult).reason), /OVERPAYMENT_NOT_ALLOWED/);

      const invRow = await conn3.query<{ paid_piasters: string; remaining_piasters: string; status: string }>(
        `SELECT paid_piasters::text, remaining_piasters::text, status FROM public.invoices WHERE id = $1`,
        [invoiceId]
      );
      assert.equal(invRow.rows[0].paid_piasters, '7000');
      assert.equal(invRow.rows[0].remaining_piasters, '3000');
      assert.equal(invRow.rows[0].status, 'partially_paid');

      const payCount = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.payments WHERE invoice_id = $1`,
        [invoiceId]
      );
      assert.equal(payCount.rows[0].count, '1');
    });

    it('3. Concurrent invoices on independent connections enforce customer credit limit without drift', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-cred', 'Credit Race Item', 10.0, 1000, 100);
      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل حد ائتمان', 'مراد', '01010001003', '', '', '', '', 15000, 7, 0, '', 'pg-cust-cred') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      const items = JSON.stringify([{ productId: 'prod-pg-cred', quantity: 10 }]); // 10,000 piasters each
      const results = await Promise.allSettled([
        conn1.query(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-race-cred-1') AS res`,
          [UID_SALES, custId, items]
        ),
        conn2.query(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-race-cred-2') AS res`,
          [UID_SALES, custId, items]
        ),
      ]);

      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      const rejected = results.filter((r) => r.status === 'rejected');
      assert.equal(rejected.length, 1);
      assert.match(String((rejected[0] as PromiseRejectedResult).reason), /CREDIT_LIMIT_EXCEEDED/);

      const recon = await conn3.query<{ res: { authoritativeBalancePiasters: number; driftPiasters: number } }>(
        `SELECT public.reconcile_customer_balance($1::uuid, $2) AS res`,
        [UID_ACCOUNTANT, custId]
      );
      assert.equal(recon.rows[0].res.authoritativeBalancePiasters, 10000);
      assert.equal(recon.rows[0].res.driftPiasters, 0);
    });

    it('4. Concurrent duplicate idempotency_key requests across separate connections serialize cleanly without duplicates or 23505 errors', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-idem', 'Idem Race Item', 10.0, 1000, 50);
      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل تكرار متزامن', 'سمير', '01010001004', '', '', '', '', 500000, 14, 0, '', 'pg-cust-idem') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      const items = JSON.stringify([{ productId: 'prod-pg-idem', quantity: 5 }]);
      const [r1, r2] = await Promise.all([
        conn1.query<{ res: { deduplicated: boolean; invoiceId: string } }>(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 2000, 'cash', '', '', false, '', '', NULL, 'pg-idem-concurrent-inv') AS res`,
          [UID_SALES, custId, items]
        ),
        conn2.query<{ res: { deduplicated: boolean; invoiceId: string } }>(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 2000, 'cash', '', '', false, '', '', NULL, 'pg-idem-concurrent-inv') AS res`,
          [UID_SALES, custId, items]
        ),
      ]);

      const d1 = r1.rows[0].res;
      const d2 = r2.rows[0].res;
      assert.equal(d1.invoiceId, d2.invoiceId);
      assert.notEqual(d1.deduplicated, d2.deduplicated);

      const invCount = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.invoices WHERE idempotency_key = 'pg-idem-concurrent-inv'`
      );
      assert.equal(invCount.rows[0].count, '1');

      const moveCount = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.stock_movements WHERE reference_id = $1`,
        [d1.invoiceId]
      );
      assert.equal(moveCount.rows[0].count, '1');

      const cashCount = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.cash_register_entries WHERE idempotency_key = 'inv-cash-pg-idem-concurrent-inv'`
      );
      assert.equal(cashCount.rows[0].count, '1');

      const [p1, p2] = await Promise.all([
        conn1.query<{ res: { deduplicated: boolean; paymentId: string } }>(
          `SELECT public.record_payment_atomic($1::uuid, $2, 1000, 'cash', $3, '', '', 'pg-idem-concurrent-pay') AS res`,
          [UID_ACCOUNTANT, custId, d1.invoiceId]
        ),
        conn2.query<{ res: { deduplicated: boolean; paymentId: string } }>(
          `SELECT public.record_payment_atomic($1::uuid, $2, 1000, 'cash', $3, '', '', 'pg-idem-concurrent-pay') AS res`,
          [UID_ACCOUNTANT, custId, d1.invoiceId]
        ),
      ]);
      assert.equal(p1.rows[0].res.paymentId, p2.rows[0].res.paymentId);
      assert.notEqual(p1.rows[0].res.deduplicated, p2.rows[0].res.deduplicated);
    });

    it('5. Concurrent driver cash handover and reconciliation serialize safely with zero duplicate cash register entries', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-drv', 'Driver Race Item', 80.0, 8000, 20);
      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل تسليم سائق', 'طارق', '01010001005', '', '', '', '', 500000, 14, 0, '', 'pg-cust-drv') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      const invRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-inv-drv-race') AS res`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-drv', quantity: 1 }])]
      );
      const invoiceId = invRes.rows[0].res.invoiceId;

      const delRes = await conn1.query<{ res: { deliveryId: string } }>(
        `SELECT public.assign_driver_delivery_atomic($1::uuid, $2, 'drv-pg-1', 'pg-del-assign') AS res`,
        [UID_WAREHOUSE, invoiceId]
      );
      const deliveryId = delRes.rows[0].res.deliveryId;

      await conn1.query(
        `SELECT public.update_delivery_status_atomic($1::uuid, $2, 'delivered', 8000, 'Signed', '', 'pg-del-done') AS res`,
        [UID_DRIVER_1, deliveryId]
      );

      const hovRace = await Promise.allSettled([
        conn1.query<{ res: { handoverId: string } }>(
          `SELECT public.submit_driver_cash_handover_atomic($1::uuid, 'drv-pg-1', 5000, $2, 'Batch 1', 'pg-hov-race-1') AS res`,
          [UID_DRIVER_1, deliveryId]
        ),
        conn2.query<{ res: { handoverId: string } }>(
          `SELECT public.submit_driver_cash_handover_atomic($1::uuid, 'drv-pg-1', 5000, $2, 'Batch 2', 'pg-hov-race-2') AS res`,
          [UID_DRIVER_1, deliveryId]
        ),
      ]);

      const hovOk = hovRace.filter((r) => r.status === 'fulfilled');
      const hovErr = hovRace.filter((r) => r.status === 'rejected');
      assert.equal(hovOk.length, 1);
      assert.equal(hovErr.length, 1);
      assert.match(String((hovErr[0] as PromiseRejectedResult).reason), /INSUFFICIENT_DRIVER_HELD_CASH/);

      const handoverId = (hovOk[0] as PromiseFulfilledResult<{ rows: Array<{ res: { handoverId: string } }> }>).value.rows[0].res.handoverId;

      const reconRace = await Promise.allSettled([
        conn1.query(
          `SELECT public.reconcile_driver_cash_handover_atomic($1::uuid, $2, 5000, '[]'::jsonb, 'Count A', 'pg-recon-race-1') AS res`,
          [UID_ACCOUNTANT, handoverId]
        ),
        conn2.query(
          `SELECT public.reconcile_driver_cash_handover_atomic($1::uuid, $2, 5000, '[]'::jsonb, 'Count B', 'pg-recon-race-2') AS res`,
          [UID_ACCOUNTANT, handoverId]
        ),
      ]);

      assert.equal(reconRace.filter((r) => r.status === 'fulfilled').length, 1);
      const reconErr = reconRace.filter((r) => r.status === 'rejected');
      assert.equal(reconErr.length, 1);
      assert.match(String((reconErr[0] as PromiseRejectedResult).reason), /HANDOVER_ALREADY_RECONCILED/);

      const cashEntries = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.cash_register_entries WHERE reference_type = 'driver_cash_handover' AND reference_id = $1`,
        [handoverId]
      );
      assert.equal(cashEntries.rows[0].count, '1');
    });

    it('6. Mid-transaction rollback leaves zero orphaned invoices, movements, cash entries, or balance changes', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-rb-ok', 'Rollback OK Item', 10.0, 1000, 20);
      await seedWholesaleProduct(conn1, 'prod-pg-rb-low', 'Rollback Low Item', 10.0, 1000, 1);

      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل تراجع معاملة', 'نادر', '01010001006', '', '', '', '', 500000, 14, 0, '', 'pg-cust-rb') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      await assert.rejects(
        conn1.query(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 500, 'cash', '', '', false, '', '', NULL, 'pg-rb-partial-fail') AS res`,
          [
            UID_SALES,
            custId,
            JSON.stringify([
              { productId: 'prod-pg-rb-ok', quantity: 5 },
              { productId: 'prod-pg-rb-low', quantity: 5 },
            ]),
          ]
        ),
        /INSUFFICIENT_STOCK:prod-pg-rb-low/
      );

      const rbOkStock = await conn2.query<{ base_stock_quantity: string }>(
        `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-rb-ok'`
      );
      assert.equal(rbOkStock.rows[0].base_stock_quantity, '20');

      await conn1.query('BEGIN');
      try {
        await conn1.query(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 1000, 'cash', '', '', false, '', '', NULL, 'pg-rb-explicit-tx') AS res`,
          [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-rb-ok', quantity: 4 }])]
        );
        await assert.rejects(conn1.query('SELECT 1 / 0'));
      } finally {
        await conn1.query('ROLLBACK');
      }

      const afterRbStock = await conn2.query<{ base_stock_quantity: string }>(
        `SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-rb-ok'`
      );
      assert.equal(afterRbStock.rows[0].base_stock_quantity, '20');

      const orphanInv = await conn2.query<{ count: string }>(
        `SELECT count(*)::text FROM public.invoices WHERE customer_id = $1`,
        [custId]
      );
      assert.equal(orphanInv.rows[0].count, '0');

      const orphanCash = await conn2.query<{ count: string }>(
        `SELECT count(*)::text FROM public.cash_register_entries WHERE idempotency_key IN ('inv-cash-pg-rb-partial-fail', 'inv-cash-pg-rb-explicit-tx')`
      );
      assert.equal(orphanCash.rows[0].count, '0');

      const recon = await conn2.query<{ res: { authoritativeBalancePiasters: number; driftPiasters: number } }>(
        `SELECT public.reconcile_customer_balance($1::uuid, $2) AS res`,
        [UID_ACCOUNTANT, custId]
      );
      assert.equal(recon.rows[0].res.authoritativeBalancePiasters, 0);
      assert.equal(recon.rows[0].res.driftPiasters, 0);
    });

    it('7. Blocks app.erp_stock_write & app.erp_ledger_write GUC bypasses, internal writer gate calls, and role escalation under service_role and authenticated', async () => {
      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل اختبار الصلاحيات', 'كمال', '01010001007', '', '', '', '', 100000, 14, 0, '', 'pg-cust-sec') AS res`,
        [UID_ACCOUNTANT]
      );
      const secCustId = custRes.rows[0].res.customerId;
      const invRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-inv-sec') AS res`,
        [UID_SALES, secCustId, JSON.stringify([{ productId: 'prod-pg-stock', quantity: 1 }])]
      );
      const secInvId = invRes.rows[0].res.invoiceId;

      const expectPgRoleReject = async (
        roleName: 'authenticated' | 'service_role',
        sql: string,
        params: unknown[],
        pattern: RegExp
      ) => {
        await conn1.query('BEGIN');
        try {
          await conn1.query(`SET LOCAL SESSION AUTHORIZATION ${roleName}`);
          await conn1.query(`SELECT set_config('app.erp_stock_write', 'on', true)`);
          await conn1.query(`SELECT set_config('app.erp_ledger_write', 'on', true)`);
          await assert.rejects(conn1.query(sql, params), pattern);
        } finally {
          await conn1.query('ROLLBACK');
        }
      };

      for (const roleName of ['authenticated', 'service_role'] as const) {
        await expectPgRoleReject(
          roleName,
          `UPDATE public.products SET base_stock_quantity = 999 WHERE id = 'prod-pg-stock'`,
          [],
          roleName === 'authenticated' ? /permission denied/ : /DIRECT_BASE_STOCK_MUTATION_FORBIDDEN/
        );
        await expectPgRoleReject(
          roleName,
          `INSERT INTO public.customers (id, customer_code, shop_name, phone, opening_balance_piasters, cached_balance_piasters, created_by_uid)
           VALUES ('pg-cust-forged', 'CUST-99998', 'Forged Shop', '01000000002', 0, 50000, 'forged')`,
          [],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `INSERT INTO public.invoices (id, invoice_number, customer_id, status, delivery_status, subtotal_piasters, total_piasters, paid_piasters, returned_piasters, remaining_piasters, created_by_uid, idempotency_key)
           VALUES ('pg-inv-forged', 'INV-999998', $1, 'confirmed', 'pending', 1000, 1000, 0, 0, 1000, 'forged', 'idem-pg-inv-forged')`,
          [secCustId],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `UPDATE public.customers SET cached_balance_piasters = 0 WHERE id = $1`,
          [secCustId],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `UPDATE public.invoices SET paid_piasters = 999 WHERE id = $1`,
          [secInvId],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `SELECT public.erp_apply_product_stock_update('prod-pg-stock', 999, true, NULL)`,
          [],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `SELECT public.erp_apply_customer_ledger_update($1, 0, 0, 0, 0)`,
          [secCustId],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `SELECT public.erp_apply_invoice_financial_update($1, 'paid', 999, 0, 0, NULL, NULL, NULL)`,
          [secInvId],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `SET LOCAL ROLE erp_inventory_writer`,
          [],
          /permission denied/
        );
        await expectPgRoleReject(
          roleName,
          `SET LOCAL ROLE erp_ledger_writer`,
          [],
          /permission denied/
        );
      }

      // Authorized non-financial updates & RPC creations under service_role must remain allowed
      await conn1.query('BEGIN');
      try {
        await conn1.query(`SET LOCAL SESSION AUTHORIZATION service_role`);
        await conn1.query(`UPDATE public.customers SET notes = 'PG concurrency note' WHERE id = $1`, [secCustId]);
        await conn1.query(`UPDATE public.invoices SET notes = 'PG invoice note' WHERE id = $1`, [secInvId]);
        await conn1.query(
          `SELECT public.create_customer_atomic($1::uuid, 'عميل RPC PG', 'ماجد', '01010001008', '', '', '', '', 50000, 14, 1000, '', 'pg-sr-cust')`,
          [UID_ACCOUNTANT]
        );
        await conn1.query('ROLLBACK');
      } catch (err) {
        await conn1.query('ROLLBACK');
        throw err;
      }
    });

    it('8. Finding #1 Remediation: process_return_atomic enforces cash-refund cap, invoice remaining balance, status integrity, and concurrent cash-refund races', async () => {
      await seedWholesaleProduct(conn1, 'prod-pg-ret', 'Return Test Tea', 50.0, 5000, 100);
      await seedWholesaleProduct(conn1, 'prod-pg-ret2', 'Return Test Oil', 10.0, 1000, 100);

      const custRes = await conn1.query<{ res: { customerId: string } }>(
        `SELECT public.create_customer_atomic($1::uuid, 'عميل مرتجعات مالي', 'طارق', '01010009001', '', '', '', '', 500000, 14, 0, '', 'pg-cust-ret') AS res`,
        [UID_ACCOUNTANT]
      );
      const custId = custRes.rows[0].res.customerId;

      const getCashNet = async () => {
        const res = await conn3.query<{ net: string }>(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_piasters ELSE -amount_piasters END), 0)::text AS net
           FROM public.cash_register_entries`
        );
        return Number(res.rows[0].net);
      };

      // Case 1: Fully unpaid invoice (10,000 total, 0 paid) -> cash_refund MUST BE REJECTED
      const invUnpaidRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-ret-inv-unpaid') AS res`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-ret', quantity: 2 }])]
      );
      const invUnpaidId = invUnpaidRes.rows[0].res.invoiceId;
      const invUnpaidItems = await conn1.query<{ id: string }>(
        `SELECT id FROM public.invoice_items WHERE invoice_id = $1`,
        [invUnpaidId]
      );
      const unpaidItemId = invUnpaidItems.rows[0].id;
      const cashBeforeUnpaid = await getCashNet();

      await assert.rejects(
        conn1.query(
          `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Attempt cash refund on unpaid invoice', 'pg-ret-fail-unpaid') AS res`,
          [UID_ACCOUNTANT, invUnpaidId, JSON.stringify([{ invoiceItemId: unpaidItemId, quantity: 1, isDamaged: false }])]
        ),
        /CASH_REFUND_EXCEEDS_PAID_AMOUNT/
      );
      assert.equal(await getCashNet(), cashBeforeUnpaid);

      const unpaidAfterReject = await conn3.query<{ status: string; remaining_piasters: string; returned_piasters: string }>(
        `SELECT status, remaining_piasters::text, returned_piasters::text FROM public.invoices WHERE id = $1`,
        [invUnpaidId]
      );
      assert.deepEqual(unpaidAfterReject.rows[0], { status: 'confirmed', remaining_piasters: '10000', returned_piasters: '0' });

      const unpaidReturnsCount = await conn3.query<{ count: string }>(
        `SELECT count(*)::text FROM public.returns WHERE invoice_id = $1`,
        [invUnpaidId]
      );
      assert.equal(unpaidReturnsCount.rows[0].count, '0');

      // Case 5: Same unpaid invoice -> credit_to_account (partial then full) MUST SUCCEED
      const creditPart = await conn1.query<{ res: any }>(
        `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'credit_to_account', 'Partial credit return', 'pg-ret-cred-1') AS res`,
        [UID_ACCOUNTANT, invUnpaidId, JSON.stringify([{ invoiceItemId: unpaidItemId, quantity: 1, isDamaged: false }])]
      );
      assert.equal(creditPart.rows[0].res.invoiceStatus, 'partially_returned');
      assert.equal(creditPart.rows[0].res.invoiceRemainingPiasters, 5000);

      const creditFull = await conn1.query<{ res: any }>(
        `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'credit_to_account', 'Remaining credit return', 'pg-ret-cred-2') AS res`,
        [UID_ACCOUNTANT, invUnpaidId, JSON.stringify([{ invoiceItemId: unpaidItemId, quantity: 1, isDamaged: false }])]
      );
      assert.equal(creditFull.rows[0].res.invoiceStatus, 'returned');
      assert.equal(creditFull.rows[0].res.invoiceRemainingPiasters, 0);
      assert.equal(await getCashNet(), cashBeforeUnpaid);

      // Case 2 & 3 & 6 & 8: Partially paid invoice (10,000 total, 4,000 upfront paid, 6,000 remaining)
      // Items: 1x prod-pg-ret (5,000) + 5x prod-pg-ret2 (5,000 = 5 * 1,000)
      const invPartRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 4000, 'cash', '', '', false, '', '', NULL, 'pg-ret-inv-part') AS res`,
        [
          UID_SALES,
          custId,
          JSON.stringify([
            { productId: 'prod-pg-ret', quantity: 1 },
            { productId: 'prod-pg-ret2', quantity: 5 },
          ]),
        ]
      );
      const invPartId = invPartRes.rows[0].res.invoiceId;
      const invPartItems = await conn1.query<{ id: string; product_id: string }>(
        `SELECT id, product_id FROM public.invoice_items WHERE invoice_id = $1`,
        [invPartId]
      );
      const partTeaItemId = invPartItems.rows.find((r) => r.product_id === 'prod-pg-ret')!.id;
      const partOilItemId = invPartItems.rows.find((r) => r.product_id === 'prod-pg-ret2')!.id;

      // 2a: Try cash_refund of 5,000 (exceeds 4,000 paid) -> REJECTED
      await assert.rejects(
        conn1.query(
          `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Exceeds paid', 'pg-ret-fail-over-paid') AS res`,
          [UID_ACCOUNTANT, invPartId, JSON.stringify([{ invoiceItemId: partTeaItemId, quantity: 1, isDamaged: false }])]
        ),
        /CASH_REFUND_EXCEEDS_PAID_AMOUNT/
      );

      // 8a: Try damaged goods cash_refund of 5,000 (exceeds 4,000 paid) -> REJECTED
      await assert.rejects(
        conn1.query(
          `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Damaged exceeds paid', 'pg-ret-fail-dmg-over') AS res`,
          [UID_ACCOUNTANT, invPartId, JSON.stringify([{ invoiceItemId: partTeaItemId, quantity: 1, isDamaged: true }])]
        ),
        /CASH_REFUND_EXCEEDS_PAID_AMOUNT/
      );

      // 3 + 8b: Valid damaged cash_refund <= paid (3,000 <= 4,000): 3x prod-pg-ret2 damaged
      const stockOilBefore = Number(
        (await conn3.query<{ base_stock_quantity: string }>(`SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-ret2'`)).rows[0].base_stock_quantity
      );
      const cashBeforePartRet = await getCashNet();

      const validPartCash = await conn1.query<{ res: any }>(
        `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', '3 torn oil units', 'pg-ret-part-cash-ok') AS res`,
        [UID_ACCOUNTANT, invPartId, JSON.stringify([{ invoiceItemId: partOilItemId, quantity: 3, isDamaged: true }])]
      );
      assert.equal(validPartCash.rows[0].res.totalReturnPiasters, 3000);
      assert.equal(validPartCash.rows[0].res.invoiceStatus, 'partially_returned');
      // Critical financial invariant: remaining_piasters MUST STILL BE 6,000 (not 3,000!) because cash was refunded!
      assert.equal(validPartCash.rows[0].res.invoiceRemainingPiasters, 6000);
      assert.equal(validPartCash.rows[0].res.newCustomerBalancePiasters, 6000);
      assert.equal(await getCashNet(), cashBeforePartRet - 3000);

      // Damaged return MUST NOT restore sellable stock
      const stockOilAfter = Number(
        (await conn3.query<{ base_stock_quantity: string }>(`SELECT base_stock_quantity::text FROM public.products WHERE id = 'prod-pg-ret2'`)).rows[0].base_stock_quantity
      );
      assert.equal(stockOilAfter, stockOilBefore);

      // 6: Sequential cash_refund of remaining 2x prod-pg-ret2 (2,000 > eligible 4,000 - 3,000 = 1,000) -> REJECTED!
      await assert.rejects(
        conn1.query(
          `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Second cash refund exceeds remaining eligible paid', 'pg-ret-seq-fail') AS res`,
          [UID_ACCOUNTANT, invPartId, JSON.stringify([{ invoiceItemId: partOilItemId, quantity: 2, isDamaged: false }])]
        ),
        /CASH_REFUND_EXCEEDS_PAID_AMOUNT/
      );

      // Collect the remaining 6,000 via record_payment_atomic (proves collectible debt wasn't erased!)
      await conn1.query(
        `SELECT public.record_payment_atomic($1::uuid, $2, 6000, 'cash', $3, '', 'Settle remaining after valid cash refund', 'pg-pay-after-cash-ret') AS res`,
        [UID_ACCOUNTANT, custId, invPartId]
      );
      const invPartAfterPay = await conn3.query<{ paid_piasters: string; remaining_piasters: string; returned_piasters: string }>(
        `SELECT paid_piasters::text, remaining_piasters::text, returned_piasters::text FROM public.invoices WHERE id = $1`,
        [invPartId]
      );
      assert.deepEqual(invPartAfterPay.rows[0], { paid_piasters: '10000', remaining_piasters: '0', returned_piasters: '3000' });

      // Case 4 & 7: Fully paid invoice (10,000 total, 10,000 paid) + mixed delivery_fee + partial/full cash_refund
      const invPaidRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 500, 10500, 'cash', '', '', false, '', '', NULL, 'pg-ret-inv-paid') AS res`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-ret', quantity: 2 }])]
      );
      const invPaidId = invPaidRes.rows[0].res.invoiceId;
      const paidItemId = (
        await conn1.query<{ id: string }>(`SELECT id FROM public.invoice_items WHERE invoice_id = $1`, [invPaidId])
      ).rows[0].id;

      const fullPaidCashRet = await conn1.query<{ res: any }>(
        `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Full goods cash refund on paid invoice', 'pg-ret-paid-full') AS res`,
        [UID_ACCOUNTANT, invPaidId, JSON.stringify([{ invoiceItemId: paidItemId, quantity: 2, isDamaged: false }])]
      );
      assert.equal(fullPaidCashRet.rows[0].res.totalReturnPiasters, 10000);
      assert.equal(fullPaidCashRet.rows[0].res.invoiceStatus, 'returned');
      assert.equal(fullPaidCashRet.rows[0].res.invoiceRemainingPiasters, 0);

      // Case 7b: Unpaid invoice with delivery fee (goods=5,000 + delivery=500 = 5,500; paid=0):
      // Returning all goods via credit_to_account leaves remaining_piasters=500 and MUST NOT mark status='returned'
      const invDelFeeRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 500, 0, 'cash', '', '', false, '', '', NULL, 'pg-ret-inv-delfee') AS res`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-ret', quantity: 1 }])]
      );
      const invDelFeeId = invDelFeeRes.rows[0].res.invoiceId;
      const delFeeItemId = (
        await conn1.query<{ id: string }>(`SELECT id FROM public.invoice_items WHERE invoice_id = $1`, [invDelFeeId])
      ).rows[0].id;

      const delFeeRet = await conn1.query<{ res: any }>(
        `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'credit_to_account', 'Returned goods only, delivery fee still due', 'pg-ret-delfee-cred') AS res`,
        [UID_ACCOUNTANT, invDelFeeId, JSON.stringify([{ invoiceItemId: delFeeItemId, quantity: 1, isDamaged: false }])]
      );
      assert.equal(delFeeRet.rows[0].res.invoiceRemainingPiasters, 500);
      assert.equal(delFeeRet.rows[0].res.invoiceStatus, 'partially_returned');

      // Payment for the remaining 500 delivery fee succeeds!
      await conn1.query(
        `SELECT public.record_payment_atomic($1::uuid, $2, 500, 'cash', $3, '', 'Collect delivery fee', 'pg-pay-delfee-500') AS res`,
        [UID_ACCOUNTANT, custId, invDelFeeId]
      );

      // Case 9: Real PostgreSQL multi-connection concurrency race on cash_refund cap
      // Invoice 10,000 total, 4,000 paid -> two concurrent 3,000 cash_refunds (total 6,000 > 4,000 paid): ONLY ONE succeeds!
      const invRaceRes = await conn1.query<{ res: { invoiceId: string } }>(
        `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 4000, 'cash', '', '', false, '', '', NULL, 'pg-ret-inv-race') AS res`,
        [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-ret2', quantity: 10 }])]
      );
      const invRaceId = invRaceRes.rows[0].res.invoiceId;
      const raceItemId = (
        await conn1.query<{ id: string }>(`SELECT id FROM public.invoice_items WHERE invoice_id = $1`, [invRaceId])
      ).rows[0].id;

      const raceOutcomes = await Promise.allSettled([
        conn1.query(
          `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Concurrent cash refund A', 'pg-ret-race-1') AS res`,
          [UID_ACCOUNTANT, invRaceId, JSON.stringify([{ invoiceItemId: raceItemId, quantity: 3, isDamaged: false }])]
        ),
        conn2.query(
          `SELECT public.process_return_atomic($1::uuid, $2, $3::jsonb, 'cash_refund', 'Concurrent cash refund B', 'pg-ret-race-2') AS res`,
          [UID_ACCOUNTANT, invRaceId, JSON.stringify([{ invoiceItemId: raceItemId, quantity: 3, isDamaged: false }])]
        ),
      ]);
      assert.equal(raceOutcomes.filter((r) => r.status === 'fulfilled').length, 1);
      const raceRej = raceOutcomes.filter((r) => r.status === 'rejected');
      assert.equal(raceRej.length, 1);
      assert.match(String((raceRej[0] as PromiseRejectedResult).reason), /CASH_REFUND_EXCEEDS_PAID_AMOUNT/);

      const reconFinal = await conn3.query<{ res: { driftPiasters: number } }>(
        `SELECT public.reconcile_customer_balance($1::uuid, $2) AS res`,
        [UID_ACCOUNTANT, custId]
      );
      assert.equal(reconFinal.rows[0].res.driftPiasters, 0);
    });

    it('9. Finding #2 Remediation: enforces service_role least-privilege grants, delivery_status protection, audit_logs RPC, and TRUNCATE guards', async () => {
      const readOnlyProtectedTables = [
        'customer_ledger_transactions',
        'payments',
        'returns',
        'return_items',
        'stock_movements',
        'stock_purchases',
        'stock_purchase_items',
        'cash_register_entries',
        'cash_register_closings',
        'driver_cash_handovers',
        'expenses',
        'deliveries',
        'delivery_items',
        'invoice_items',
        'erp_idempotency_keys',
        'audit_logs',
      ];

      for (const tbl of readOnlyProtectedTables) {
        const priv = await conn1.query<{
          sel: boolean;
          ins: boolean;
          upd: boolean;
          del: boolean;
          trn: boolean;
        }>(
          `SELECT
             has_table_privilege('service_role', $1, 'SELECT') AS sel,
             has_table_privilege('service_role', $1, 'INSERT') AS ins,
             has_table_privilege('service_role', $1, 'UPDATE') AS upd,
             has_table_privilege('service_role', $1, 'DELETE') AS del,
             has_table_privilege('service_role', $1, 'TRUNCATE') AS trn`,
          [`public.${tbl}`]
        );
        assert.deepEqual(
          priv.rows[0],
          { sel: true, ins: false, upd: false, del: false, trn: false },
          `Expected SELECT-only service_role privilege on public.${tbl}`
        );
      }

      // Invoices: delivery_status UPDATE MUST be revoked from service_role; notes UPDATE allowed
      const invColPriv = await conn1.query<{
        upd_delivery: boolean;
        upd_notes: boolean;
        upd_paid: boolean;
        trn: boolean;
      }>(
        `SELECT
           has_column_privilege('service_role', 'public.invoices', 'delivery_status', 'UPDATE') AS upd_delivery,
           has_column_privilege('service_role', 'public.invoices', 'notes', 'UPDATE') AS upd_notes,
           has_column_privilege('service_role', 'public.invoices', 'paid_piasters', 'UPDATE') AS upd_paid,
           has_table_privilege('service_role', 'public.invoices', 'TRUNCATE') AS trn`
      );
      assert.deepEqual(invColPriv.rows[0], {
        upd_delivery: false,
        upd_notes: true,
        upd_paid: false,
        trn: false,
      });

      // Drivers: held_cash_piasters UPDATE/INSERT revoked from service_role
      const drvColPriv = await conn1.query<{
        ins_held: boolean;
        upd_held: boolean;
        upd_name: boolean;
        del: boolean;
        trn: boolean;
      }>(
        `SELECT
           has_column_privilege('service_role', 'public.drivers', 'held_cash_piasters', 'INSERT') AS ins_held,
           has_column_privilege('service_role', 'public.drivers', 'held_cash_piasters', 'UPDATE') AS upd_held,
           has_column_privilege('service_role', 'public.drivers', 'full_name', 'UPDATE') AS upd_name,
           has_table_privilege('service_role', 'public.drivers', 'DELETE') AS del,
           has_table_privilege('service_role', 'public.drivers', 'TRUNCATE') AS trn`
      );
      assert.deepEqual(drvColPriv.rows[0], {
        ins_held: false,
        upd_held: false,
        upd_name: true,
        del: false,
        trn: false,
      });

      const custId = (
        await conn1.query<{ id: string }>(`SELECT id FROM public.customers LIMIT 1`)
      ).rows[0].id;
      const invId = (
        await conn1.query<{ id: string }>(`SELECT id FROM public.invoices LIMIT 1`)
      ).rows[0].id;

      // Adversarial direct DML & TRUNCATE checks as service_role
      const expectServiceRoleReject = async (sql: string, params: unknown[], pattern: RegExp) => {
        await conn1.query('BEGIN');
        try {
          await conn1.query(`SET LOCAL SESSION AUTHORIZATION service_role`);
          await assert.rejects(conn1.query(sql, params), pattern);
        } finally {
          await conn1.query('ROLLBACK');
        }
      };

      await expectServiceRoleReject(
        `INSERT INTO public.customer_ledger_transactions (id, customer_id, entry_type, debit_piasters, credit_piasters, reference_type, reference_id, actor_uid)
         VALUES ('forged-led', $1, 'payment_credit', 0, 1000, 'manual', 'forged', 'forged')`,
        [custId],
        /permission denied/
      );
      await expectServiceRoleReject(
        `INSERT INTO public.payments (id, payment_number, customer_id, amount_piasters, payment_method, source_type, received_by_uid, idempotency_key)
         VALUES ('forged-pay', 'PAY-FORGED', $1, 1000, 'cash', 'office', 'forged', 'forged-pay-idem')`,
        [custId],
        /permission denied/
      );
      await expectServiceRoleReject(
        `INSERT INTO public.cash_register_entries (id, entry_type, direction, amount_piasters, reference_type, reference_id, actor_uid)
         VALUES ('forged-cash', 'opening_float', 'in', 1000, 'manual', 'forged', 'forged')`,
        [],
        /permission denied/
      );
      await expectServiceRoleReject(
        `INSERT INTO public.stock_movements (id, product_id, movement_type, quantity_delta, previous_base_qty, new_base_qty, reference_type, reference_id, actor_uid)
         VALUES ('forged-stk', 'prod-pg-stock', 'manual_adjustment', 100, 0, 100, 'manual', 'forged', 'forged')`,
        [],
        /permission denied/
      );
      await expectServiceRoleReject(
        `INSERT INTO public.audit_logs (id, actor_uid, actor_email, actor_role, action, target_type, target_id, summary)
         VALUES ('forged-aud', 'x', 'x@x.com', 'OWNER', 'FORGED', 'x', 'x', 'forged')`,
        [],
        /permission denied/
      );
      await expectServiceRoleReject(
        `UPDATE public.invoices SET delivery_status = 'delivered' WHERE id = $1`,
        [invId],
        /permission denied/
      );
      await expectServiceRoleReject(
        `UPDATE public.drivers SET held_cash_piasters = 0 WHERE id = 'drv-pg-1'`,
        [],
        /permission denied/
      );
      await expectServiceRoleReject(
        `TRUNCATE TABLE public.customer_ledger_transactions`,
        [],
        /permission denied/
      );
      await expectServiceRoleReject(
        `TRUNCATE TABLE public.audit_logs`,
        [],
        /permission denied/
      );

      // Even table owner (postgres) cannot UPDATE/DELETE audit_logs or return_items or TRUNCATE protected tables
      await assert.rejects(
        conn1.query(`DELETE FROM public.audit_logs WHERE id = (SELECT id FROM public.audit_logs LIMIT 1)`),
        /IMMUTABLE_LEDGER_RECORD/
      );
      await assert.rejects(
        conn1.query(`TRUNCATE TABLE public.audit_logs`),
        /TRUNCATE_FORBIDDEN/
      );
      await assert.rejects(
        conn1.query(`TRUNCATE TABLE public.customer_ledger_transactions`),
        /TRUNCATE_FORBIDDEN/
      );
      await assert.rejects(
        conn1.query(`TRUNCATE TABLE public.returns CASCADE`),
        /TRUNCATE_FORBIDDEN/
      );
      await assert.rejects(
        conn1.query(`UPDATE public.invoices SET delivery_status = 'delivered' WHERE id = $1`, [invId]),
        /INVOICE_DIRECT_FINANCIAL_UPDATE_FORBIDDEN/
      );

      // Authorized service_role operations: write_audit_log_atomic + delivery RPCs updating delivery_status via erp_ledger_writer
      await conn1.query('BEGIN');
      try {
        await conn1.query(`SET LOCAL SESSION AUTHORIZATION service_role`);
        const audRes = await conn1.query<{ id: string }>(
          `SELECT public.write_audit_log_atomic($1, 'owner@example.com', 'OWNER', 'REMEDIATION_TEST_AUDIT', 'system', '005', 'Verified controlled audit log RPC', '{}'::jsonb) AS id`,
          [UID_OWNER]
        );
        assert.ok(audRes.rows[0].id.startsWith('aud-'));

        const delInvRes = await conn1.query<{ res: { invoiceId: string } }>(
          `SELECT public.confirm_invoice_atomic($1::uuid, $2, $3::jsonb, 0, 0, 0, 'cash', '', '', false, '', '', NULL, 'pg-del-priv-inv') AS res`,
          [UID_SALES, custId, JSON.stringify([{ productId: 'prod-pg-ret2', quantity: 1 }])]
        );
        const delAssign = await conn1.query<{ res: { deliveryId: string } }>(
          `SELECT public.assign_driver_delivery_atomic($1::uuid, $2, 'drv-pg-1', 'pg-del-priv-assign') AS res`,
          [UID_WAREHOUSE, delInvRes.rows[0].res.invoiceId]
        );
        await conn1.query(
          `SELECT public.update_delivery_status_atomic($1::uuid, $2, 'delivered', 0, 'Proof', '', 'pg-del-priv-done') AS res`,
          [UID_DRIVER_1, delAssign.rows[0].res.deliveryId]
        );
        const invDelStatus = await conn1.query<{ delivery_status: string }>(
          `SELECT delivery_status FROM public.invoices WHERE id = $1`,
          [delInvRes.rows[0].res.invoiceId]
        );
        assert.equal(invDelStatus.rows[0].delivery_status, 'delivered');
        await conn1.query('ROLLBACK');
      } catch (err) {
        await conn1.query('ROLLBACK');
        throw err;
      }

      // authenticated & anon cannot execute write_audit_log_atomic
      for (const lowRole of ['anon', 'authenticated'] as const) {
        await conn1.query('BEGIN');
        try {
          await conn1.query(`SET LOCAL SESSION AUTHORIZATION ${lowRole}`);
          await assert.rejects(
            conn1.query(
              `SELECT public.write_audit_log_atomic('x', 'x@x.com', 'OWNER', 'X', 'x', 'x', 'x', '{}'::jsonb)`
            ),
            /permission denied/
          );
        } finally {
          await conn1.query('ROLLBACK');
        }
      }

      // Security metadata check on new functions
      const newFnMeta = await conn1.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null }>(
        `SELECT proname, prosecdef, proconfig
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND proname IN ('erp_forbid_truncate', 'write_audit_log_atomic', 'erp_guard_invoice_mutation')`
      );
      const truncFn = newFnMeta.rows.find((r) => r.proname === 'erp_forbid_truncate')!;
      assert.equal(truncFn.prosecdef, false);
      assert.ok(truncFn.proconfig?.includes('search_path=public, pg_temp'));

      const auditRpcFn = newFnMeta.rows.find((r) => r.proname === 'write_audit_log_atomic')!;
      assert.equal(auditRpcFn.prosecdef, true);
      assert.ok(auditRpcFn.proconfig?.includes('search_path=public, pg_temp'));
    });
  }
);
