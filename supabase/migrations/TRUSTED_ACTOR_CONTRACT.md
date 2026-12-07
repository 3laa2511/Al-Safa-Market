# Backend Trusted-Actor Identity Contract (Mandatory for All Future ERP Handlers)

## 1. Core Security Invariant
Every Phase 2 wholesale PostgreSQL `SECURITY DEFINER` RPC takes `p_actor_uid uuid` and validates it against `public.admin_users` (`status = 'active'` and role membership).  
Because RPCs execute via the backend `SUPABASE_SERVICE_ROLE_KEY`, **the database layer relies on the Node/Vercel API handler to pass the cryptographically verified user UID and NEVER an unverified client-supplied value.**

This contract defines mandatory rules enforced by `server/erpTrustedActor.ts` across all future `/api/erp/*` and `server/handlers/erp*` routes.

---

## 2. Mandatory Handler Rules

### Rule 1 — Exclusive Session Derivation from Verified Supabase JWT
- Every ERP handler MUST extract the access token strictly from the `Authorization: Bearer <jwt>` header.
- Verify the JWT on the server using `supabaseAdmin.auth.getUser(token)` (via `verifyAdminRequest` / `verifyTrustedErpActor`).
- **Reject immediately** (`401` / `403`) on:
  - Missing `Authorization` header or non-Bearer scheme
  - Empty, malformed, invalid, or expired JWTs
  - Unverified email (`email_confirmed_at` / `confirmed_at` absent)
  - Banned (`banned_until > now`), disabled, or revoked accounts (`admin_users.status <> 'active'`)
  - Missing `admin_users` record (except primary owner bootstrap pin)
  - Role not permitted for the requested ERP operation

### Rule 2 — Zero Trust of Client Identity Fields
- Handlers MUST **never** read `actor_uid`, `actorUid`, `p_actor_uid`, `userId`, `uid`, `role`, `actorRole`, `email`, or `approvedByUid` from:
  - `req.body`
  - `req.query`
  - Untrusted headers (`x-actor-uid`, `x-user-id`, `x-user-role`, `x-role`, `x-driver-id`, `x-approved-by`)
- `assertNoForgedIdentityInputs(req)` explicitly **rejects (`403 FORGED_ACTOR_IDENTITY_REJECTED`)** any request containing forged identity fields or untrusted identity headers.
- `bindTrustedRpcActor(actor, payload)` constructs the PostgreSQL `.rpc(...)` argument object explicitly by field whitelist and **unconditionally injects `p_actor_uid: actor.uid`** from the verified JWT session. Never spread `...req.body` into `.rpc()`.

### Rule 3 — Strict 1:1 Driver Profile Binding
- When `actor.role === 'DRIVER'`:
  - Call `resolveTrustedDriverProfile(actor, driverLookup)`.
  - Query `public.drivers` where `user_uid = actor.uid` and `is_active = true`.
  - Reject with `403 DRIVER_PROFILE_NOT_LINKED` if `0` active profiles match.
  - Reject with `409 AMBIGUOUS_DRIVER_PROFILE` if `> 1` profiles match.
  - Reject with `403 FORBIDDEN_OTHER_DRIVER_IMPERSONATION` if the request supplies any `driverId`/`driver_id` not matching the session driver's own `driver.id`.
  - Pass ONLY the verified driver's `driver.id` into `submit_driver_cash_handover_atomic` and verify delivery ownership inside `update_delivery_status_atomic`.

### Rule 4 — No Service-Role Credentials in Frontend Code
- `SUPABASE_SERVICE_ROLE_KEY` must exist **only** in server-side runtime (`server/` and `/api/`), never prefixed with `VITE_` and never imported or embedded under `src/`.
- Frontend communicates with `/api/*` using the user's Supabase Auth JWT (`Bearer <access_token>`).

---

## 3. Standard ERP Handler Pattern (Required Template)

```ts
const actor = await verifyTrustedErpActor(req, {
  allowedRoles: ['OWNER', 'MANAGER', 'SALES_EMPLOYEE'],
});
// Automatically rejects forged actor_uid / role / x-actor-uid headers

const rpcParams = bindTrustedRpcActor(actor, {
  p_customer_id: validatedBody.customerId,
  p_items: validatedBody.items,
  // ...whitelisted domain fields only; never ...req.body
});
```
