# Architecture & Security Summary — Al Safa Market (Vercel + Supabase)

**Stack**: React + Vite + Tailwind CSS · Vercel Serverless Functions (`/api/*`) + Express local bridge (`server.ts`) · Supabase (PostgreSQL + Auth + Storage + Realtime)

---

## Safeguards Implemented

| Area | Files | Protection |
|---|---|---|
| **Server-Authoritative Order Pricing & Atomic Stock** | `server/pricing.ts`, `server/handlers/orderSubmitHandler.ts`, `supabase/schema.sql` (`submit_order_atomic`) | Client-supplied totals are ignored. Prices, sale prices, scheduled promotions, coupon discounts (`evaluateServerCoupon`), delivery fees, free-delivery thresholds, and minimum-order checks run on the server using integer piasters. Stock decrement (`FOR UPDATE`), `used_count` atomic coupon increment (`COUPON_UNAVAILABLE`), and `idempotency_key` deduplication execute atomically inside PostgreSQL `submit_order_atomic`. |
| **Zero-PII Customer Order Tracking** | `server/handlers/orderTrackHandler.ts`, `api/orders/track.ts`, `src/utils/orderHistory.ts`, `src/components/OrderTrackingModal.tsx` | Matches both `SF-YYMMDD-NNNN` order number and normalized Egyptian mobile (`01[0125]`), enforces 15 req/min per-IP sliding-window rate limiting, and projects strictly non-PII status/summary fields (stripping customer name, phone, street address, landmark, and internal actor metadata). |
| **CSV Formula-Injection Protection** | `src/utils/csvExport.ts` | Exports Orders and Products with `\uFEFF` UTF-8 BOM + CRLF line endings for clean Excel Arabic rendering and prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (including after leading whitespace) with a single quote to neutralize spreadsheet formula execution. |
| **Strict Fail-Closed Row-Level Security** | `supabase/schema.sql` | Public `anon`/`authenticated` clients can only `SELECT` non-sensitive store catalog data (`store_settings`, active `categories`, active `products`, active `promotions`). `orders`, `coupons`, `admin_users`, `admin_invitations`, `store_meta`, and `audit_logs` have RLS enabled with zero direct client policies; all privileged reads/writes and coupon lookups run through verified `/api/*` endpoints using `SUPABASE_SERVICE_ROLE_KEY`. |
| **One-Time Primary Owner Pinning & Live RBAC** | `server/authMiddleware.ts`, `server/rbacLogic.ts`, `server/handlers/adminTeamHandler.ts` | Verified primary owner (`ADMIN_PRIMARY_OWNER_EMAIL` = `Alaa.moagaza2016@gmail.com`) is atomically pinned in `store_meta.owner_lock` on first verified login (`uid` match enforced thereafter). Delegated team invitations expire after 7 days, auto-revoke prior pending invites, strip `manageAdmins` from non-owners, and immediately block `disabled` or `revoked` accounts. |
| **Signed Storage Uploads & Folder Permissions** | `server/handlers/adminStorageHandler.ts`, `src/services/storageService.ts` | Validates admin session + per-folder permission (`products`, `categories`, `promotions`, `banners`, `logo`, `hero`), enforces `image/(jpeg|jpg|png|webp)` <= 5 MB, and issues short-lived signed upload URLs so binary uploads go directly to `store-assets` (avoiding Vercel's 4.5 MB request body ceiling). |
| **Email Notification Abuse Prevention** | `server/orderNotifyGuard.ts`, `server/handlers/orderNotifyHandler.ts` | Validates order number format (`SF-YYMMDD-NNNN`), Egyptian mobile regex, line-item, coupon discount, and total arithmetic, origin/host headers, 15-minute `orderNumber` deduplication, and IP sliding-window rate limits; escapes all customer fields in HTML emails and protects `/api/email/test` behind verified admin auth. |
| **Installable PWA & Graceful Pre-Key Demo Mode** | `vite.config.ts`, `server/handlers/publicStoreHandler.ts`, `src/App.tsx`, `src/components/admin/AdminDashboard.tsx` | Generates Web App Manifest + Workbox service worker excluding `/api/*` from navigation fallback and caching static catalog/images; until Supabase keys are configured, `/api/store/public` serves the 14-item demo catalog and demo `SAFA10`/`WELCOME50` coupon previews cleanly. |

---

## Automated Verification Suites

- `npx tsx --test server/*.test.ts src/utils/*.test.ts`
  - `server/pricing.test.ts` — Integer-piaster pricing, scheduled discounts/promotions, coupon caps/floors/expiry/usage limits, free-delivery thresholds, stock/store-closed rejections.
  - `server/rbacLogic.test.ts` — One-time owner bootstrap, UID pinning, invitation expiry/sanitization, role/revoke safety guards.
  - `server/orderSubmit.e2e.test.ts` — End-to-end `executeOrderSubmit` against an in-memory repository harness (pricing, promo/coupon calculation, atomic `usedCount` increment, stock decrement, idempotency replay, 400/409 validation).
  - `server/orderTrackHandler.test.ts` — Order tracking input validation, IP rate limiter, zero-PII projection, and unconfigured/404 handling.
  - `server/orderNotifyGuard.test.ts` — Arithmetic & coupon discount tampering rejection, IP rate limit, deduplication, origin/preview-host checks.
  - `server/adminStorageHandler.test.ts` — Folder-level media RBAC isolation, path sanitization, and cleanup validation.
  - `src/utils/checkoutFlow.test.ts`, `src/utils/marketLogic.test.ts`, `src/utils/csvExport.test.ts`, & `src/utils/orderHistory.test.ts` — Client checkout submission orchestration, coupon math/error mapping, CSV BOM + formula-injection neutralization, and local receipt storage.
- `npm run lint` (`tsc --noEmit`) & `npm run build` (`vite build`)
- `GET /api/health?check=db` — Live post-deploy endpoint verifying Supabase connection, core tables (`coupons`, `orders`, etc.), and `store-assets` Storage bucket.
