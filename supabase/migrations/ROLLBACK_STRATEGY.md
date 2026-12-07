# Rollback and Recovery Strategy

## 1. Zero-Destruction Design Principle
Migrations `001_wholesale_foundation.sql`, `002_wholesale_rpcs.sql`, `003_wholesale_rls_and_grants.sql`, `004_phase2_review_corrections.sql`, `005_phase2_financial_security_remediation.sql`, and `006_phase2_remaining_privilege_hardening.sql` are **strictly additive**:
- Zero legacy tables (`store_settings`, `categories`, `products`, `promotions`, `coupons`, `orders`, `store_meta`, `admin_users`, `admin_invitations`, `audit_logs`) are dropped, renamed, or truncated.
- Legacy `numeric` pricing columns (`products.price`, `orders.total`, `store_settings.delivery_fee`) stay untouched alongside new `*_piasters` `BIGINT` columns.
- Legacy `admin_users` roles (`CATALOG_EDITOR`, `ORDER_MANAGER`, `SUPPORT_VIEWER`) remain valid in the expanded constraint alongside the 6 wholesale roles (`OWNER`, `MANAGER`, `SALES_EMPLOYEE`, `WAREHOUSE_EMPLOYEE`, `ACCOUNTANT`, `DRIVER`).

## 2. Pre-Migration Backup Checklist (Before Applying to Production Supabase)
1. Capture a full logical `pg_dump --format=custom` snapshot (or Supabase PITR checkpoint / daily backup verification).
2. Verify row counts of all 10 legacy tables and `store_meta.owner_lock` (`primary_owner_email`, `primary_owner_uid`).
3. Apply `001` through `006` inside a staging branch or rehearsal PostgreSQL instance first, followed by `NOTIFY pgrst, 'reload schema';`.
4. Confirm zero `drift_piasters` on `customer_balances_view` and zero errors on `products` backfill.

## 3. Rollback Scenarios

### Scenario A: Migration Fails Mid-Run
- `001_wholesale_foundation.sql`, `004_phase2_review_corrections.sql`, `005_phase2_financial_security_remediation.sql`, `006_phase2_remaining_privilege_hardening.sql`, and `999_rollback_wholesale_additive.sql` wrap DDL in explicit `BEGIN ... COMMIT;` transactions. Any error rolls back atomically with zero partial schema state.

### Scenario B: Issue Found Immediately After Deployment (No Live Wholesale Transactions Yet)
1. Run `supabase/migrations/999_rollback_wholesale_additive.sql` and `NOTIFY pgrst, 'reload schema';`.
2. The script includes a **safety guard** (`ROLLBACK_ABORTED_LIVE_FINANCIAL_DATA_EXISTS`) that refuses to drop wholesale tables if `invoices`, `payments`, or `customer_ledger_transactions` contain any rows.
3. It cleanly drops all wholesale RPCs (including `005`/`006` RPCs), internal writer gates, `guard_legacy_product_stock_writes()`, ledger/invoice/sales-order/driver/pricing trigger guards, `erp_writer_*` / `erp_ledger_writer_*` policies, restores `audit_logs` triggers/grants, dynamically revokes all `pg_auth_members` role memberships and remaining schema/table/sequence/function grants for `erp_inventory_writer` and `erp_ledger_writer`, and drops both roles while leaving all legacy rows intact.
4. All legacy endpoints, storefront, and existing admin dashboard continue operating normally.

### Scenario C: Issue Found After Live Wholesale Transactions Exist
- **Never** drop financial tables (`invoices`, `payments`, `customer_ledger_transactions`, `returns`, `stock_movements`, `cash_register_entries`).
- If an RPC bug occurs: deploy a patched `CREATE OR REPLACE FUNCTION` forward-fix migration (`004_patch_*.sql`) without dropping tables.
- If a balance mismatch ever occurred due to an unexpected path: run `SELECT public.reconcile_customer_balance(actor_uid, customer_id)` — it recomputes cached balances directly from the immutable `customer_ledger_transactions` truth table and records the event in `audit_logs`.
- If an invoice was issued in error before delivery: call `cancel_confirmed_invoice_atomic` (restores stock + posts `invoice_cancel_credit`, preserving the immutable invoice audit record).
- If an emergency requires full system revert after live invoices: take a logical export of `customers`, `invoices`, `payments`, `customer_ledger_transactions`, `stock_movements`, and `driver_cash_handovers` first, then restore the pre-migration PITR snapshot or maintain read-only archival tables.
