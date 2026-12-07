import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError, type ApiRequest } from './httpTypes.js';
import type { AuthenticatedAdmin } from './authMiddleware.js';
import { FULL_OWNER_PERMISSIONS } from './rbacLogic.js';
import {
  bindTrustedRpcActor,
  resolveTrustedDriverProfile,
  verifyTrustedErpActor,
  type DriverProfileRecord,
} from './erpTrustedActor.js';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

const OWNER_UID = '11111111-1111-4111-8111-111111111111';
const SALES_UID = '55555555-5555-4555-8555-555555555555';
const WAREHOUSE_UID = '66666666-6666-4666-8666-666666666666';
const ACCOUNTANT_UID = '77777777-7777-4777-8777-777777777777';
const DRIVER_1_UID = '88888888-8888-4888-8888-888888888881';
const DRIVER_2_UID = '88888888-8888-4888-8888-888888888882';

function makeMockVerifier(sessionsByToken: Record<string, AuthenticatedAdmin | 'EXPIRED' | 'DISABLED'>) {
  return async (req: ApiRequest): Promise<AuthenticatedAdmin> => {
    const auth = String(req.headers.authorization || '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const entry = sessionsByToken[token];
    if (!entry || entry === 'EXPIRED') {
      throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired Supabase session.');
    }
    if (entry === 'DISABLED') {
      throw new ApiError(403, 'ADMIN_DISABLED', 'Administrator access is disabled or revoked.');
    }
    return entry;
  };
}

describe('erpTrustedActor — Session Verification & Anti-Impersonation Security', () => {
  const verifier = makeMockVerifier({
    'jwt-sales': {
      uid: SALES_UID,
      email: 'sales@example.com',
      displayName: 'Sales',
      role: 'SALES_EMPLOYEE' as unknown as AuthenticatedAdmin['role'],
      permissions: { ...FULL_OWNER_PERMISSIONS, manageAdmins: false },
      isPrimaryOwner: false,
    },
    'jwt-warehouse': {
      uid: WAREHOUSE_UID,
      email: 'warehouse@example.com',
      displayName: 'Warehouse',
      role: 'WAREHOUSE_EMPLOYEE' as unknown as AuthenticatedAdmin['role'],
      permissions: { ...FULL_OWNER_PERMISSIONS, manageAdmins: false },
      isPrimaryOwner: false,
    },
    'jwt-driver-1': {
      uid: DRIVER_1_UID,
      email: 'driver1@example.com',
      displayName: 'Driver 1',
      role: 'DRIVER' as unknown as AuthenticatedAdmin['role'],
      permissions: { ...FULL_OWNER_PERMISSIONS, manageAdmins: false },
      isPrimaryOwner: false,
    },
    'jwt-expired': 'EXPIRED',
    'jwt-disabled': 'DISABLED',
  });

  it('rejects missing, malformed, expired, and disabled/revoked JWT sessions', async () => {
    await assert.rejects(
      verifyTrustedErpActor(
        { method: 'POST', headers: {}, body: {} },
        { allowedRoles: ['SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 401
    );

    await assert.rejects(
      verifyTrustedErpActor(
        { method: 'POST', headers: { authorization: 'Basic abc' }, body: {} },
        { allowedRoles: ['SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 401
    );

    await assert.rejects(
      verifyTrustedErpActor(
        { method: 'POST', headers: { authorization: 'Bearer jwt-expired' }, body: {} },
        { allowedRoles: ['SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 401
    );

    await assert.rejects(
      verifyTrustedErpActor(
        { method: 'POST', headers: { authorization: 'Bearer jwt-disabled' }, body: {} },
        { allowedRoles: ['SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'ADMIN_DISABLED'
    );
  });

  it('blocks impersonating OWNER via forged body actor_uid, role, query params, or untrusted headers', async () => {
    // 1. Forged body p_actor_uid + role
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-sales' },
          body: { p_actor_uid: OWNER_UID, role: 'OWNER', customerId: 'cust-1' },
        },
        { allowedRoles: ['OWNER', 'MANAGER', 'SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORGED_ACTOR_IDENTITY_REJECTED'
    );

    // 2. Forged x-actor-uid / x-user-role header
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-sales', 'x-actor-uid': OWNER_UID },
          body: { customerId: 'cust-1' },
        },
        { allowedRoles: ['OWNER', 'MANAGER', 'SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORGED_ACTOR_IDENTITY_REJECTED'
    );

    // 3. Forged query param actorUid
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-sales' },
          query: { actorUid: OWNER_UID },
          body: { customerId: 'cust-1' },
        },
        { allowedRoles: ['OWNER', 'MANAGER', 'SALES_EMPLOYEE'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORGED_ACTOR_IDENTITY_REJECTED'
    );

    // 4. Clean request from Sales fails OWNER-only route even without forged fields
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-sales' },
          body: { closingDate: '2026-12-06' },
        },
        { allowedRoles: ['OWNER'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_ERP_ROLE'
    );
  });

  it('blocks WAREHOUSE_EMPLOYEE attempting to impersonate ACCOUNTANT via forged actor_uid / approvedByUid', async () => {
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-warehouse' },
          body: { actorUid: ACCOUNTANT_UID, handoverId: 'hov-1' },
        },
        { allowedRoles: ['OWNER', 'MANAGER', 'ACCOUNTANT'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORGED_ACTOR_IDENTITY_REJECTED'
    );

    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-warehouse' },
          body: { approvedByUid: ACCOUNTANT_UID, handoverId: 'hov-1' },
        },
        { allowedRoles: ['OWNER', 'MANAGER', 'ACCOUNTANT'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORGED_ACTOR_IDENTITY_REJECTED'
    );

    // Clean request from Warehouse is still blocked from Accountant-only handover reconciliation
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-warehouse' },
          body: { handoverId: 'hov-1' },
        },
        { allowedRoles: ['OWNER', 'MANAGER', 'ACCOUNTANT'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_ERP_ROLE'
    );
  });

  it('blocks DRIVER_1 impersonating DRIVER_2 and enforces 1:1 active driver profile mapping', async () => {
    const actorDriver1 = await verifyTrustedErpActor(
      {
        method: 'POST',
        headers: { authorization: 'Bearer jwt-driver-1' },
        body: { deliveryId: 'del-1' },
      },
      { allowedRoles: ['DRIVER'], sessionVerifier: verifier }
    );
    assert.equal(actorDriver1.uid, DRIVER_1_UID);

    const driversDb: DriverProfileRecord[] = [
      { id: 'drv-1', userUid: DRIVER_1_UID, fullName: 'Driver One', isActive: true },
      { id: 'drv-2', userUid: DRIVER_2_UID, fullName: 'Driver Two', isActive: true },
    ];

    // Trying to submit forged driver_1 UID header for driver_2 rejected
    await assert.rejects(
      verifyTrustedErpActor(
        {
          method: 'POST',
          headers: { authorization: 'Bearer jwt-driver-1', 'x-driver-id': 'drv-2' },
          body: {},
        },
        { allowedRoles: ['DRIVER'], sessionVerifier: verifier }
      ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORGED_ACTOR_IDENTITY_REJECTED'
    );

    // Trying to pass another driverId in body rejected
    await assert.rejects(
      resolveTrustedDriverProfile({
        actor: actorDriver1,
        requestedDriverId: 'drv-2',
        findActiveDriversByUserUid: async (uid) => driversDb.filter((d) => d.userUid === uid),
      }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'FORBIDDEN_OTHER_DRIVER_IMPERSONATION'
    );

    // 0 active profiles -> rejected
    await assert.rejects(
      resolveTrustedDriverProfile({
        actor: actorDriver1,
        findActiveDriversByUserUid: async () => [],
      }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403 && err.code === 'DRIVER_PROFILE_NOT_LINKED'
    );

    // >1 active profiles -> rejected
    await assert.rejects(
      resolveTrustedDriverProfile({
        actor: actorDriver1,
        findActiveDriversByUserUid: async () => [
          { id: 'drv-1a', userUid: DRIVER_1_UID, fullName: 'D1A', isActive: true },
          { id: 'drv-1b', userUid: DRIVER_1_UID, fullName: 'D1B', isActive: true },
        ],
      }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'AMBIGUOUS_DRIVER_PROFILE'
    );

    // Clean 1:1 resolution binds RPC actor strictly to verified session UID
    const resolved = await resolveTrustedDriverProfile({
      actor: actorDriver1,
      findActiveDriversByUserUid: async (uid) => driversDb.filter((d) => d.userUid === uid),
    });
    assert.equal(resolved.id, 'drv-1');

    const bound = bindTrustedRpcActor(actorDriver1, {
      p_driver_id: resolved.id,
      p_amount_piasters: 22000,
    });
    assert.equal(bound.p_actor_uid, DRIVER_1_UID);
    assert.equal(bound.p_driver_id, 'drv-1');
  });

  it('guarantees zero service-role credentials or env accesses appear anywhere in frontend src/', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|jsx|html)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.join(ROOT_DIR, 'src'));

    const forbiddenPatterns = [
      /process\.env\.[A-Z0-9_]*SERVICE_ROLE/,
      /import\.meta\.env\.[A-Z0-9_]*SERVICE_ROLE/,
      /VITE_SUPABASE_SERVICE_ROLE/,
      /SUPABASE_SERVICE_ROLE_KEY\s*[:=]/,
      /['"]role['"]\s*:\s*['"]service_role['"]/,
    ];

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of forbiddenPatterns) {
        assert.equal(
          pattern.test(content),
          false,
          `Frontend file ${file} matched forbidden service-role pattern ${pattern}`
        );
      }
    }
  });
});
