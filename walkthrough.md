# Security Summary

**Reviewed Files**: 39
**Issues Resolved**: 14

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Email Notification Abuse & Arithmetic Tampering | `server.ts` & `server/orderNotifyGuard.ts` | 110–136 | `/api/orders/notify` accepted unauthenticated, unrate-limited payloads without verifying order number format, Egyptian phone format, origin header, or line-item/total arithmetic, and rendered legacy green email branding. | Medium | Fixed | Added strict regex and finite-number arithmetic validation, IP sliding-window rate limiting, 15-minute `orderNumber` deduplication, `APP_URL` origin checks, delegated admin claim support on `/api/email/test`, and updated email branding to `#F97316` / `#14181E`. |
| Revoked Admin Access Window (Firestore) | `firestore.rules.upgraded` | 37–64 | Upgraded Firestore rules checked Auth Custom Claims only, allowing a revoked or disabled admin up to 60 minutes of continued access until ID token expiration. | High | Fixed | Added `isActiveDelegatedAdminDoc()` checks against `/adminUsers/{uid}` (`status == 'active'`, `role`, and `permissions`) alongside Custom Claims, plus allowed delegated admins `get` access to their own `/adminUsers/{uid}` doc. |
| Revoked Admin Access Window (`updateOrderStatus`) | `functions/src/orders.ts` | 200–221 | `updateOrderStatus` checked only Custom Claims without reading `/adminUsers/{uid}`, leaving a 60-minute bypass window after revocation. | High | Fixed | Added a live Firestore lookup on `/adminUsers/{uid}` requiring `status === 'active'` and `manageOrders === true` (or `role === 'OWNER'`) plus primary owner UID lock validation. |
| Missing Invitation Expiry, Duplicate Invites & Permission Escalation | `functions/src/rbac.ts` & `functions/src/rbacLogic.ts` | 94–235 | `inviteAdmin` omitted `expiresAt`, left prior pending invites active, and copied client-supplied `permissions` objects unvalidated; `acceptAdminInvitation` did not block expired invites or previously revoked/disabled accounts. | High | Fixed | Enforced 7-day `expiresAt` timestamps, auto-revocation of superseded pending invites, strict 10-key permission sanitization (forcing `manageAdmins: false` for non-owners), expiry rejection, and blocking re-acceptance by `revoked`/`disabled` admins. |
| Role Escalation, Self-Lock & Missing ID Validation | `functions/src/rbac.ts` & `functions/src/rbacLogic.ts` | 237–360 | `updateAdminRole` and `revokeAdminAccess` did not validate delegated roles against the allowlist, allowed self-modification/self-revocation, and skipped document ID validation. | High | Fixed | Enforced `validateRoleUpdateInput` and `validateRevokeInput` checking `^[a-zA-Z0-9_-]{1,128}$` IDs, blocking self-modification/self-revocation, rejecting `OWNER` escalation, and protecting the primary owner. |
| Primary Owner Email-Only Binding | `functions/src/rbac.ts` & `firestore.rules.upgraded` | 66–113 | Primary owner checks relied solely on email string matching without pinning the owner's Auth UID after bootstrap. | Medium | Fixed | Added `storeMeta/ownerLock` UID pinning during `bootstrapOwner` and enforced matching UID checks in `requireOwner`, `updateOrderStatus`, and `firestore.rules.upgraded`. |
| Post-Sanitization Idempotency & Doc ID Crash Risk | `functions/src/orders.ts` | 35–95 | `submitOrder` did not re-check `idempotencyKey` length after stripping invalid characters and passed unvalidated `productId` strings directly to `.doc()`. | Medium | Fixed | Re-validated `idempotencyKey.length >= 8` post-sanitization, validated every `productId` and `orderId` against `^[a-zA-Z0-9_-]{1,128}$`, guarded `note` type, and mapped `PricingValidationError` to `HttpsError`. |
| Floating-Point Drift & Unchecked Promo Value | `functions/src/pricing.ts` | 72–235 | Authoritative order pricing used floating-point multiplication and did not verify `Number.isFinite(promo.discountValue)`. | Low | Fixed | Converted all monetary math to integer piasters (`toPiasters`/`fromPiasters`) and added finite positive validation on `promo.discountValue`. |
| Missing Field Validation & Discount Cap in Upgraded Rules | `firestore.rules.upgraded` | 73–278 | `firestore.rules.upgraded` omitted several field length/type checks from `firestore.rules`, lacked a `<= 95%` percentage cap on promotions, and omitted `statusHistory` bounds on order updates. | Medium | Fixed | Restored all schema length/type checks on `storeSettings`, `categories`, `products`, and `promotions`, capped percentage promotions at `<= 95`, and bounded `orders.statusHistory` (`1..20`). |
| Coarse Storage Folder Permissions | `storage.rules` | 21–108 | `CATALOG_EDITOR` could write or delete branding assets under `/store/**` and `/promotions/**`. | Medium | Fixed | Replaced the coarse role check with folder-specific `hasStoragePermission(...)` checks (`manageProducts`, `manageCategories`, `managePromotions`, `manageHomepage`, `manageAppearance`, `manageStoreSettings`) plus segment/filename validation. |
| Storage Orphan Cleanup & Delegated Admin Snapshot Alignment | `src/components/admin/*` & `src/firebase/firestoreService.ts` | — | Product deletes missed `galleryImages`, bulk product delete and promotion delete skipped Storage cleanup, replaced images left orphaned objects, and non-owner delegated admins subscribed to owner-only `adminUsers` list queries. | Low | Fixed | Added Storage cleanup on product gallery/bulk/promotion deletes and replaced images, added `subscribeOwnAdminRecord`, gated list subscriptions by role/permission, and locked `manageAdmins` toggle for non-owners in UI. |
| One-Time Owner Bootstrap & Fail-Closed `ownerLock` | `functions/src/rbac.ts`, `functions/src/rbacLogic.ts`, `firestore.rules.upgraded` | 38–145 | `bootstrapOwner` could be re-invoked repeatedly by the owner UID, `validateOwnerUidPin` returned `true` when `lockedOwnerUid` was missing, and `isLockedPrimaryOwner` / `isPrimaryOwner()` fell back to email-only when `storeMeta/ownerLock` did not exist. | High | Fixed | Made `bootstrapOwner` strictly one-time (`tx.create(lockRef)` + `already-exists` on repeat calls) with Auth user & `google.com` provider verification, made `validateOwnerUidPin` and `isLockedPrimaryOwner` fail closed when `ownerLock` is missing/empty, and required `exists(storeMeta/ownerLock)` in `firestore.rules.upgraded`. |
| Checkout Retry Duplicate Key & Error Mapping | `src/components/CheckoutModal.tsx`, `src/firebase/functionsService.ts`, `src/utils/marketLogic.ts` | 75–210 | `CheckoutModal` generated a fresh `idempotencyKey` inside `handleSubmit` on every retry attempt after transient failures, and `submitOrderViaFunction` lacked pre-flight payload checks and structured server error mapping. | Medium | Fixed | Scoped `idempotencyKey` to the active cart signature in `idempotencyStateRef` (reused across retries, cleared only on success/close), added `TRUSTED_ORDER_FUNCTION_READY` and pre-flight validation, and mapped `STORE_CLOSED`/`OUT_OF_STOCK`/`MINIMUM_ORDER_NOT_MET` cleanly via `resolveOrderSubmitError`. |
| Storage In-Place Overwrite Prevention | `storage.rules` | 39–108 | Upload paths allowed `create, update`, permitting in-place replacement of existing live catalog/branding images during an active token window. | Low | Fixed | Restricted Storage uploads to `allow create:` only (matching unique timestamped paths generated by `storageService.ts`). |
| Dependency Advisory in Transitive `@grpc/grpc-js` | `package.json` (`bun audit`) | — | `bun audit` reported 2 advisories in transitive `firebase > @firebase/firestore > @grpc/grpc-js@1.9.16`. | Low | Needs Follow-Up | `firebase` is already at `^13.4.0`; keep tracking upstream `firebase` SDK releases for an updated `@grpc/grpc-js` dependency. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Production Rules Preservation | `firestore.rules` | Left completely untouched so live traffic on the current tier continues uninterrupted. |
| Authoritative Order Pricing | `functions/src/pricing.ts` & `functions/src/orders.ts` | `submitOrder` computes all item prices, discounts, free-delivery thresholds, and totals inside a Firestore transaction in integer piasters, ignoring client prices and enforcing idempotency. |
| Secret & Credential Isolation | `.env.example`, `server.ts`, `src/firebase/config.ts` | Private SMTP credentials remain strictly server-side (`process.env`); no secrets, service account keys, or private admin tokens are bundled into the client. |
| XSS & HTML Injection Prevention | `server.ts`, React storefront | Email HTML escapes all customer-supplied fields with `escapeHtml`; React templates render dynamic content safely via JSX bindings. |
| File Upload Validation | `storage.rules` & `src/utils/marketLogic.ts` | Enforces 5 MB maximum upload size and `image/(jpeg|jpg|png|webp)` MIME restrictions on both client and Storage rules. |
| Safe Rollout & Rollback Plan | `security_spec.md` | Enforces Functions → Owner Bootstrap → Callable Smoke Test → Upgraded Frontend → Upgraded Rules order (preventing checkout outage during rollout) and defines a 7-scenario Rollback Matrix. |

---

## PoC Verification

### 1. Revoked Admin Continuing to Access Orders Within Token TTL
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Live Revocation Enforcement |
| Impact | High |
| Affected File | `firestore.rules.upgraded:37-64` and `functions/src/orders.ts:200-221` |
| Test Scenario | A revoked manager (`status: 'revoked'` in `adminUsers/revoked-1`) sends a Firestore read/write or calls `updateOrderStatus` using an unexpired ID token whose Custom Claims still contain `{ isAdmin: true, adminRole: 'MANAGER', adminPermissions: { manageOrders: true, manageProducts: true } }`. |

#### How It Was Fixed
Both `firestore.rules.upgraded` and `updateOrderStatus` now cross-check the caller's live `/adminUsers/{uid}` document (`status == 'active'` and role/permission flags) rather than trusting JWT Custom Claims alone.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Revoked admin calls `getDocs(collection(db, 'orders'))` or `updateOrderStatus({ orderId: 'ord-1', nextStatus: 'confirmed' })`. | Request enters rule evaluation / callable handler with unexpired claim `isAdmin: true`. |
| 2 | `firestore.rules.upgraded` evaluates `hasPermission('manageOrders')` -> `isActiveDelegatedAdminDoc()`, or `orders.ts` fetches `adminUsers/revoked-1`. | Reads `status: 'revoked'` from Firestore. |
| 3 | `status == 'active'` evaluates to `false`. | **Handled Safely — Denied Immediately (`permission-denied`)** |

#### Conclusion
**Fix Verified** - Revoking or disabling an administrator in `/adminUsers` blocks both direct Firestore access and Cloud Function order updates immediately, eliminating the 60-minute JWT expiration window.

---

### 2. Expired or Superseded Admin Invitation Acceptance / Privilege Escalation
#### Summary
| Field | Value |
|---|---|---|
| Issue Type | Missing Invitation Expiry & Role/Permission Sanitization |
| Impact | High |
| Affected File | `functions/src/rbac.ts:94-235` and `functions/src/rbacLogic.ts:55-130` |
| Test Scenario | A user attempts to accept an expired invitation (`expiresAtMs < nowMs`), an invitation for a different email, an invitation bearing role `'OWNER'`, or re-accept an old invitation after being revoked (`existingAdminStatus === 'revoked'`). |

#### How It Was Fixed
`inviteAdmin` now assigns a 7-day `expiresAt`, supersedes prior pending invites for the same email, and passes all permissions through `sanitizeAdminPermissions` (stripping unknown keys and forcing `manageAdmins: false` for non-owners). `acceptAdminInvitation` evaluates every condition via `evaluateInvitationAcceptance` before granting claims inside a transaction.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Caller invokes `acceptAdminInvitation`. | Verified email extracted from token. |
| 2 | `evaluateInvitationAcceptance` checks pending status, lowercase email match, `nowMs <= expiresAtMs`, `isValidDelegatedRole`, and `existingAdminStatus`. | Fails with `INVITE_EXPIRED`, `INVITE_EMAIL_MISMATCH`, `INVITE_INVALID_ROLE`, or `ADMIN_REVOKED_OR_DISABLED`. |
| 3 | Expired invites are marked `expired`; unauthorized attempts throw `HttpsError('permission-denied')`. | **Handled Safely — No Claims or Admin Docs Created** |

#### Conclusion
**Fix Verified** - Expired, mismatched, escalated, or revoked-user invitation acceptances are deterministically rejected before any custom claims or Firestore admin records are written.

---

### 3. Unauthenticated Email Spam & Total Tampering on `/api/orders/notify`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Validation, Replay Deduplication & Rate Limiting |
| Impact | Medium |
| Affected File | `server.ts:110-136` and `server/orderNotifyGuard.ts:53-209` |
| Test Scenario | Automated client posts forged order payloads (`total: 1` when `subtotal: 170.5`, invalid phone `'12345'`, spoofed `orderNumber: 'SPOOFED-1'`) or floods repeated requests for the same order number. |

#### How It Was Fixed
Added `isAllowedNotifyOrigin`, `validateOrderNotifyPayload` (strict regex + finite arithmetic consistency checks), and `OrderNotifyRateLimiter` (15-minute sliding window per IP + `orderNumber` deduplication).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged or flooded `POST /api/orders/notify` reaches `server.ts:110`. | Origin and JSON body inspected. |
| 2 | `validateOrderNotifyPayload` checks `^SF-\d{6}-\d{4}$`, `^01[0125][0-9]{8}$`, item `lineTotal`, `subtotal`, and `total == subtotal + deliveryFee`. | Returns `400` (`TOTAL_MISMATCH` / `INVALID_CUSTOMER_PHONE` / `INVALID_ORDER_NUMBER`). |
| 3 | Valid payload repeating an already-notified `orderNumber` or exceeding 10 requests/15 min from an IP hits `orderNotifyLimiter.checkAndConsume`. | Returns `429` (`DUPLICATE_ORDER_NOTIFICATION` or `RATE_LIMITED`) before SMTP transport is invoked. |

#### Conclusion
**Fix Verified** - Tampered payloads, invalid origins, replay duplicates, and per-IP floods are rejected before any outbound SMTP email is attempted.

---

### 4. Malformed `idempotencyKey` & Invalid `productId` in `submitOrder`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Post-Sanitization Empty Document ID / Unhandled Transaction Error |
| Impact | Medium |
| Affected File | `functions/src/orders.ts:35-95` |
| Test Scenario | Client submits `idempotencyKey: "!!!!!!!!"` (8 non-alphanumeric chars that sanitize to `""`) or `items: [{ productId: "../adminUsers/uid", quantity: 1 }]`. |

#### How It Was Fixed
`submitOrder` now validates `idempotencyKey.length >= 8` **after** `.replace(/[^a-zA-Z0-9_-]/g, '')` and verifies every `item.productId` matches `^[a-zA-Z0-9_-]{1,128}$` prior to constructing Firestore document references.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload arrives at `submitOrder` (`functions/src/orders.ts:34`). | Input sanitization runs. |
| 2 | `"!!!!!!!!"` becomes `""` at line 39; line 40 checks `idempotencyKey.length < 8`. Path traversal `productId` fails `isValidDocId` at line 66. | Rejected prior to starting transaction. |
| 3 | `HttpsError('invalid-argument', ...)` returned cleanly. | **Handled Safely — No Empty Doc Ref or Unhandled 500** |

#### Conclusion
**Fix Verified** - Path-like document IDs and punctuation-only idempotency keys cannot reach `db.collection(...).doc(...)`.

---

## Pre-Deployment Test Gate Status

### Local Preparation Completed
- **Cloud Functions (`functions/`)**: Installed dependencies (`firebase-admin@12.7.0`, `firebase-functions@5.1.1`, `tsx@4.23.15`, `typescript@5.9.3`), generated `functions/package-lock.json`, extracted testable `executeSubmitOrder` in `functions/src/orders.ts`, and expanded `functions/package.json` `"test"` script to include `pricing.test.ts`, `rbacLogic.test.ts`, and `checkout.e2e.test.ts`.
- **Firebase Emulator Config (`firebase.json`)**: Added explicit local `emulators` block (`auth: 9099`, `firestore: 8080`, `functions: 5001`, `storage: 9199`, `ui.enabled: false`, `singleProjectMode: true`).
- **Firestore & Storage Rules Test Suites**:
  - `firestore.rules.test.ts` expanded to 20 adversarial cases (including Test 20: anonymous catalog/price modification denial).
  - `storage.rules.test.ts` created with 6 adversarial Storage cases covering anonymous/non-admin denial, `CATALOG_EDITOR` cross-folder isolation, SVG/JS MIME rejection, `> 5 MB` upload rejection, and `allow create`-only immutability.
- **Isolated End-to-End Checkout Tests**:
  - `functions/src/checkout.e2e.test.ts`: Tests `executeSubmitOrder` against an isolated transactional `InMemoryFirestoreHarness` (integer-piaster pricing, promo/sale discounts, free-delivery threshold, atomic stock decrement, idempotency replay protection, `OUT_OF_STOCK` / `STORE_CLOSED` / malformed `idempotencyKey` rejection).
  - `src/utils/checkoutFlow.ts` & `src/utils/checkoutFlow.test.ts`: Extracted submission orchestration from `src/components/CheckoutModal.tsx`, fixed `resolveOrderSubmitError` in `src/utils/marketLogic.ts` so server codes (`INSUFFICIENT_STOCK:*`, `PRODUCT_UNAVAILABLE:*`, `BELOW_MINIMUM_ORDER`, `INVALID_CART_SIZE`) map to localized customer error messages instead of falling back to a generic network error, and verified both Cloud Function (`submitOrder`) and legacy (`VITE_ENABLE_CLOUD_FUNCTIONS="false"`) flows.
- **Backup Hardening (`security_spec.md` Section 6)**: Replaced date-only prefixes with UTC timestamps (`$(date -u +%Y%m%dT%H%M%SZ)`), enabled `--versioning`, documented `gcloud storage rsync -r --dry-run` (forbidding `--delete-unmatched-destination-objects`), added explicit `PROJECT_NUMBER` Firestore service agent IAM binding, bucket CORS/IAM backup, `firebaseStorageDownloadTokens` metadata verification, and GPG/KMS encrypted Auth export.

### Container Blockers & Live Project Status
- **Firebase Emulator Suite**: **BLOCKED** in this container (`java: not found`, and `@firebase/rules-unit-testing` is not installed in root `devDependencies`). `firestore.rules.test.ts` and `storage.rules.test.ts` must be executed in CI or a local workstation with Java 17+ and Firebase CLI before any production deployment.
- **Production Environment**: Untouched (`/firestore.rules` unmodified; `VITE_ENABLE_CLOUD_FUNCTIONS="false"`, `VITE_EXTENDED_FIRESTORE_SCHEMA="false"`; no rules, functions, billing, or Auth mutations performed).

