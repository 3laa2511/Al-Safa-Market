# Wholesale ERP Phase 2 Deployment Runbook

> **Safety Warning**: Never apply these migrations directly against production before rehearsing on an isolated staging/disposable PostgreSQL 15+ database and capturing a pre-migration PITR checkpoint / logical `pg_dump`.

## 1. Sequential Migration Order

Apply migrations in strict numeric order:
1. `001_wholesale_foundation.sql`
2. `002_wholesale_rpcs.sql`
3. `003_wholesale_rls_and_grants.sql`
4. `004_phase2_review_corrections.sql`
5. `005_phase2_financial_security_remediation.sql`
6. `006_phase2_remaining_privilege_hardening.sql`

All wholesale objects remain additive and `store_settings.inventory_write_owner` remains `'legacy_storefront'` until an explicit, separate inventory cutover decision is executed via `cutover_legacy_to_wholesale_inventory_atomic`.

## 2. Reload PostgREST Schema Cache Immediately After Migration

Migrations `005` and `006` introduce new `SECURITY DEFINER` RPCs (`write_audit_log_atomic`, `create_sales_order_atomic`, `update_customer_credit_terms_atomic`, `upsert_driver_atomic`, `upsert_customer_price_atomic`, `upsert_product_unit_atomic`, etc.) and revoke direct `INSERT`/`UPDATE`/`DELETE` privileges on `audit_logs`, `sales_orders`, `sales_order_items`, `customer_prices`, `product_units`, etc.

If PostgREST holds a stale schema cache after `005`/`006` is applied, RPC calls can return `PGRST202` ("Could not find the function ... in the schema cache"). Immediately after applying `005` / `006`, run:

```sql
NOTIFY pgrst, 'reload schema';
```

## 3. Audit Log Failure & Legacy Fallback Policy (`ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK`)

`server/supabaseAdmin.ts` (`writeAuditLog`) fails closed by default (`critical = true`, `allowLegacyPre005Fallback = false`):
- If `write_audit_log_atomic` returns `PGRST202` (stale PostgREST schema cache), `writeAuditLog` throws `503 AUDIT_SCHEMA_CACHE_STALE` without falling back to direct `audit_logs` `INSERT`.
- For any other error (`42883`, `42501`, `P0001`, network failure), `writeAuditLog` throws `500 AUDIT_LOG_FAILED`.
- Only set `ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK=true` temporarily during a staggered rollout when the application server is deployed **before** Migration `005` has been applied to a pre-005 database. Remove `ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK` (or set it to `false`) immediately once `005` and `006` are applied and PostgREST schema cache is reloaded.

## 4. Rollback Procedure (Pre-Live Wholesale Data Only)

If an issue is discovered after applying `001`..`006` and **before** any live `invoices`, `payments`, or `customer_ledger_transactions` exist:
1. Run `999_rollback_wholesale_additive.sql`.
2. Run `NOTIFY pgrst, 'reload schema';`.
3. Verify all legacy tables (`store_settings`, `categories`, `products`, `promotions`, `coupons`, `orders`, `store_meta`, `admin_users`, `admin_invitations`, `audit_logs`) remain intact.
