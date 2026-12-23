import type { SupabaseClient } from '@supabase/supabase-js';
import { ApiError, getHeader, type ApiRequest } from './httpTypes';
import {
  evaluateOwnerBootstrap,
  FULL_OWNER_PERMISSIONS,
  getPrimaryOwnerEmail,
  isPrimaryOwnerEmail,
  isValidAdminRole,
  isValidDelegatedRole,
  sanitizeAdminPermissions,
  type AdminPermissionKey,
  type AdminPermissions,
  type AdminRole,
} from './rbacLogic';
import { getSupabaseAdmin } from './supabaseAdmin';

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

function mapOwnerBootstrapRpcError(error: { message?: string }): never {
  const msg = String(error?.message || 'Owner bootstrap failed.');
  if (msg.includes('PRIMARY_OWNER_UID_MISMATCH')) {
    throw new ApiError(403, 'PRIMARY_OWNER_UID_MISMATCH', 'Primary owner already locked to another UID.');
  }
  if (msg.includes('NOT_PRIMARY_OWNER_EMAIL')) {
    throw new ApiError(403, 'BOOTSTRAP_NOT_PRIMARY_OWNER_EMAIL', 'Account is not the designated primary owner.');
  }
  throw new ApiError(500, 'OWNER_BOOTSTRAP_FAILED', msg);
}

function mapInviteAcceptRpcError(error: { message?: string }): never {
  const msg = String(error?.message || 'Invitation acceptance failed.');
  if (msg.includes('ADMIN_REVOKED_OR_DISABLED')) {
    throw new ApiError(403, 'ADMIN_REVOKED_OR_DISABLED', 'Administrator account is revoked or disabled.');
  }
  if (msg.includes('ADMIN_EMAIL_UID_CONFLICT')) {
    throw new ApiError(409, 'ADMIN_EMAIL_UID_CONFLICT', 'Email is already bound to another administrator account.');
  }
  if (msg.includes('DRIVER_PHONE_REQUIRED')) {
    throw new ApiError(
      409,
      'DRIVER_PHONE_REQUIRED',
      'Driver invitation is missing required phone information.'
    );
  }
  throw new ApiError(500, 'ADMIN_ACTIVATION_FAILED', msg);
}

async function resolveOrBootstrapPrimaryOwner(
  supabase: Pick<SupabaseClient, 'rpc'>,
  params: {
    uid: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
    providerIds: string[];
  }
): Promise<AuthenticatedAdmin> {
  const { uid, email, displayName, emailVerified, providerIds } = params;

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

  const { data, error } = await supabase.rpc('bootstrap_primary_owner_atomic', {
    p_actor_uid: uid,
    p_email: email,
    p_display_name: displayName,
    p_expected_owner_email: getPrimaryOwnerEmail(),
  });

  if (error) {
    mapOwnerBootstrapRpcError(error);
  }

  const payload = (data || {}) as { displayName?: string };
  return {
    uid,
    email,
    displayName: String(payload.displayName || displayName || email.split('@')[0] || 'Owner'),
    role: 'OWNER',
    permissions: { ...FULL_OWNER_PERMISSIONS },
    isPrimaryOwner: true,
  };
}

async function acceptMatchingPendingInvitation(
  supabase: Pick<SupabaseClient, 'rpc'>,
  params: {
    uid: string;
    email: string;
    displayName: string;
  }
): Promise<{
  role: AdminRole;
  permissions: AdminPermissions;
  displayName: string;
  invitedBy: string;
} | null> {
  const { data, error } = await supabase.rpc('accept_admin_invitation_atomic', {
    p_actor_uid: params.uid,
    p_email: params.email,
    p_display_name: params.displayName,
  });

  if (error) {
    mapInviteAcceptRpcError(error);
  }

  const res = (data || {}) as {
    accepted?: boolean;
    role?: unknown;
    permissions?: unknown;
    displayName?: unknown;
    invitedBy?: unknown;
  };

  if (!res.accepted) {
    return null;
  }

  if (!isValidDelegatedRole(res.role)) {
    throw new ApiError(403, 'INVITE_INVALID_ROLE', 'Accepted invitation has an unsupported role.');
  }

  const acceptedRole = res.role;
  const cleanPermissions = sanitizeAdminPermissions(res.permissions, acceptedRole);

  return {
    role: acceptedRole,
    permissions: cleanPermissions,
    displayName: String(res.displayName || params.displayName || params.email.split('@')[0] || ''),
    invitedBy: String(res.invitedBy || ''),
  };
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
        displayName: accepted.displayName,
        role: accepted.role,
        permissions: accepted.permissions,
        isPrimaryOwner: false,
      };
    } else {
      if (existingAdmin.status === 'revoked' || existingAdmin.status === 'disabled') {
        throw new ApiError(403, 'ADMIN_DISABLED', 'Administrator access is disabled or revoked.');
      }
      const rawRole = existingAdmin.role;
      if (!isValidAdminRole(rawRole)) {
        throw new ApiError(403, 'INVALID_ADMIN_ROLE', 'Unsupported administrator role.');
      }
      const role = rawRole;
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
