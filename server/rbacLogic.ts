export const PRIMARY_OWNER_EMAIL = (
  process.env.ADMIN_PRIMARY_OWNER_EMAIL || 'alaa.moagaza2016@gmail.com'
)
  .trim()
  .toLowerCase();

export const DELEGATED_ADMIN_ROLES = [
  'MANAGER',
  'SALES_EMPLOYEE',
  'WAREHOUSE_EMPLOYEE',
  'ACCOUNTANT',
  'DRIVER',
  'CATALOG_EDITOR',
  'ORDER_MANAGER',
  'SUPPORT_VIEWER',
] as const;

export const ALL_ADMIN_ROLES = ['OWNER', ...DELEGATED_ADMIN_ROLES] as const;

export type AdminRole = (typeof ALL_ADMIN_ROLES)[number];
export type DelegatedAdminRole = (typeof DELEGATED_ADMIN_ROLES)[number];

export const ADMIN_PERMISSION_KEYS = [
  'manageProducts',
  'managePrices',
  'manageCategories',
  'managePromotions',
  'manageOrders',
  'manageHomepage',
  'manageAppearance',
  'manageStoreSettings',
  'manageAdmins',
  'viewAuditLogs',
] as const;

export type AdminPermissionKey = (typeof ADMIN_PERMISSION_KEYS)[number];
export type AdminPermissions = Record<AdminPermissionKey, boolean>;

export const FULL_OWNER_PERMISSIONS: AdminPermissions = {
  manageProducts: true,
  managePrices: true,
  manageCategories: true,
  managePromotions: true,
  manageOrders: true,
  manageHomepage: true,
  manageAppearance: true,
  manageStoreSettings: true,
  manageAdmins: true,
  viewAuditLogs: true,
};

export const NO_ADMIN_PERMISSIONS: AdminPermissions = {
  manageProducts: false,
  managePrices: false,
  manageCategories: false,
  managePromotions: false,
  manageOrders: false,
  manageHomepage: false,
  manageAppearance: false,
  manageStoreSettings: false,
  manageAdmins: false,
  viewAuditLogs: false,
};

export const DEFAULT_ROLE_ADMIN_PERMISSIONS: Record<AdminRole, AdminPermissions> = {
  OWNER: { ...FULL_OWNER_PERMISSIONS },
  MANAGER: {
    manageProducts: true,
    managePrices: true,
    manageCategories: true,
    managePromotions: true,
    manageOrders: true,
    manageHomepage: true,
    manageAppearance: true,
    manageStoreSettings: true,
    manageAdmins: false,
    viewAuditLogs: false,
  },
  SALES_EMPLOYEE: {
    ...NO_ADMIN_PERMISSIONS,
    manageOrders: true,
  },
  WAREHOUSE_EMPLOYEE: {
    ...NO_ADMIN_PERMISSIONS,
    manageProducts: true,
    manageCategories: true,
    manageOrders: true,
  },
  ACCOUNTANT: {
    ...NO_ADMIN_PERMISSIONS,
    viewAuditLogs: true,
  },
  DRIVER: { ...NO_ADMIN_PERMISSIONS },
  CATALOG_EDITOR: {
    manageProducts: true,
    managePrices: true,
    manageCategories: true,
    managePromotions: true,
    manageOrders: false,
    manageHomepage: true,
    manageAppearance: false,
    manageStoreSettings: false,
    manageAdmins: false,
    viewAuditLogs: false,
  },
  ORDER_MANAGER: {
    ...NO_ADMIN_PERMISSIONS,
    manageOrders: true,
  },
  SUPPORT_VIEWER: {
    ...NO_ADMIN_PERMISSIONS,
    manageOrders: true,
  },
};

export const SAFE_DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRIVER_PHONE_REGEX = /^[0-9+\-\s()]{6,30}$/;

export function getPrimaryOwnerEmail(): string {
  return (process.env.ADMIN_PRIMARY_OWNER_EMAIL || PRIMARY_OWNER_EMAIL)
    .trim()
    .toLowerCase();
}

export function isValidDocId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_DOC_ID_REGEX.test(id);
}

export function isPrimaryOwnerEmail(email: unknown): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === getPrimaryOwnerEmail();
}

export function isValidAdminRole(role: unknown): role is AdminRole {
  return (
    typeof role === 'string' &&
    (ALL_ADMIN_ROLES as readonly string[]).includes(role)
  );
}

export function isValidDelegatedRole(role: unknown): role is DelegatedAdminRole {
  return (
    typeof role === 'string' &&
    (DELEGATED_ADMIN_ROLES as readonly string[]).includes(role)
  );
}

export function isValidInviteEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (normalized.length < 5 || normalized.length > 160) return false;
  if (!BASIC_EMAIL_REGEX.test(normalized)) return false;
  return !isPrimaryOwnerEmail(normalized);
}

export function sanitizeAdminPermissions(raw: unknown, role: AdminRole): AdminPermissions {
  if (role === 'OWNER') {
    return { ...FULL_OWNER_PERMISSIONS };
  }
  if (role === 'DRIVER') {
    return { ...NO_ADMIN_PERMISSIONS };
  }
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const clean = {} as AdminPermissions;
  for (const key of ADMIN_PERMISSION_KEYS) {
    clean[key] = key === 'manageAdmins' ? false : source[key] === true;
  }
  return clean;
}

export function getDefaultPermissionsForRole(role: AdminRole): AdminPermissions {
  return { ...DEFAULT_ROLE_ADMIN_PERMISSIONS[role] };
}

export function validateDriverProvisioningInput(params: {
  role: AdminRole;
  displayName?: unknown;
  driverPhone?: unknown;
  driverVehicleInfo?: unknown;
  requireFieldsForDriver: boolean;
}):
  | {
      valid: true;
      displayName: string;
      driverPhone: string;
      driverVehicleInfo: string;
    }
  | {
      valid: false;
      code: 'DRIVER_PROVISIONING_FIELDS_REQUIRED' | 'INVALID_DRIVER_PHONE';
      message: string;
    } {
  const displayName =
    typeof params.displayName === 'string' ? params.displayName.trim().slice(0, 120) : '';
  const driverPhone =
    typeof params.driverPhone === 'string' ? params.driverPhone.trim().slice(0, 30) : '';
  const driverVehicleInfo =
    typeof params.driverVehicleInfo === 'string'
      ? params.driverVehicleInfo.trim().slice(0, 160)
      : '';

  if (driverPhone) {
    const digitsCount = driverPhone.replace(/\D/g, '').length;
    if (!DRIVER_PHONE_REGEX.test(driverPhone) || digitsCount < 6) {
      return {
        valid: false,
        code: 'INVALID_DRIVER_PHONE',
        message: 'Valid driver phone number (at least 6 digits) is required.',
      };
    }
  }

  if (params.role === 'DRIVER' && params.requireFieldsForDriver) {
    if (!displayName || !driverPhone) {
      return {
        valid: false,
        code: 'DRIVER_PROVISIONING_FIELDS_REQUIRED',
        message: 'Driver full name and phone number are required when provisioning a DRIVER account.',
      };
    }
  }

  return {
    valid: true,
    displayName,
    driverPhone,
    driverVehicleInfo,
  };
}

export function validateOwnerUidPin(lockedOwnerUid: unknown, callerUid: string): boolean {
  if (typeof lockedOwnerUid !== 'string' || !lockedOwnerUid.trim()) {
    return false;
  }
  if (typeof callerUid !== 'string' || !callerUid.trim()) {
    return false;
  }
  return lockedOwnerUid.trim() === callerUid.trim();
}

export interface OwnerBootstrapCheckInput {
  callerUid: string;
  callerEmail: unknown;
  emailVerified: boolean;
  userDisabled: boolean;
  providerIds: string[];
  lockExists: boolean;
  lockedOwnerUid?: unknown;
}

export type OwnerBootstrapCheckResult =
  | { allowed: true }
  | {
      allowed: false;
      code: 'permission-denied' | 'already-exists' | 'failed-precondition';
      reason:
        | 'NOT_PRIMARY_OWNER_EMAIL'
        | 'EMAIL_NOT_VERIFIED'
        | 'USER_DISABLED'
        | 'UNTRUSTED_PROVIDER'
        | 'ALREADY_INITIALIZED';
    };

export function evaluateOwnerBootstrap(
  input: OwnerBootstrapCheckInput
): OwnerBootstrapCheckResult {
  if (!input.emailVerified) {
    return { allowed: false, code: 'permission-denied', reason: 'EMAIL_NOT_VERIFIED' };
  }
  if (!isPrimaryOwnerEmail(input.callerEmail)) {
    return { allowed: false, code: 'permission-denied', reason: 'NOT_PRIMARY_OWNER_EMAIL' };
  }
  if (input.userDisabled) {
    return { allowed: false, code: 'permission-denied', reason: 'USER_DISABLED' };
  }
  const hasTrustedProvider = input.providerIds.some(
    (p) => p === 'google' || p === 'google.com' || p === 'email'
  );
  if (!hasTrustedProvider) {
    return { allowed: false, code: 'permission-denied', reason: 'UNTRUSTED_PROVIDER' };
  }
  if (input.lockExists) {
    return { allowed: false, code: 'already-exists', reason: 'ALREADY_INITIALIZED' };
  }
  return { allowed: true };
}

export interface InvitationAcceptanceCheckInput {
  callerEmail: string;
  inviteEmail: string;
  inviteStatus: unknown;
  inviteRole: unknown;
  expiresAtMs: number | null;
  existingAdminStatus?: unknown;
  driverPhone?: unknown;
  nowMs?: number;
}

export type InvitationAcceptanceCheckResult =
  | { allowed: true; role: DelegatedAdminRole }
  | {
      allowed: false;
      reason:
        | 'INVITE_NOT_PENDING'
        | 'INVITE_EMAIL_MISMATCH'
        | 'INVITE_EXPIRED'
        | 'INVITE_INVALID_ROLE'
        | 'ADMIN_REVOKED_OR_DISABLED'
        | 'DRIVER_PHONE_REQUIRED';
    };

export function evaluateInvitationAcceptance(
  input: InvitationAcceptanceCheckInput
): InvitationAcceptanceCheckResult {
  const nowMs = input.nowMs ?? Date.now();
  if (input.inviteStatus !== 'pending') {
    return { allowed: false, reason: 'INVITE_NOT_PENDING' };
  }
  if (
    input.callerEmail.trim().toLowerCase() !==
    input.inviteEmail.trim().toLowerCase()
  ) {
    return { allowed: false, reason: 'INVITE_EMAIL_MISMATCH' };
  }
  if (input.expiresAtMs !== null && Number.isFinite(input.expiresAtMs) && nowMs > input.expiresAtMs) {
    return { allowed: false, reason: 'INVITE_EXPIRED' };
  }
  if (!isValidDelegatedRole(input.inviteRole)) {
    return { allowed: false, reason: 'INVITE_INVALID_ROLE' };
  }
  if (
    input.existingAdminStatus === 'revoked' ||
    input.existingAdminStatus === 'disabled'
  ) {
    return { allowed: false, reason: 'ADMIN_REVOKED_OR_DISABLED' };
  }
  if (input.inviteRole === 'DRIVER' && input.driverPhone !== undefined) {
    const phone = typeof input.driverPhone === 'string' ? input.driverPhone.trim() : '';
    if (!phone) {
      return { allowed: false, reason: 'DRIVER_PHONE_REQUIRED' };
    }
  }
  return { allowed: true, role: input.inviteRole };
}

export function validateRoleUpdateInput(params: {
  actorUid: string;
  targetUid: unknown;
  targetEmail: unknown;
  nextRole: unknown;
  nextStatus: unknown;
}):
  | {
      valid: true;
      targetUid: string;
      role: DelegatedAdminRole;
      status: 'active' | 'disabled';
    }
  | {
      valid: false;
      code: 'invalid-argument' | 'failed-precondition';
      message: string;
    } {
  if (!isValidDocId(params.targetUid)) {
    return { valid: false, code: 'invalid-argument', message: 'Valid targetUid required.' };
  }
  if (params.targetUid === params.actorUid) {
    return {
      valid: false,
      code: 'failed-precondition',
      message: 'Owner cannot modify or disable their own account.',
    };
  }
  if (isPrimaryOwnerEmail(params.targetEmail)) {
    return {
      valid: false,
      code: 'failed-precondition',
      message: 'Primary owner cannot be modified or disabled.',
    };
  }
  if (!isValidDelegatedRole(params.nextRole)) {
    return { valid: false, code: 'invalid-argument', message: 'Invalid delegated admin role.' };
  }
  const status =
    params.nextStatus === undefined || params.nextStatus === 'active'
      ? 'active'
      : params.nextStatus === 'disabled'
        ? 'disabled'
        : null;
  if (!status) {
    return { valid: false, code: 'invalid-argument', message: 'Invalid admin status.' };
  }
  return {
    valid: true,
    targetUid: params.targetUid,
    role: params.nextRole,
    status,
  };
}

export function validateRevokeInput(params: {
  actorUid: string;
  targetUid?: unknown;
  invitationId?: unknown;
  targetEmail?: unknown;
}):
  | { valid: true; mode: 'invitation'; id: string }
  | { valid: true; mode: 'user'; id: string }
  | {
      valid: false;
      code: 'invalid-argument' | 'failed-precondition';
      message: string;
    } {
  if (params.invitationId !== undefined && params.invitationId !== '') {
    if (!isValidDocId(params.invitationId)) {
      return { valid: false, code: 'invalid-argument', message: 'Valid invitationId required.' };
    }
    return { valid: true, mode: 'invitation', id: params.invitationId };
  }
  if (!isValidDocId(params.targetUid)) {
    return {
      valid: false,
      code: 'invalid-argument',
      message: 'Valid targetUid or invitationId required.',
    };
  }
  if (params.targetUid === params.actorUid) {
    return {
      valid: false,
      code: 'failed-precondition',
      message: 'Administrator cannot revoke their own account.',
    };
  }
  if (isPrimaryOwnerEmail(params.targetEmail)) {
    return {
      valid: false,
      code: 'failed-precondition',
      message: 'Primary owner cannot be revoked.',
    };
  }
  return { valid: true, mode: 'user', id: params.targetUid };
}
