# Al Safa Market — Security Specification, Architecture & Safe Blaze Deployment Plan

## 1. Current Project Preservation Status
- **Firebase Project ID**: `euphoric-practice-x98sv`
- **Firestore Database ID**: `ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259`
- **Storage Bucket**: `euphoric-practice-x98sv.firebasestorage.app`
- **Primary Owner**: `Alaa.moagaza2016@gmail.com`
- **Production Rules File (`/firestore.rules`)**: **Preserved untouched** so live operations continue without interruption on the current project tier.
- **Compatibility Mode**: Client defaults (`VITE_EXTENDED_FIRESTORE_SCHEMA=false`, `VITE_ENABLE_CLOUD_FUNCTIONS=false`) keep public checkout using legacy `createPublicOrder()` and restrict admin writes on `storeSettings`, `categories`, and `products` strictly to fields allowed by existing `/firestore.rules`.

---

## 2. Production Security Architecture (Post-Blaze Package)
1. **Authoritative Server-Side Order Pricing (`/functions/src/orders.ts` + `/functions/src/pricing.ts`)**:
   - `submitOrder` runs inside a Firestore transaction, reads `storeSettings/main`, `products`, and active `promotions` directly from Firestore, calculates item prices, free-delivery thresholds, and totals in integer piasters (ignoring client prices), checks/decrements `stockQuantity` when `trackStock == true`, and enforces idempotency via `orderIdempotency/{key}` (with stable cart-scoped retry keys in `CheckoutModal.tsx`).
   - `/firestore.rules.upgraded` locks direct client writes on `/orders` (`allow create: if false`).
2. **One-Time UID-Bound Owner Lock & Server-Enforced RBAC (`/functions/src/rbac.ts` + `/functions/src/rbacLogic.ts`)**:
   - `bootstrapOwner` verifies the existing Firebase Auth user record (`email_verified === true`, primary owner email, `!disabled`, `google.com` provider) and atomically creates `storeMeta/ownerLock` (`tx.create`, strictly one-time — subsequent calls reject with `already-exists`).
   - `isLockedPrimaryOwner()` and `firestore.rules.upgraded` `isPrimaryOwner()` both **fail closed** if `storeMeta/ownerLock` does not exist or its `primaryOwnerUid` does not match `request.auth.uid`. Email alone never grants owner access.
   - `inviteAdmin`, `acceptAdminInvitation`, `updateAdminRole`, and `revokeAdminAccess` enforce 7-day invitation expiration, strict 10-key permission sanitization (`manageAdmins: false` for non-owners), self-lock protection, primary owner protection, and refresh-token revocation.
   - `/adminUsers`, `/adminInvitations`, `/auditLogs`, and `/storeMeta` forbid all client SDK writes (`allow write: if false`).
3. **Firebase Storage Security & Token Revocation Limitation (`/storage.rules`)**:
   - Public read on catalog and branding folders (`products/**`, `categories/**`, `promotions/**`, `store/**`).
   - Verified admin token with folder-specific permission (`manageProducts`, `manageCategories`, `managePromotions`, `manageHomepage`, `manageAppearance`, `manageStoreSettings`) required for `create` (immutable timestamped paths — `update` disallowed to prevent in-place overwrite of live images) and `delete`; max file size `5 MB`; restricted to `image/(jpeg|jpg|png|webp)`.
   - **Known Storage Revocation Window**: Storage Rules cannot query Firestore `/adminUsers/{uid}` and validate `request.auth.token` statelessly. When an admin is revoked, refresh tokens are invalidated immediately (`revokeRefreshTokens`), preventing new ID tokens, **but already-minted ID tokens remain valid in Storage Rules until JWT expiration (up to 60 minutes)**. Full elimination of that window requires routing Storage writes/deletes through signed-URL / delete Cloud Functions that check live `/adminUsers/{uid}`.
4. **Firebase App Check (`/src/firebase/appCheck.ts`)**:
   - Dynamically initialized with `ReCaptchaV3Provider` when `VITE_FIREBASE_APPCHECK_SITE_KEY` is configured.

---

## 3. Compatibility Matrix (Frontend × Rules × Cloud Functions)

| Component State | Legacy `/firestore.rules` | Upgraded `/firestore.rules.upgraded` |
|---|---|---|
| **Legacy Frontend** (`VITE_ENABLE_CLOUD_FUNCTIONS=false`, `VITE_EXTENDED_FIRESTORE_SCHEMA=false`) + Functions Not Deployed | **Compatible** (Current live production state) | **OUTAGE**: `createPublicOrder()` is denied (`allow create: if false`) |
| **Legacy Frontend** + Functions Deployed | **Compatible** (Functions unused; legacy checkout works) | **OUTAGE**: Old browser bundles still call `createPublicOrder()` and get `PERMISSION_DENIED` |
| **Upgraded Frontend** (`VITE_ENABLE_CLOUD_FUNCTIONS=true`, `VITE_EXTENDED_FIRESTORE_SCHEMA=true`) + Functions Not Deployed | **OUTAGE**: `submitOrder` returns `not-found`; extended admin writes fail | **OUTAGE**: `submitOrder` returns `not-found` |
| **Upgraded Frontend** + Functions Deployed + Owner Bootstrapped | **Checkout Works** (`submitOrder` uses Admin SDK); `promotions` read denied silently (demo fallback); extended admin writes & `adminUsers`/`auditLogs` fail until rules deploy | **Fully Compatible** (Target production state) |

---

## 4. Corrected Zero-Outage Deployment Dependency & Sequence

```
[1. Backup & Verify Restore]
        │
        ▼
[2. Verify Blaze Billing & Enable GCP/Firebase APIs]
        │
        ▼
[3. Install, Build & Test functions/ + Run 19 Emulator Rules Tests]
        │
        ▼
[4. Deploy Cloud Functions ONLY]  <-- Legacy Frontend + Legacy Rules stay 100% live
        │
        ▼
[5. One-Time Owner Bootstrap (bootstrapOwner) + Verify storeMeta/ownerLock]
        │
        ▼
[6. Smoke-Test Deployed Callables (submitOrder pricing + idempotency)]
        │
        ▼
[7. Build & Prepare Upgraded Frontend Bundle (VITE_ENABLE_CLOUD_FUNCTIONS=true)]
        │
        ▼
[8. Pause Admin Dashboard Edits -> Deploy Upgraded Frontend FIRST]
        │   (Checkout switches to Admin-SDK submitOrder immediately with 0 checkout gap)
        ▼
[9. Immediately Deploy firestore.rules.upgraded & storage.rules]
        │   (Locks direct /orders client writes & opens promotions/adminUsers/auditLogs)
        ▼
[10. Controlled End-to-End Verification & Monitor Cached Clients]
```

**Why rules MUST NOT be deployed before Cloud Functions and the Upgraded Frontend**:
- Deploying `firestore.rules.upgraded` before `submitOrder` and the upgraded frontend causes immediate `PERMISSION_DENIED` on customer checkout because `allow create: if false` blocks legacy `createPublicOrder()`.
- Deploying Cloud Functions first -> bootstrapping `storeMeta/ownerLock` -> testing `submitOrder` -> deploying the Upgraded Frontend (`VITE_ENABLE_CLOUD_FUNCTIONS=true`) -> immediately deploying `firestore.rules.upgraded` + `storage.rules` keeps customer checkout continuous (note: any customer who opened the old bundle right before Step 8 only needs a page reload after Step 9 if they hold a stale cached SPA).

---

## 5. Controlled Owner Bootstrap & Recovery Procedure
1. Ensure `Alaa.moagaza2016@gmail.com` already exists in Firebase Authentication (`euphoric-practice-x98sv`) with Google Sign-In (`google.com`), `emailVerified: true`, and `disabled: false`.
2. Deploy `functions/` (Step 4) while `/firestore.rules` is still legacy.
3. Have the owner sign in via Google Sign-In on `/admin` and invoke `bootstrapOwner` once (either via a temporary authenticated admin console trigger / `httpsCallable(getFunctions(app), 'bootstrapOwner')({})`).
4. Verify in Firestore (`ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259`):
   - `storeMeta/ownerLock` exists with `primaryOwnerUid === <actual Google Auth UID>` and `primaryOwnerEmail === 'alaa.moagaza2016@gmail.com'`.
   - `adminUsers/<uid>` exists with `role: 'OWNER'`, `status: 'active'`.
   - Calling `bootstrapOwner` a second time fails with `already-exists` (`ALREADY_INITIALIZED`).
5. **Owner Access Recovery (If Auth UID Changes or Claims Desync)**:
   - Never reopen `bootstrapOwner` or weaken `ownerLock`.
   - If the same UID merely lost claims: the pinned owner signs in and invokes `acceptAdminInvitation` (which re-stamps `OWNER` claims only if `ownerLock.primaryOwnerUid === caller.uid`).
   - If the Auth UID itself changed (account deleted/recreated): an operator with GCP Project Owner / `roles/datastore.owner` + `roles/firebaseauth.admin` verifies the owner out-of-band, inspects the new UID in Firebase Auth, updates `storeMeta/ownerLock.primaryOwnerUid` and `adminUsers/{newUid}` via an authenticated Admin SDK script, revokes/deletes the old `adminUsers/{oldUid}` doc, and sets `OWNER` custom claims on `{newUid}`.

---

## 6. Backup & Non-Production Restore Verification Procedure
1. **Check Firestore Region & Provision Matching Backup Bucket**:
   ```bash
   gcloud firestore databases describe \
     --database="ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259" \
     --project=euphoric-practice-x98sv \
     --format="value(locationId)"

   gcloud storage buckets describe gs://euphoric-practice-x98sv-backups || \
     gcloud storage buckets create gs://euphoric-practice-x98sv-backups \
       --project=euphoric-practice-x98sv \
       --location=<EXACT_FIRESTORE_LOCATION_ID> \
       --uniform-bucket-level-access
   ```
   - Ensure operator has `roles/datastore.importExportAdmin` + `roles/storage.admin` and the Firestore service agent (`service-<PROJECT_NUMBER>@gcp-sa-firestore.iam.gserviceaccount.com`) has `roles/storage.objectAdmin` on `gs://euphoric-practice-x98sv-backups`.
2. **Export Named Firestore Database, Storage Bucket & Auth Users**:
   ```bash
   gcloud firestore export gs://euphoric-practice-x98sv-backups/firestore-pre-upgrade-$(date +%F) \
     --database="ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259" \
     --project=euphoric-practice-x98sv

   gcloud storage rsync -r \
     gs://euphoric-practice-x98sv.firebasestorage.app \
     gs://euphoric-practice-x98sv-backups/storage-pre-upgrade-$(date +%F)

   firebase auth:export /secure-vault/auth-backup-$(date +%F).json \
     --format=json \
     --project=euphoric-practice-x98sv
   chmod 600 /secure-vault/auth-backup-$(date +%F).json
   ```
   *(Never store Auth exports inside the repository directory.)*
3. **Non-Production Restore Validation (Before Upgrade)**:
   - Verify manifest integrity: `gcloud storage ls gs://euphoric-practice-x98sv-backups/firestore-pre-upgrade-$(date +%F)/` (confirm `.overall_export_metadata` and collection output folders exist).
   - Restore the export into an **isolated sandbox Firebase project / temporary non-production database** (NEVER into `ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259`):
     ```bash
     gcloud firestore import gs://euphoric-practice-x98sv-backups/firestore-pre-upgrade-$(date +%F) \
       --database="<SANDBOX_DATABASE_ID>" \
       --project="<SANDBOX_PROJECT_ID>"
     ```
   - Query `storeSettings/main`, `categories`, `products`, and `orders` counts in the sandbox database to confirm 100% readable recovery, then delete the sandbox database.

---

## 7. Rollback Matrix

| Scenario | Active After Failure | What Must Roll Back | Safe Recovery Action | Customer Data / Orders Risk | Manual Action Needed |
|---|---|---|---|---|---|
| **A. Cloud Functions deploy fails** | Legacy Frontend + Legacy `/firestore.rules` | None (if partial CF deploy, delete partial functions if needed) | Fix build/IAM/API issue and re-run `firebase deploy --only functions`; do NOT deploy rules or new frontend | **None** — live checkout unaffected | Yes (developer fixes & retries CF deploy) |
| **B. Owner bootstrap fails** | Functions deployed; Legacy Frontend + Legacy Rules | None | Verify `Alaa.moagaza2016@gmail.com` Auth record (`google.com`, `email_verified: true`), fix any rule/IAM blocker, re-run `bootstrapOwner` before deploying `firestore.rules.upgraded` | **None** — legacy storefront stays untouched | Yes (owner sign-in / Auth inspection) |
| **C. Firestore Rules deploy fails** | Upgraded Frontend + Functions deployed + Legacy `/firestore.rules` | Upgraded Frontend (if admin extended features are broken during delay) | Checkout (`submitOrder`) still works via Admin SDK! Either fix rules syntax/database ID and retry `firebase deploy --only firestore:rules`, or roll frontend flags back to `false` and redeploy frontend | **Low** — orders via `submitOrder` still persist; pause admin edits until rules succeed | Yes |
| **D. Storage Rules deploy fails** | Upgraded Frontend + Functions + `firestore.rules.upgraded` | None for checkout; admin image uploads may hit old Storage rules | Keep `firestore.rules.upgraded` & frontend live; verify Storage bucket initialized in Console and retry `firebase deploy --only storage` | **None** for orders; only new admin image uploads affected | Yes |
| **E. Frontend deploy fails** | Cloud Functions + Legacy `/firestore.rules` (if Step 8 ran before Step 9) | Keep Legacy `/firestore.rules`! Do NOT deploy `firestore.rules.upgraded` | Legacy storefront continues working on legacy rules while frontend build/hosting issue is fixed | **None** if rules were not yet switched | Yes |
| **F. `submitOrder` fails after `firestore.rules.upgraded` is active** | `firestore.rules.upgraded` + Upgraded Frontend (`VITE_ENABLE_CLOUD_FUNCTIONS=true`) | **BOTH** Frontend (`VITE_ENABLE_CLOUD_FUNCTIONS=false`, `VITE_EXTENDED_FIRESTORE_SCHEMA=false`) **AND** `/firestore.rules` (legacy) **in reverse order** | 1) Immediately deploy Legacy `/firestore.rules` ONLY AFTER / TOGETHER WITH rolling back Frontend to `VITE_ENABLE_CLOUD_FUNCTIONS=false`? **Wait**: Restore Legacy `/firestore.rules` FIRST (allows both direct writes AND Admin SDK!), THEN roll Frontend back to legacy bundle (`VITE_ENABLE_CLOUD_FUNCTIONS=false`). Never roll Frontend to `false` while `firestore.rules.upgraded` (`allow create: if false`) is active! | **High during failure** (blocked checkout until rollback completes); existing orders in Firestore remain intact | Yes (urgent paired rollback) |
| **G. Admin revocation behaves incorrectly** | Full upgraded stack | Individual `adminUsers/{uid}` / claims via `revokeAdminAccess` or Admin SDK | Run `revokeAdminAccess`, verify `/adminUsers/{uid}.status == 'revoked'`, clear claims + `revokeRefreshTokens(uid)`. Remember Storage rules honor existing ID tokens up to 60 min; revoke/disable Auth user in Firebase Auth Console for immediate session kill | **Low** — Firestore & `updateOrderStatus` block immediately; Auth disable stops re-auth | Yes (admin console / `revokeAdminAccess`) |

---

## 8. Data Invariants & Adversarial Rules Suite (`/firestore.rules.test.ts`)
- 19 adversarial test cases in `/firestore.rules.test.ts` cover default deny, email verification, direct order lock, RBAC permission boundaries, revoked admin immediate denial, `storeMeta/ownerLock` UID pinning, missing `ownerLock` denial, and promotion discount `<= 95%` caps.
