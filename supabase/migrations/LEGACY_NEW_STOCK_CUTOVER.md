# Legacy / New Stock Compatibility & Safe Cutover Strategy

## 1. Inventory Audit of Existing Reads and Writes

### Legacy Consumer Storefront & Admin Paths (Active Today)
| Component / File | Table & Column | Operation | Purpose |
|---|---|---|---|
| `supabase/schema.sql` (`submit_order_atomic`) | `products.stock_quantity`, `is_available` | Read & Atomic Decrement | Consumer order checkout stock reservation |
| `server/handlers/orderSubmitHandler.ts` & `server/pricing.ts` | `products.stock_quantity` | Read | Pre-RPC stock validation during checkout |
| `server/handlers/adminCatalogHandler.ts` (`buildProductDbRow`) | `products.stock_quantity`, `track_stock` | Write (Insert/Update) | Admin product creation/editing & demo seed |
| `server/supabaseAdmin.ts` & `src/types/market.ts` | `products.stock_quantity` | Read | Storefront & admin catalog mapping |
| `supabase/schema.sql` (`orders`) | `orders.items`, `subtotal`, `total` | Read / Immutable Historical Snapshot | Consumer order tracking & history |

### New Wholesale ERP Paths (Dormant Until Cutover)
| Component / File | Table & Column | Operation | Purpose |
|---|---|---|---|
| `001_wholesale_foundation.sql` + `004` | `products.base_stock_quantity`, `stock_movements` | One-time Backfill | Migrates tracked positive stock (`previous=0 -> new=base_stock_quantity`) |
| `002_wholesale_rpcs.sql` (`receive_stock_purchase_atomic`, `adjust_stock_atomic`, `confirm_invoice_atomic`, `cancel_confirmed_invoice_atomic`, `process_return_atomic`) | `products.base_stock_quantity` (Authoritative) + `products.stock_quantity` (One-way projection) + `stock_movements` | Atomic Read/Write | Wholesale multi-unit base stock deduction & restoration |

---

## 2. Single-Writer Invariant (No Bidirectional Triggers)

**Bidirectional triggers between `products.stock_quantity` and `products.base_stock_quantity` are explicitly forbidden** (they risk recursive trigger loops, ambiguous conflict resolution on negative stock overrides, and silent drift).

Instead, `store_settings.inventory_write_owner` enforces **strict single-writer ownership** at the PostgreSQL layer (`004_phase2_review_corrections.sql`):

1. **State `'legacy_storefront'` (Default after Phase 2 migration)**:
   - Legacy `submit_order_atomic` and existing admin runtime continue mutating `products.stock_quantity` identically to production today.
   - All 5 wholesale ERP stock-mutating RPCs call `assert_inventory_owned_by_wholesale()`, which **blocks** any ERP stock mutation (`INVENTORY_OWNED_BY_LEGACY_OR_FROZEN:legacy_storefront`).
   - Result: Legacy storefront/admin and wholesale ERP can **never** mutate inventory independently at the same time.

2. **State `'cutover_frozen'` (Brief Maintenance Transition Window)**:
   - Neither `submit_order_atomic` nor wholesale ERP stock RPCs can write inventory while final stock reconciliation runs.

3. **State `'wholesale_erp'` (Post-Phase-3 Cutover)**:
   - Activated atomically ONLY by `cutover_legacy_to_wholesale_inventory_atomic(p_actor_uid)` (restricted to `OWNER` / `MANAGER`).
   - That RPC locks `store_settings` and all `products` rows in deterministic ID order, computes `delta = GREATEST(0, COALESCE(stock_quantity, 0)) - base_stock_quantity`, records a `'manual_adjustment'` row (`reference_type = 'cutover_sync'`) in `stock_movements` for any tracked product whose legacy `stock_quantity` changed since Phase 2 backfill, updates `base_stock_quantity`, and flips `inventory_write_owner = 'wholesale_erp'`.
   - From that instant onward:
     - `submit_order_atomic` immediately rejects any consumer checkout write with `LEGACY_ORDERING_RETIRED:wholesale_erp`.
     - Direct legacy `adminCatalogHandler` `stock_quantity` overwrites are retired in Phase 3 in favor of `adjust_stock_atomic` and `receive_stock_purchase_atomic`.
     - Wholesale ERP RPCs write `products.base_stock_quantity` (authoritative signed base quantity) and emit a **one-way** non-negative projection `products.stock_quantity = GREATEST(0, LEAST(2147483647, base_stock_quantity))::integer` so any read-only views remain compatible.

---

## 3. Legacy Orders & Historical Financial Integrity
- All legacy `public.orders` rows (their `order_number`, `items`, `original_subtotal`, `coupon_discount`, `subtotal`, `delivery_fee`, `total`, `status`, and `status_history`) remain completely untouched and readable.
- Wholesale `public.invoices` is a distinct table; Phase 2 and Phase 3 never rewrite historical `orders.total` or merge consumer orders into wholesale customer ledgers automatically.

---

## 4. Cutover Lock-Order & Transaction Lifecycle

### Why Unsynchronized Ownership Reads Race
If a legacy checkout (`submit_order_atomic`) reads `store_settings.inventory_write_owner` without a conflicting row lock while `cutover_legacy_to_wholesale_inventory_atomic` locks `store_settings` `FOR UPDATE`, the legacy transaction could read `'legacy_storefront'`, pause before updating `products`, let cutover commit `'wholesale_erp'`, and then decrement `products.stock_quantity` after cutover—violating the single-writer invariant.

### Strict Global Lock Hierarchy (Deadlock-Free)
All inventory-writing transactions and the cutover procedure obey the following total lock order:
1. **`public.store_settings` (`id = 'main'`)** — acquired **FIRST**:
   - **Concurrent Legacy Writers** (`submit_order_atomic` and the `trg_guard_products_inventory_owner` trigger on `products`): acquire **`FOR SHARE` (`RowShareLock`)** before checking `inventory_write_owner = 'legacy_storefront'` and hold it until transaction `COMMIT` or `ROLLBACK`. Multiple consumer checkouts run concurrently without blocking each other on `store_settings`.
   - **Concurrent Wholesale ERP Writers** (`assert_inventory_owned_by_wholesale()`): acquire **`FOR SHARE` (`RowShareLock`)** before checking `inventory_write_owner = 'wholesale_erp'` and hold it until transaction `COMMIT` or `ROLLBACK`.
   - **Cutover Transition** (`cutover_legacy_to_wholesale_inventory_atomic`): acquires **`FOR UPDATE`** (which conflicts with `FOR SHARE`).
2. **`public.coupons`** (`FOR UPDATE`, legacy checkout only) / **`public.customers`** (`FOR UPDATE`, wholesale ERP only).
3. **`public.products`** — locked **`FOR UPDATE` in ascending `id` order**.

### Transaction Lifecycle Under Concurrent Races
1. **In-flight legacy writer started before cutover**:
   - `T_legacy` acquires `FOR SHARE` on `store_settings ('main')` and holds it across coupon validation, product stock deduction, and order insertion.
   - `T_cutover` requests `FOR UPDATE` on `store_settings ('main')` and **blocks** until `T_legacy` finishes and commits (or rolls back).
   - Once `T_legacy` commits, `T_cutover` acquires `FOR UPDATE`, locks all `products` in ascending `id` order, observes `T_legacy`'s exact committed `stock_quantity`, posts any reconciled delta to `stock_movements` + `base_stock_quantity`, flips `inventory_write_owner = 'wholesale_erp'`, and commits.
2. **New legacy writer arriving during or after cutover**:
   - `T_cutover` already holds `FOR UPDATE` on `store_settings ('main')`.
   - `T_new_legacy` tries `SELECT ... FROM store_settings WHERE id = 'main' FOR SHARE` and **blocks** before touching coupons, products, or orders.
   - When `T_cutover` commits `inventory_write_owner = 'wholesale_erp'`, under PostgreSQL `READ COMMITTED` isolation `T_new_legacy` re-fetches the newly committed `store_settings` row, sees `'wholesale_erp'`, and immediately aborts with `LEGACY_ORDERING_RETIRED:wholesale_erp` (or `LEGACY_INVENTORY_WRITE_BLOCKED:wholesale_erp`).
3. **Direct Admin Catalog Stock Writes (`server/handlers/adminCatalogHandler.ts` + DB trigger)**:
   - Server-side handlers check `store_settings.inventory_write_owner` (defaulting safely to `'legacy_storefront'` on pre-migration databases) and reject direct legacy stock initialization (`POST`), stock/track_stock mutations (`PATCH`), availability overrides on tracked goods, and demo catalog stock seeds with HTTP `409 LEGACY_STOCK_WRITE_RETIRED` once frozen or cut over.
   - Database trigger `trg_guard_products_inventory_owner` (`BEFORE INSERT OR UPDATE ON public.products`) runs as **`SECURITY INVOKER`** (`SET search_path = public, pg_temp`) with zero bidirectional stock syncing: it trusts **no caller-modifiable custom GUC** (`app.erp_stock_write` was removed), permits `base_stock_quantity` and post-cutover `stock_quantity` updates **only** when `TG_OP = 'UPDATE' AND current_user = 'erp_inventory_writer'`, forbids direct `base_stock_quantity` tampering (`DIRECT_BASE_STOCK_MUTATION_FORBIDDEN`), and blocks non-ERP `stock_quantity` writes post-cutover via a `FOR SHARE` check on `store_settings ('main')`.

---

## 5. Final Trusted Inventory & Ledger Security Models (Post-Hardening)

1. **No Custom GUC Trust (`app.erp_stock_write` & `app.erp_ledger_write` Eliminated)**:
   - Custom PostgreSQL GUCs (`SET LOCAL app.erp_stock_write = 'on'`, `SET LOCAL app.erp_ledger_write = 'on'`) are NOT a security boundary because any database session can set them. All runtime references to both GUCs have been eliminated from `001_wholesale_foundation.sql`, `002_wholesale_rpcs.sql`, and `004_phase2_review_corrections.sql`.
2. **Narrow Internal Inventory Writer (`erp_inventory_writer`)**:
   - `erp_inventory_writer` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`) owns `public.erp_apply_product_stock_update(text, bigint, boolean, bigint)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`).
   - Least-privilege grants on `erp_inventory_writer`: `USAGE ON SCHEMA public`, `SELECT, UPDATE (base_stock_quantity, stock_quantity, is_available, purchase_cost_piasters, updated_at)` on `public.products` (with RLS policies `erp_writer_select_products` and `erp_writer_update_products` allowing updates even on inactive products during cancellations/returns), and `EXECUTE` on `public.assert_inventory_owned_by_wholesale()`. Zero access to orders, customers, ledger, or financials.
   - `EXECUTE` on `public.erp_apply_product_stock_update(...)` is **revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`**, and granted **only** to the migration role (`current_user`, owner of the 6 stock-mutating `SECURITY DEFINER` RPCs).
3. **Narrow Internal Ledger & Financial Writer (`erp_ledger_writer`)**:
   - `erp_ledger_writer` (`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`) owns `public.erp_apply_customer_ledger_update(text, bigint, bigint, bigint, bigint)` and `public.erp_apply_invoice_financial_update(text, text, bigint, bigint, bigint, text, text, text)` (both `SECURITY DEFINER`, `SET search_path = public, pg_temp`, validating inputs strictly).
   - Least-privilege grants on `erp_ledger_writer`: `USAGE ON SCHEMA public`, `SELECT, UPDATE (cached_balance_piasters, total_purchases_piasters, total_payments_piasters, total_returns_piasters, updated_at)` on `public.customers`, and `SELECT, UPDATE (status, paid_piasters, returned_piasters, remaining_piasters, delivery_status, cancelled_at, cancelled_by_uid, cancellation_reason, updated_at)` on `public.invoices` (with `erp_ledger_writer_*` RLS policies). Zero access to products, stock movements, or orders.
   - `EXECUTE` on both ledger/invoice internal gates is **revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`**, and granted **only** to the migration role (`current_user`, owner of the ledger/invoice RPCs: `reconcile_customer_balance`, `confirm_invoice_atomic`, `record_payment_atomic`, `reconcile_driver_cash_handover_atomic`, `cancel_confirmed_invoice_atomic`, `process_return_atomic`, and `record_financial_adjustment_atomic`).
   - Database triggers `erp_guard_customer_cached_aggregates()` (`trg_customers_guard_balance`), `erp_guard_invoice_mutation()` (`trg_invoices_guard`), and `erp_forbid_mutation()` all run as **`SECURITY INVOKER`** (`SET search_path = public, pg_temp`) and verify `current_user = 'erp_ledger_writer'` (ignoring all caller GUCs).
4. **Role Privileges & Boundary Between `service_role` and Internal Writers**:
   - `service_role` is **not** a member of `erp_inventory_writer` or `erp_ledger_writer` and cannot `SET ROLE` to either role or invoke internal write gates.
   - `003_wholesale_rls_and_grants.sql` and `004_phase2_review_corrections.sql` revoke `INSERT, UPDATE, DELETE, TRUNCATE` from `service_role` on `public.customers` and `public.invoices`, re-granting `SELECT` and `UPDATE` strictly on non-financial profile/delivery columns (`customers`: `shop_name, owner_name, phone, whatsapp, address, delivery_area, tax_number, credit_limit_piasters, payment_terms_days, is_active, notes, updated_at`; `invoices`: `delivery_status, notes, updated_at`).
   - Record creation on `public.customers` and `public.invoices` succeeds **only** through `create_customer_atomic` and `confirm_invoice_atomic` (`SECURITY DEFINER` RPCs owned by the migration role).
   - **Pre-cutover (`'legacy_storefront'`)**: Backend `service_role` executes `submit_order_atomic` and legacy catalog edits in `adminCatalogHandler.ts` cleanly.
   - **Post-cutover (`'wholesale_erp'`)**: Backend `service_role` mutates inventory and customer/invoice financials **only** through the audited `SECURITY DEFINER` RPCs; direct `INSERT`/`UPDATE`/`DELETE` on `base_stock_quantity`, post-cutover `stock_quantity`, `customers`, or `invoices` fails even with `app.erp_stock_write = 'on'` or `app.erp_ledger_write = 'on'`.
   - `PUBLIC`, `anon`, `authenticated`, and ordinary roles have `INSERT, UPDATE, DELETE` explicitly revoked on all wholesale financial/ledger/inventory and legacy order/product tables, with zero `EXECUTE` on wholesale RPCs or `SET ROLE` to internal writer roles.
5. **RPC Authorization Contract**:
   - Every Node/Vercel ERP handler verifies a Supabase JWT (`Bearer <token>`), rejects forged `actor_uid`/`role`/`driverId` inputs (`server/erpTrustedActor.ts`), binds `p_actor_uid` strictly from the verified JWT session, and calls the PostgreSQL RPC where `assert_erp_actor_permission(p_actor_uid, allowed_roles)` re-validates active staff role in `public.admin_users`. All `SECURITY DEFINER` functions pin `SET search_path = public, pg_temp`.

---

## 6. Verification & Pre-Production Blockers

1. **Test Database Safety Requirements (`server/pgTestSafety.ts`)**:
   - Destructive multi-connection PostgreSQL concurrency tests accept **`TEST_POSTGRES_URL` only** (zero `DATABASE_URL` fallback), reject Supabase/cloud/production hostnames, require database names ending in `_test` or `_disposable`, require explicit `ALLOW_DISPOSABLE_TEST_DB_RESET=1`, verify `current_database()` on the server before running DDL, and never log credentials or passwords.
2. **Current Verification Coverage**:
   - Unit logic, handler security/actor-binding tests, `pgTestSafety` tests, and full PGlite SQL migration/RPC/trigger/adversarial inventory+ledger GUC & role tests (`server/wholesalePostgres.integration.test.ts`) execute and pass in-repo.
   - `server/wholesaleRealPgConcurrency.test.ts` (real multi-connection PostgreSQL concurrency suite covering Races A–D, lock serialization, and GUC/role isolation for both inventory and ledger) is **explicitly skipped** unless `TEST_POSTGRES_URL` points to an isolated disposable PostgreSQL instance (not present in the current sandbox).
3. **Remaining Blocker Before Production Approval**:
   - **Blocker (Required)**: Execute `npx --yes tsx --test server/wholesaleRealPgConcurrency.test.ts` against a real multi-connection PostgreSQL 15+ instance (e.g., local Docker/CI disposable `_test` DB) and record passing results for Races A–D, cutover lock serialization, and live role/GUC isolation.
   - No custom GUC security gaps remain in SQL migrations (`app.erp_stock_write` and `app.erp_ledger_write` are both fully eliminated).

