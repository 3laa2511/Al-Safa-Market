import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminOrdersHandler } from './handlers/adminOrdersHandler';
import { createAdminTeamHandler } from './handlers/adminTeamHandler';
import type { ApiRequest, ApiResponse } from './httpTypes';
import { FULL_OWNER_PERMISSIONS, NO_ADMIN_PERMISSIONS } from './rbacLogic';

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res: ApiResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body as Record<string, any>,
  };
}

const OWNER_ACTOR = {
  uid: '11111111-1111-4111-8111-111111111111',
  email: 'alaa.moagaza2016@gmail.com',
  displayName: 'Primary Owner',
  role: 'OWNER' as const,
  permissions: { ...FULL_OWNER_PERMISSIONS },
  isPrimaryOwner: true,
};

test('createAdminTeamHandler rejects forged actor identity fields and enforces atomic RPC provisioning', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const targetRow = {
    uid: '22222222-2222-4222-8222-222222222222',
    email: 'staff@example.com',
    display_name: 'Staff One',
    phone: '01012345678',
  };

  const handler = createAdminTeamHandler({
    verifyAdmin: async () => OWNER_ACTOR,
    createId: (prefix) => `${prefix}-fixed-1`,
    getSupabase: () =>
      ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: targetRow, error: null }),
            }),
          }),
        }),
        rpc: async (fn: string, params: Record<string, unknown>) => {
          rpcCalls.push({ fn, params });
          return { data: { invitationId: params.p_invitation_id, ok: true }, error: null };
        },
      }) as any,
  });

  // 1. Forged actorUid is rejected 403
  const forged = createMockRes();
  await handler(
    {
      method: 'POST',
      headers: {},
      body: {
        actorUid: '99999999-9999-4999-8999-999999999999',
        email: 'driver@example.com',
        role: 'DRIVER',
      },
    } as ApiRequest,
    forged.res
  );
  assert.equal(forged.getStatus(), 403);
  assert.equal(forged.getBody().error, 'FORGED_ACTOR_IDENTITY_REJECTED');
  assert.equal(rpcCalls.length, 0);

  // 2. DRIVER invite without phone/displayName fails closed 400
  const missingDriverFields = createMockRes();
  await handler(
    {
      method: 'POST',
      headers: {},
      body: {
        email: 'driver1@example.com',
        role: 'DRIVER',
        displayName: '',
        driverPhone: '',
      },
    } as ApiRequest,
    missingDriverFields.res
  );
  assert.equal(missingDriverFields.getStatus(), 400);
  assert.equal(missingDriverFields.getBody().error, 'DRIVER_PROVISIONING_FIELDS_REQUIRED');
  assert.equal(rpcCalls.length, 0);

  // 3. Valid DRIVER invite forwards to create_admin_invitation_atomic with sanitized NO_ADMIN_PERMISSIONS & verified actor.uid
  const okDriverInvite = createMockRes();
  await handler(
    {
      method: 'POST',
      headers: { 'x-idempotency-key': 'idem-inv-drv-1' },
      body: {
        email: 'driver1@example.com',
        role: 'DRIVER',
        displayName: 'حسن السائق',
        driverPhone: '01099887766',
        driverVehicleInfo: 'سوزوكي فان',
        permissions: { manageProducts: true, manageAdmins: true },
      },
    } as ApiRequest,
    okDriverInvite.res
  );
  assert.equal(okDriverInvite.getStatus(), 200);
  assert.equal(okDriverInvite.getBody().invitationId, 'invite-fixed-1');
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'create_admin_invitation_atomic');
  assert.equal(rpcCalls[0].params.p_actor_uid, OWNER_ACTOR.uid);
  assert.equal(rpcCalls[0].params.p_driver_phone, '01099887766');
  assert.deepEqual(rpcCalls[0].params.p_permissions, NO_ADMIN_PERMISSIONS);
  assert.equal(rpcCalls[0].params.p_idempotency_key, 'idem-inv-drv-1');

  // 4. PATCH role to WAREHOUSE_EMPLOYEE routes via update_admin_user_role_atomic and strips manageAdmins
  rpcCalls.length = 0;
  const okPatch = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: {},
      body: {
        targetUid: targetRow.uid,
        role: 'WAREHOUSE_EMPLOYEE',
        status: 'active',
        permissions: { manageProducts: true, manageAdmins: true },
      },
    } as ApiRequest,
    okPatch.res
  );
  assert.equal(okPatch.getStatus(), 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'update_admin_user_role_atomic');
  assert.equal((rpcCalls[0].params.p_permissions as any).manageAdmins, false);
  assert.equal((rpcCalls[0].params.p_permissions as any).manageProducts, true);

  // 5. DELETE invitation & DELETE user dispatch atomic RPCs
  rpcCalls.length = 0;
  const delInv = createMockRes();
  await handler(
    {
      method: 'DELETE',
      headers: {},
      body: { invitationId: 'invite-abc' },
    } as ApiRequest,
    delInv.res
  );
  assert.equal(delInv.getStatus(), 200);
  assert.equal(rpcCalls[0].fn, 'revoke_admin_invitation_atomic');

  rpcCalls.length = 0;
  const delUser = createMockRes();
  await handler(
    {
      method: 'DELETE',
      headers: {},
      body: { targetUid: targetRow.uid },
    } as ApiRequest,
    delUser.res
  );
  assert.equal(delUser.getStatus(), 200);
  assert.equal(rpcCalls[0].fn, 'revoke_admin_user_access_atomic');
  assert.equal(rpcCalls[0].params.p_target_uid, targetRow.uid);
});

test('createAdminOrdersHandler rejects forged actor fields and calls update_admin_order_status_atomic', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  let rpcErr: { message: string } | null = null;

  const handler = createAdminOrdersHandler({
    verifyAdmin: async () => OWNER_ACTOR,
    getSupabase: () =>
      ({
        rpc: async (fn: string, params: Record<string, unknown>) => {
          rpcCalls.push({ fn, params });
          return rpcErr ? { data: null, error: rpcErr } : { data: { ok: true }, error: null };
        },
      }) as any,
  });

  // Forged role field is rejected on order route
  const forged = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: {},
      body: {
        orderId: 'order-1',
        nextStatus: 'confirmed',
        role: 'OWNER',
      },
    } as ApiRequest,
    forged.res
  );
  assert.equal(forged.getStatus(), 403);
  assert.equal(forged.getBody().error, 'FORGED_ACTOR_IDENTITY_REJECTED');

  // Valid PATCH routes through update_admin_order_status_atomic
  const ok = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: { 'x-idempotency-key': 'idem-ord-1' },
      body: {
        orderId: 'order-1',
        nextStatus: 'preparing',
        note: 'جاري التحضير',
      },
    } as ApiRequest,
    ok.res
  );
  assert.equal(ok.getStatus(), 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'update_admin_order_status_atomic');
  assert.equal(rpcCalls[0].params.p_actor_uid, OWNER_ACTOR.uid);
  assert.equal(rpcCalls[0].params.p_next_status, 'preparing');
  assert.equal(rpcCalls[0].params.p_idempotency_key, 'idem-ord-1');

  // RPC ORDER_NOT_FOUND -> 404
  rpcErr = { message: 'ORDER_NOT_FOUND:order-missing' };
  const notFound = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: {},
      body: { orderId: 'order-missing', nextStatus: 'confirmed' },
    } as ApiRequest,
    notFound.res
  );
  assert.equal(notFound.getStatus(), 404);
  assert.equal(notFound.getBody().error, 'ORDER_NOT_FOUND');
});
