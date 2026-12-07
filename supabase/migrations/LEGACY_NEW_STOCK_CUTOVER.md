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
