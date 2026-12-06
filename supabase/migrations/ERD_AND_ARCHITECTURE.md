# Wholesale Distribution ERP — Revised Database ERD, Currency Boundary, RBAC Matrix & API Architecture

## 1. Revised Entity-Relationship Diagram (ERD)

```
+-----------------------+         +------------------------+         +-----------------------------+
|    store_settings     |         |       categories       |         |          products           |
|-----------------------|         |------------------------|         |-----------------------------|
| PK id ('main')        |         | PK id                  | 1 --- * | PK id                       |
| business_name_ar/en   |         | name, name_ar, name_en |         | FK category_id              |
| max_sales_discount_bps|         +------------------------+         | sku, barcode, base_unit     |
| default_tax_rate_bps  |                                            | purchase_cost_piasters      |
| allow_negative_stock  |                                            | wholesale_price_piasters    |
+-----------------------+                                            | base_stock_quantity         |
                                                                     | min_stock_alert             |
                                                                     +--------------+--------------+
                                                                                    | 1
                                                                                    |
                 +----------------------------------+-------------------------------+--------------------------+
                 | *                                | *                                                        | *
   +-------------v------------+      +--------------v-------------+                            +-------------v------------+
   |      product_units       |      |     stock_movements        |                            |    stock_purchase_items  |
   |--------------------------|      | (IMMUTABLE APPEND-ONLY)    |                            |--------------------------|
   | PK id                    |      |----------------------------|                            | PK id                    |
   | FK product_id            |      | PK id                      |                            | FK purchase_id           |
   | unit_name                |      | FK product_id              |                            | FK product_id, unit_id   |
   | conversion_factor (>=1)  |      | movement_type              |                            | quantity, base_quantity  |
   | selling_price_piasters   |      | quantity_delta             |                            | unit_cost_piasters       |
   | is_default               |      | previous/new_base_qty      |                            +-------------+------------+
   +-------------+------------+      | reference_type/id          |                                          | *
                 |                   +----------------------------+                            +-------------v------------+
                 | *                                                                           |     stock_purchases      |
   +-------------v------------+                                                                +--------------------------+
   |     customer_prices      |
   |--------------------------|      +----------------------------+         +-----------------------------+
   | PK id                    |      |         customers          | 1 --- * | customer_ledger_transactions|
   | FK customer_id           |----->|----------------------------|         | (IMMUTABLE TRUTH SOURCE)    |
   | FK product_id, unit_id   |      | PK id, customer_code       |         |-----------------------------|
   | custom_price_piasters    |      | shop_name, phone, tax_num  |         | PK id, FK customer_id       |
   +--------------------------+      | credit_limit_piasters      |         | entry_type                  |
                                     | payment_terms_days         |         | debit_piasters              |
                                     | opening_balance_piasters   |         | credit_piasters             |
                                     | cached_balance_piasters*   |         | reference_type/id           |
                                     +----+-------------+---------+         | idempotency_key (UNIQUE)    |
                                          | 1           | 1                 +-----------------------------+
                         +----------------+             +-----------------------+
                         | *                                                    | *
           +-------------v------------+                           +-------------v------------+
           |       sales_orders       |                           |         invoices         |
           |--------------------------| 1 ---- 0..1 ------------->|--------------------------|
           | PK id, order_number      |                           | PK id, invoice_number    |
           | FK customer_id           |                           | FK customer_id           |
           | status (draft..confirmed)|                           | status, delivery_status  |
           +-------------+------------+                           | subtotal/discount/tax    |
                         | *                                      | total/paid/returned/rem  |
           +-------------v------------+                           | credit/disc/stock flags  |
           |     sales_order_items    |                           | idempotency_key (UNIQUE) |
           +--------------------------+                           +----+--------+-------+----+
                                                                       | 1      | 1     | 1
               +-------------------------------------------------------+        |       +-----------------------+
               | *                                                              | *                             | 0..1
 +-------------v------------+      +----------------------------+ +-------------v------------+      +-----------v--------------+
 |      invoice_items       |      |          payments          | |         returns          |      |        deliveries        |
 |--------------------------|      | (IMMUTABLE)                | | (IMMUTABLE)              |      |--------------------------|
 | PK id, FK invoice_id     |      |----------------------------| |--------------------------|      | PK id, delivery_number   |
 | FK product_id, unit_id   |      | PK id, payment_number      | | PK id, return_number     |      | FK invoice_id (UNIQUE)   |
 | conversion_factor        |      | FK customer_id, invoice_id | | FK invoice_id            |      | FK driver_id             |
 | quantity, base_quantity  |      | amount_piasters            | | return_type, refund_mode |      | status                   |
 | returned_base_quantity   |      | payment_method, source_type| | total_return_piasters    |      | amount_to_collect        |
 | unit_price_piasters      |      +----------------------------+ +-------------+------------+      | collected_by_driver      |
 | cost_price_snapshot      |                                                   | *                 | reconciled_by_accountant |
 +-------------+------------+                                     +-------------v------------+      +-----------+--------------+
               |                                                  |       return_items       |                  | *
               |                                                  |--------------------------|      +-----------v--------------+
               |                                                  | FK return_id, inv_item   |      |         drivers          |
               |                                                  | is_damaged, restore_stock|      |--------------------------|
               |                                                  +--------------------------+      | PK id, user_uid (UNIQUE) |
               |                                                                                    | held_cash_piasters       |
               |                                                                                    +-----------+--------------+
               |                                                                                                | 1
 +-------------v------------+      +----------------------------+                                   +-----------v--------------+
 |   cash_register_entries  |      |   cash_register_closings   |                                   |   driver_cash_handovers  |
 | (IMMUTABLE COMPANY CASH) |      |----------------------------|                                   |--------------------------|
 |--------------------------|      | closing_date (UNIQUE)      |                                   | PK id, handover_number   |
 | PK id, entry_type        |      | expected/counted/variance  |                                   | FK driver_id, delivery_id|
 | direction (in/out)       |      +----------------------------+                                   | handed_over_piasters     |
 | amount_piasters          |                                                                       | reconciled_piasters      |
 +--------------------------+                                                                       | status, variance_piasters|
                                                                                                    +--------------------------+
```
*(All mutations write an entry to `audit_logs` within the same PostgreSQL transaction.)*

---

## 2. Currency Conversion Boundary & Overflow Rules

1. **Database & Server Domain (`BIGINT` Piasters)**:
   - Every stored monetary column uses integer piasters (`1 EGP = 100 piasters`).
   - Positive-only bounds: `0 .. 100,000,000,000` piasters (`1,000,000,000 EGP`).
   - Signed ledger/balance bounds: `-100,000,000,000 .. +100,000,000,000` piasters.
   - Tax rates and discounts use integer basis points (`bps`, `0 .. 10,000`, where `1% = 100 bps`, `14% VAT = 1,400 bps`).
   - Half-up integer percentage calculation: `floor((amount_piasters * bps + 5000) / 10000)`.
2. **Conversion Boundary (UI <-> API <-> PostgreSQL)**:
   - **UI Display**: Converts database `piasters` -> formatted EGP string via `piastersToEgpString(piasters)` (`12550 -> "125.50"`).
   - **UI Input -> API**: Parses user decimal input strictly using string decimal normalization (`parseEgpToPiasters("125.50") -> 12550`, rejecting >2 decimal places, `NaN`, or out-of-range values).
   - **Server/RPC**: Never trusts client-submitted totals, unit prices, or cost snapshots. Unit conversion (`quantity * conversion_factor = base_quantity`) and custom customer prices are resolved inside `confirm_invoice_atomic` on PostgreSQL.

---

## 3. Driver Cash Reconciliation State Separation

| Concept | Storage Field | Changes Company Cash? | Description |
|---|---|---|---|
| **Due from Customer** | `deliveries.amount_to_collect_piasters` | No | Remaining unpaid invoice balance at dispatch |
| **Collected by Driver** | `deliveries.collected_by_driver_piasters` | **No** | Driver records cash collected on delivery; increments `drivers.held_cash_piasters` |
| **Held by Driver** | `drivers.held_cash_piasters` | **No** | Physical cash currently in the driver's custody (`collected - handed_over`) |
| **Handed Over to Company** | `driver_cash_handovers.handed_over_piasters` | **No** (Pending) | Driver hands cash over (`pending_reconciliation`); clears `drivers.held_cash_piasters` |
| **Reconciled by Accountant** | `driver_cash_handovers.reconciled_piasters` | **YES** | Accountant verifies count -> creates `cash_register_entries` (`in`), `payments`, `payment_credit` ledger entry, and reduces `invoices.remaining_piasters` |

---

## 4. RBAC Role & Permission Matrix

| Capability | OWNER | MANAGER | SALES_EMPLOYEE | WAREHOUSE_EMPLOYEE | ACCOUNTANT | DRIVER |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Executive Dashboard & P&L Reports | Yes | Yes | Own/Basic | Inventory Only | Full Financial | No |
| Manage Products & Multi-Units | Yes | Yes | Read | Read + Stock | Read | No |
| Receive Supplier Purchases & Adjust Stock | Yes | Yes | No | Yes | Read | No |
| Override Negative Stock | Yes | Yes (reason) | No | **No** | No | No |
| Create Customers & Edit Credit Limits | Yes | Credit Limit | Create (`0` open bal) | No | Yes | No |
| Create Sales Orders & Confirm Invoices | Yes | Yes | Yes | No | Yes | No |
| Approve Credit Limit Override | Yes | Yes (reason) | **No** | No | Yes (reason) | No |
| Approve Exceptional Discount (`> max_bps`) | Yes | Yes (reason) | **No** | No | No | No |
| Cancel Confirmed Invoice / Process Returns | Yes | Yes | No | Restock Return Only | Yes | No |
| Record Payments / Expenses / Close Cash | Yes | Yes | Upfront/Office Pay | No | Yes | No |
| Assign Deliveries | Yes | Yes | Yes | Yes | Read | No |
| Update Own Assigned Deliveries & Handover | Yes | Yes | No | Dispatch/Status | Reconcile | **Own Only** |
| Reconcile Driver Handovers | Yes | Yes | No | No | **Yes** | **No** |
| Manage Team, Roles & Business Settings | Yes | View/Ops | No | No | No | No |

---

## 5. Vercel Hobby Serverless Function Limit Verification (<= 12 Functions)

Current `api/` entry file inventory verified: **12 files** (exactly at Vercel Hobby 12-function limit):
1. `api/health.ts`
2. `api/store/public.ts`
3. `api/orders/submit.ts`
4. `api/orders/track.ts`
5. `api/orders/notify.ts`
6. `api/email/status.ts`
7. `api/email/test.ts`
8. `api/admin/session.ts`
9. `api/admin/catalog.ts`
10. `api/admin/orders.ts`
11. `api/admin/storage.ts`
12. `api/admin/team.ts`

### Phase 3+ Consolidation Target (`<= 10` Serverless Entry Files)
When Phase 3 activates the wholesale UI and ERP routes, we will **never exceed 12 `/api/*.ts` entry files**:
- Retire obsolete consumer-only endpoints (`api/orders/submit.ts`, `api/orders/track.ts`, `api/orders/notify.ts`, `api/store/public.ts`) only after Phase 3 UI cutover confirms they are unused.
- Route new ERP domains through consolidated resource routers matching the existing `server/handlers/*` pattern:
  1. `api/health.ts` (health & business identity bootstrap)
  2. `api/admin/session.ts` (auth, session, settings)
  3. `api/admin/team.ts` (staff, roles, audit logs)
  4. `api/admin/catalog.ts` (products, units, categories, inventory purchases & adjustments)
  5. `api/admin/storage.ts` (product & branding image uploads)
  6. `api/erp/customers.ts` (customers, custom prices, sub-ledger, payments, adjustments)
  7. `api/erp/sales.ts` (sales orders, invoices, cancellations, returns)
  8. `api/erp/logistics.ts` (drivers, deliveries, cash handovers & reconciliation)
  9. `api/erp/finance.ts` (executive KPIs, expenses, cash register, closings, reports)
  10. `api/email/status.ts` (or combined `api/email.ts`)
Total after cutover: **9–10 serverless functions**, comfortably below Vercel Hobby's 12-function limit.
