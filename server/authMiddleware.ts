import type { SupabaseClient } from '@supabase/supabase-js';
import { ApiError, getHeader, type ApiRequest } from './httpTypes';
import {
  evaluateInvitationAcceptance,
  evaluateOwnerBootstrap,
  FULL_OWNER_PERMISSIONS,
  isPrimaryOwnerEmail,
  sanitizeAdminPermissions,
  validateOwnerUidPin,
  type AdminPermissionKey,
  type AdminPermissions,
  type AdminRole,
} from './rbacLogic';
import { getSupabaseAdmin, writeAuditLog } from './supabaseAdmin';

export interface AuthenticatedAdmin {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermissions;
  isPrimaryOwner: boolean;
}

export interface VerifyAdminOptions {
  requiredPermission?: AdminPermissionKey;
  requireOwner?: boolean;
}

function getUserDisplayName(user: {
  user_metadata?: Record<string, unknown>;
  email?: string;
}): string {
  const meta = user.user_metadata || {};
  const raw =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    '';
  return raw.trim().slice(0, 120);
}

async function resolveOrBootstrapPrimaryOwner(
  supabase: SupabaseClient,
  params: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    providerIds: string[];
  }
): Promise<AuthenticatedAdmin> {
  const { uid, email, displayName, emailVerified, providerIds } = params;

  const { data: existingLock, error: lockReadError } = await supabase
    .from('store_meta')
    .select('id, primary_owner_uid, primary_owner_email')
    .eq('id', 'owner_lock')
    .maybeSingle();

  if (lockReadError) {
    throw new ApiError(500, 'OWNER_LOCK_READ_FAILED', lockReadError.message);
  }

  if (existingLock) {
    if (!validateOwnerUidPin(existingLock.primary_owner_uid, uid)) {
      throw new ApiError(403, 'PRIMARY_OWNER_UID_MISMATCH', 'Primary owner UID mismatch.');
    }
  } else {
    const check = evaluateOwnerBootstrap({
      callerUid: uid,
      callerEmail: email,
      emailVerified,
      userDisabled: false,
      providerIds,
      lockExists: false,
    });
    if (check.allowed === false) {
      throw new ApiError(403, `BOOTSTRAP_${check.reason}`, `Owner bootstrap rejected: ${check.reason}`);
    }

    const { error: insertLockError } = await supabase.from('store_meta').insert({
      id: 'owner_lock',
      primary_owner_uid: uid,
      primary_owner_email: email,
    });

    if (insertLockError) {
      // Handle concurrent first login race cleanly
      const { data: raceLock } = await supabase
        .from('store_meta')
        .select('primary_owner_uid')
        .eq('id', 'owner_lock')
        .maybeSingle();
      if (!raceLock || !validateOwnerUidPin(raceLock.primary_owner_uid, uid)) {
        throw new ApiError(403, 'PRIMARY_OWNER_UID_MISMATCH', 'Primary owner already locked to another UID.');
      }
    } else {
      await writeAuditLog(
        supabase,
        {
          actorUid: uid,
          actorEmail: email,
          actorRole: 'OWNER',
          action: 'OWNER_BOOTSTRAPPED',
          targetType: 'admin_users',
          targetId: uid,
          summary: `Primary owner ${email} initialized and pinned (one-time lock)`,
        },
        { critical: true }
      );
    }
  }

  const nowIso = new Date().toISOString();
  await supabase.from('admin_users').upsert(
    {
      uid,
      email,
      display_name: displayName || email.split('@')[0] || 'Owner',
      role: 'OWNER',
      status: 'active',
      permissions: FULL_OWNER_PERMISSIONS,
      updated_at: nowIso,
      last_login_at: nowIso,
    },
    { onConflict: 'uid' }
  );

  return {
    uid,
    email,
    displayName,
    role: 'OWNER',
    permissions: { ...FULL_OWNER_PERMISSIONS },
    isPrimaryOwner: true,
  };
}

async function acceptMatchingPendingInvitation(
  supabase: SupabaseClient,
  params: {
    uid: string;
    email: string;
    displayName: string;
    existingAdminStatus?: string;
  }
): Promise<{
  role: AdminRole;
  permissions: AdminPermissions;
  invitedBy: string;
} | null> {
  const { data: invites, error } = await supabase
    .from('admin_invitations')
    .select('*')
    .ilike('email', params.email)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(5);

  if (error || !invites || invites.length === 0) {
    return null;
  }

  const nowMs = Date.now();
  for (const inv of invites) {
    const expiresAtMs = inv.expires_at ? Date.parse(String(inv.expires_at)) : null;
    const check = evaluateInvitationAcceptance({
      callerEmail: params.email,
      inviteEmail: String(inv.email || ''),
      inviteStatus: inv.status,
      inviteRole: inv.role,
      expiresAtMs: Number.isNaN(expiresAtMs ?? Number.NaN) ? null : expiresAtMs,
      existingAdminStatus: params.existingAdminStatus,
      nowMs,
    });

    if (check.allowed === false) {
      if (check.reason === 'INVITE_EXPIRED') {
        await supabase
          .from('admin_invitations')
          .update({ status: 'expired' })
          .eq('id', inv.id);
      } else if (check.reason === 'ADMIN_REVOKED_OR_DISABLED') {
        throw new ApiError(403, 'ADMIN_REVOKED_OR_DISABLED', 'Administrator account is revoked or disabled.');
      }
      continue;
    }

    const acceptedRole = check.role;
    const cleanPermissions = sanitizeAdminPermissions(inv.permissions, acceptedRole);
    const nowIso = new Date().toISOString();

    const { error: acceptError } = await supabase
      .from('admin_invitations')
      .update({ status: 'accepted' })
      .eq('id', inv.id)
      .eq('status', 'pending');

    if (acceptError) continue;

    const resolvedDisplayName =
      String(inv.display_name || '').trim() || params.displayName || params.email.split('@')[0];

    const { error: upsertErr } = await supabase.from('admin_users').upsert(
      {
        uid: params.uid,
        email: params.email,
        display_name: resolvedDisplayName.slice(0, 120),
        role: acceptedRole,
        status: 'active',
        permissions: cleanPermissions,
        invited_by: String(inv.invited_by_email || ''),
        updated_at: nowIso,
        last_login_at: nowIso,
      },
      { onConflict: 'uid' }
    );

    if (upsertErr) {
      throw new ApiError(500, 'ADMIN_ACTIVATION_FAILED', upsertErr.message);
    }

    await writeAuditLog(
      supabase,
      {
        actorUid: params.uid,
        actorEmail: params.email,
        actorRole: acceptedRole,
        action: 'ADMIN_INVITATION_ACCEPTED',
        targetType: 'admin_users',
        targetId: params.uid,
        summary: `${params.email} accepted role ${acceptedRole}`,
      },
      { critical: true }
    );

    return {
      role: acceptedRole,
      permissions: cleanPermissions,
      invitedBy: String(inv.invited_by_email || ''),
    };
  }

  return null;
}

export async function verifyAdminRequest(
  req: ApiRequest,
  options?: VerifyAdminOptions
): Promise<AuthenticatedAdmin> {
  const authHeader = getHeader(req, 'authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Missing Bearer access token.');
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Empty access token.');
  }

  const supabase = getSupabaseAdmin();
  const { data: userData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !userData?.user) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired Supabase session.');
  }

  const user = userData.user;
  const email = (user.email || '').trim().toLowerCase();
  const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
  if (!email || !emailVerified) {
    throw new ApiError(403, 'EMAIL_NOT_VERIFIED', 'Verified email address required.');
  }

  const bannedUntil = (user as { banned_until?: string | null }).banned_until;
  if (bannedUntil && Date.parse(bannedUntil) > Date.now()) {
    throw new ApiError(403, 'USER_DISABLED', 'User account is disabled.');
  }

  const appMeta = (user.app_metadata || {}) as { provider?: string; providers?: string[] };
  const providerIds = Array.isArray(appMeta.providers)
    ? appMeta.providers
    : appMeta.provider
      ? [appMeta.provider]
      : ['email'];

  const displayName = getUserDisplayName(user);
  let admin: AuthenticatedAdmin;

  if (isPrimaryOwnerEmail(email)) {
    admin = await resolveOrBootstrapPrimaryOwner(supabase, {
      uid: user.id,
      email,
      displayName,
      emailVerified,
      providerIds,
    });
  } else {
    const { data: existingAdmin, error: adminErr } = await supabase
      .from('admin_users')
      .select('*')
      .eq('uid', user.id)
      .maybeSingle();

    if (adminErr) {
      throw new ApiError(500, 'ADMIN_LOOKUP_FAILED', adminErr.message);
    }

    if (!existingAdmin) {
      const accepted = await acceptMatchingPendingInvitation(supabase, {
        uid: user.id,
        email,
        displayName,
      });
      if (!accepted) {
        throw new ApiError(403, 'NOT_AUTHORIZED_ADMIN', 'No active administrator access for this account.');
      }
      admin = {
        uid: user.id,
        email,
        displayName,
        role: accepted.role,
        permissions: accepted.permissions,
        isPrimaryOwner: false,
      };
    } else {
      if (existingAdmin.status === 'revoked' || existingAdmin.status === 'disabled') {
        throw new ApiError(403, 'ADMIN_DISABLED', 'Administrator access is disabled or revoked.');
      }
      const role = String(existingAdmin.role || 'SUPPORT_VIEWER') as AdminRole;
      const permissions = sanitizeAdminPermissions(existingAdmin.permissions, role);
      await supabase
        .from('admin_users')
        .update({ last_login_at: new Date().toISOString() })
        .eq('uid', user.id);

      admin = {
        uid: user.id,
        email,
        displayName: String(existingAdmin.display_name || displayName),
        role,
        permissions,
        isPrimaryOwner: false,
      };
    }
  }

  if (options?.requireOwner && admin.role !== 'OWNER') {
    throw new ApiError(403, 'OWNER_REQUIRED', 'Owner privilege required.');
  }
  if (
    options?.requiredPermission &&
    admin.role !== 'OWNER' &&
    !admin.permissions[options.requiredPermission]
  ) {
    throw new ApiError(
      403,
      'PERMISSION_DENIED',
      `Permission ${options.requiredPermission} required.`
    );
  }

  return admin;
}
