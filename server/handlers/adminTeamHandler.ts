import { verifyAdminRequest, type AuthenticatedAdmin } from '../authMiddleware';
import { assertNoForgedIdentityInputs } from '../erpTrustedActor';
import { ApiError, getHeader, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import {
  getPrimaryOwnerEmail,
  INVITE_TTL_MS,
  isValidDelegatedRole,
  isValidInviteEmail,
  sanitizeAdminPermissions,
  validateDriverProvisioningInput,
  validateRevokeInput,
  validateRoleUpdateInput,
} from '../rbacLogic';
import { getSupabaseAdmin, makeSafeId } from '../supabaseAdmin';

export interface AdminTeamHandlerDeps {
  verifyAdmin: (req: ApiRequest) => Promise<AuthenticatedAdmin>;
  getSupabase: () => ReturnType<typeof getSupabaseAdmin>;
  createId?: (prefix: string) => string;
}

function resolveIdempotencyKey(req: ApiRequest, body: Record<string, unknown>): string {
  const fromBody = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  const fromHeader = (getHeader(req, 'x-idempotency-key') || '').trim();
  return (fromBody || fromHeader).slice(0, 128);
}

function mapTeamRpcError(error: { message?: string }, fallbackCode: string): never {
  const msg = String(error?.message || 'Team management error.');
  if (msg.includes('UNAUTHORIZED_ACTOR') || msg.includes('FORBIDDEN_ROLE')) {
    throw new ApiError(403, 'OWNER_REQUIRED', 'Owner privilege required.');
  }
  if (msg.includes('INVALID_INVITE_EMAIL') || msg.includes('CANNOT_INVITE_PRIMARY_OWNER')) {
    throw new ApiError(400, 'INVALID_INVITE_EMAIL', 'Valid non-primary-owner email required.');
  }
  if (msg.includes('INVALID_TARGET_ROLE')) {
    throw new ApiError(400, 'INVALID_TARGET_ROLE', 'Invalid delegated admin role.');
  }
  if (msg.includes('INVALID_TARGET_UID') || msg.includes('INVALID_INVITATION_ID') || msg.includes('INVALID_ADMIN_STATUS')) {
    throw new ApiError(400, 'invalid-argument', msg);
  }
  if (msg.includes('DRIVER_PROVISIONING_FIELDS_REQUIRED') || msg.includes('DRIVER_PHONE_REQUIRED')) {
    throw new ApiError(
      400,
      'DRIVER_PROVISIONING_FIELDS_REQUIRED',
      'Driver full name and valid phone number are required when provisioning a DRIVER.'
    );
  }
  if (msg.includes('ADMIN_NOT_FOUND')) {
    throw new ApiError(404, 'ADMIN_NOT_FOUND', 'Administrator record not found.');
  }
  if (msg.includes('INVITE_NOT_FOUND')) {
    throw new ApiError(404, 'INVITE_NOT_FOUND', 'Invitation record not found.');
  }
  if (msg.includes('INVITE_NOT_PENDING')) {
    throw new ApiError(409, 'INVITE_NOT_PENDING', 'Only pending invitations can be revoked.');
  }
  if (
    msg.includes('SELF_MODIFICATION_FORBIDDEN') ||
    msg.includes('SELF_REVOCATION_FORBIDDEN') ||
    msg.includes('PRIMARY_OWNER_PROTECTED')
  ) {
    throw new ApiError(409, 'failed-precondition', msg);
  }
  throw new ApiError(500, fallbackCode, msg);
}

export function createAdminTeamHandler(deps: AdminTeamHandlerDeps) {
  return async function handleAdminTeamRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!['POST', 'PATCH', 'DELETE'].includes(req.method || '')) {
      res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
      return;
    }

    try {
      assertNoForgedIdentityInputs(req, { allowTargetRoleField: true });
      const actor = await deps.verifyAdmin(req);
      const supabase = deps.getSupabase();
      const body = (req.body || {}) as Record<string, unknown>;
      const idempotencyKey = resolveIdempotencyKey(req, body);
      const nextId = deps.createId ?? makeSafeId;

      // POST: Create invitation atomically with audit log
      if (req.method === 'POST') {
        const rawEmail = body.email;
        if (!isValidInviteEmail(rawEmail)) {
          throw new ApiError(
            400,
            'INVALID_INVITE_EMAIL',
            'Valid non-primary-owner email required.'
          );
        }
        const targetEmail = rawEmail.trim().toLowerCase();
        const role = body.role;
        if (!isValidDelegatedRole(role)) {
          throw new ApiError(400, 'INVALID_TARGET_ROLE', 'Invalid delegated admin role.');
        }

        const driverCheck = validateDriverProvisioningInput({
          role,
          displayName: body.displayName,
          driverPhone: body.driverPhone,
          driverVehicleInfo: body.driverVehicleInfo,
          requireFieldsForDriver: role === 'DRIVER',
        });
        if (driverCheck.valid === false) {
          throw new ApiError(400, driverCheck.code, driverCheck.message);
        }

        const sanitizedPermissions = sanitizeAdminPermissions(body.permissions, role);
        const invitationId = nextId('invite');
        const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();

        const { data, error } = await supabase.rpc('create_admin_invitation_atomic', {
          p_actor_uid: actor.uid,
          p_invitation_id: invitationId,
          p_email: targetEmail,
          p_display_name: driverCheck.displayName,
          p_role: role,
          p_permissions: sanitizedPermissions,
          p_expires_at: expiresAt,
          p_primary_owner_email: getPrimaryOwnerEmail(),
          p_driver_phone: driverCheck.driverPhone,
          p_driver_vehicle_info: driverCheck.driverVehicleInfo,
          p_idempotency_key: idempotencyKey,
        });

        if (error) {
          mapTeamRpcError(error, 'INVITE_CREATE_FAILED');
        }

        const result = (data || {}) as { invitationId?: string };
        res.status(200).json({ invitationId: result.invitationId || invitationId });
        return;
      }

      // PATCH: Update existing admin role/permissions/status (+ atomic driver linking)
      if (req.method === 'PATCH') {
        const targetUidRaw = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
        const preCheck = validateRoleUpdateInput({
          actorUid: actor.uid,
          targetUid: targetUidRaw,
          targetEmail: undefined,
          nextRole: body.role,
          nextStatus: body.status,
        });
        if (preCheck.valid === false) {
          throw new ApiError(
            preCheck.code === 'invalid-argument' ? 400 : 409,
            preCheck.code,
            preCheck.message
          );
        }

        const { data: targetRow, error: targetErr } = await supabase
          .from('admin_users')
          .select('uid, email, display_name, phone')
          .eq('uid', preCheck.targetUid)
          .maybeSingle();

        if (targetErr) throw new ApiError(500, 'ADMIN_LOOKUP_FAILED', targetErr.message);
        if (!targetRow) throw new ApiError(404, 'ADMIN_NOT_FOUND', 'Administrator record not found.');

        const fullCheck = validateRoleUpdateInput({
          actorUid: actor.uid,
          targetUid: preCheck.targetUid,
          targetEmail: targetRow.email,
          nextRole: body.role,
          nextStatus: body.status,
        });
        if (fullCheck.valid === false) {
          throw new ApiError(
            fullCheck.code === 'invalid-argument' ? 400 : 409,
            fullCheck.code,
            fullCheck.message
          );
        }

        const driverCheck = validateDriverProvisioningInput({
          role: fullCheck.role,
          displayName: body.displayName ?? targetRow.display_name,
          driverPhone: body.driverPhone ?? targetRow.phone,
          driverVehicleInfo: body.driverVehicleInfo,
          requireFieldsForDriver: false,
        });
        if (driverCheck.valid === false) {
          throw new ApiError(400, driverCheck.code, driverCheck.message);
        }

        const nextPermissions = sanitizeAdminPermissions(body.permissions, fullCheck.role);

        const { error: rpcErr } = await supabase.rpc('update_admin_user_role_atomic', {
          p_actor_uid: actor.uid,
          p_target_uid: fullCheck.targetUid,
          p_role: fullCheck.role,
          p_permissions: nextPermissions,
          p_status: fullCheck.status,
          p_primary_owner_email: getPrimaryOwnerEmail(),
          p_display_name:
            typeof body.displayName === 'string' ? driverCheck.displayName : null,
          p_driver_phone:
            typeof body.driverPhone === 'string' ? driverCheck.driverPhone : '',
          p_driver_vehicle_info:
            typeof body.driverVehicleInfo === 'string' ? driverCheck.driverVehicleInfo : '',
          p_idempotency_key: idempotencyKey,
        });

        if (rpcErr) {
          mapTeamRpcError(rpcErr, 'ADMIN_UPDATE_FAILED');
        }

        res.status(200).json({ ok: true });
        return;
      }

      // DELETE: Revoke pending invitation or active administrator atomically
      if (req.method === 'DELETE') {
        const preCheck = validateRevokeInput({
          actorUid: actor.uid,
          targetUid: typeof body.targetUid === 'string' ? body.targetUid.trim() : body.targetUid,
          invitationId:
            typeof body.invitationId === 'string' ? body.invitationId.trim() : body.invitationId,
        });
        if (preCheck.valid === false) {
          throw new ApiError(
            preCheck.code === 'invalid-argument' ? 400 : 409,
            preCheck.code,
            preCheck.message
          );
        }

        if (preCheck.mode === 'invitation') {
          const { error: revErr } = await supabase.rpc('revoke_admin_invitation_atomic', {
            p_actor_uid: actor.uid,
            p_invitation_id: preCheck.id,
            p_idempotency_key: idempotencyKey,
          });
          if (revErr) {
            mapTeamRpcError(revErr, 'INVITE_REVOKE_FAILED');
          }

          res.status(200).json({ ok: true });
          return;
        }

        const { data: userRow, error: userErr } = await supabase
          .from('admin_users')
          .select('uid, email')
          .eq('uid', preCheck.id)
          .maybeSingle();

        if (userErr) throw new ApiError(500, 'ADMIN_LOOKUP_FAILED', userErr.message);
        if (!userRow) throw new ApiError(404, 'ADMIN_NOT_FOUND', 'Administrator record not found.');

        const fullCheck = validateRevokeInput({
          actorUid: actor.uid,
          targetUid: preCheck.id,
          targetEmail: userRow.email,
        });
        if (fullCheck.valid === false) {
          throw new ApiError(409, fullCheck.code, fullCheck.message);
        }

        const { error: revUserErr } = await supabase.rpc('revoke_admin_user_access_atomic', {
          p_actor_uid: actor.uid,
          p_target_uid: preCheck.id,
          p_primary_owner_email: getPrimaryOwnerEmail(),
          p_idempotency_key: idempotencyKey,
        });

        if (revUserErr) {
          mapTeamRpcError(revUserErr, 'ADMIN_REVOKE_FAILED');
        }

        res.status(200).json({ ok: true });
      }
    } catch (err) {
      sendApiError(res, err);
    }
  };
}

export const handleAdminTeam = createAdminTeamHandler({
  verifyAdmin: (req) => verifyAdminRequest(req, { requireOwner: true }),
  getSupabase: getSupabaseAdmin,
});
