import { verifyAdminRequest } from '../authMiddleware';
import { ApiError, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import {
  INVITE_TTL_MS,
  isValidDelegatedRole,
  isValidInviteEmail,
  sanitizeAdminPermissions,
  validateRevokeInput,
  validateRoleUpdateInput,
} from '../rbacLogic';
import { getSupabaseAdmin, makeSafeId, writeAuditLog } from '../supabaseAdmin';

export async function handleAdminTeam(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!['POST', 'PATCH', 'DELETE'].includes(req.method || '')) {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const actor = await verifyAdminRequest(req, { requireOwner: true });
    const supabase = getSupabaseAdmin();
    const body = (req.body || {}) as Record<string, unknown>;

    // POST: Create invitation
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

      const sanitizedPermissions = sanitizeAdminPermissions(body.permissions, role);
      const displayName =
        typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 120) : '';

      // Supersede any existing pending invites for this email
      await supabase
        .from('admin_invitations')
        .update({ status: 'revoked' })
        .ilike('email', targetEmail)
        .eq('status', 'pending');

      const invitationId = makeSafeId('invite');
      const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();

      const { error } = await supabase.from('admin_invitations').insert({
        id: invitationId,
        email: targetEmail,
        display_name: displayName,
        role,
        permissions: sanitizedPermissions,
        status: 'pending',
        invited_by_email: actor.email,
        expires_at: expiresAt,
      });

      if (error) throw new ApiError(500, 'INVITE_CREATE_FAILED', error.message);

      await writeAuditLog(
        supabase,
        {
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'ADMIN_INVITED',
          targetType: 'admin_invitations',
          targetId: invitationId,
          summary: `Invited ${targetEmail} as ${role}`,
        },
        { critical: true }
      );

      res.status(200).json({ invitationId });
      return;
    }

    // PATCH: Update existing admin role/permissions/status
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
        .select('uid, email')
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

      const nextPermissions = sanitizeAdminPermissions(body.permissions, fullCheck.role);

      const { error: updateErr } = await supabase
        .from('admin_users')
        .update({
          role: fullCheck.role,
          permissions: nextPermissions,
          status: fullCheck.status,
          updated_at: new Date().toISOString(),
        })
        .eq('uid', fullCheck.targetUid);

      if (updateErr) throw new ApiError(500, 'ADMIN_UPDATE_FAILED', updateErr.message);

      await writeAuditLog(
        supabase,
        {
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'ADMIN_ROLE_UPDATED',
          targetType: 'admin_users',
          targetId: fullCheck.targetUid,
          summary: `Updated ${targetRow.email} -> ${fullCheck.role} (${fullCheck.status})`,
        },
        { critical: true }
      );

      res.status(200).json({ ok: true });
      return;
    }

    // DELETE: Revoke pending invitation or active administrator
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
        const { data: inv, error: invErr } = await supabase
          .from('admin_invitations')
          .select('id, status')
          .eq('id', preCheck.id)
          .maybeSingle();

        if (invErr) throw new ApiError(500, 'INVITE_LOOKUP_FAILED', invErr.message);
        if (!inv) throw new ApiError(404, 'INVITE_NOT_FOUND', 'Invitation record not found.');
        if (inv.status !== 'pending') {
          throw new ApiError(409, 'INVITE_NOT_PENDING', 'Only pending invitations can be revoked.');
        }

        const { error: revErr } = await supabase
          .from('admin_invitations')
          .update({ status: 'revoked' })
          .eq('id', preCheck.id);
        if (revErr) throw new ApiError(500, 'INVITE_REVOKE_FAILED', revErr.message);

        await writeAuditLog(
          supabase,
          {
            actorUid: actor.uid,
            actorEmail: actor.email,
            actorRole: actor.role,
            action: 'ADMIN_INVITE_REVOKED',
            targetType: 'admin_invitations',
            targetId: preCheck.id,
            summary: `Revoked admin invitation ${preCheck.id}`,
          },
          { critical: true }
        );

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

      const { error: revUserErr } = await supabase
        .from('admin_users')
        .update({
          status: 'revoked',
          updated_at: new Date().toISOString(),
        })
        .eq('uid', preCheck.id);

      if (revUserErr) throw new ApiError(500, 'ADMIN_REVOKE_FAILED', revUserErr.message);

      await writeAuditLog(
        supabase,
        {
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'ADMIN_ACCESS_REVOKED',
          targetType: 'admin_users',
          targetId: preCheck.id,
          summary: `Revoked access for ${userRow.email}`,
        },
        { critical: true }
      );

      res.status(200).json({ ok: true });
    }
  } catch (err) {
    sendApiError(res, err);
  }
}
