import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DELEGATED_ADMIN_ROLES,
  evaluateInvitationAcceptance,
  evaluateOwnerBootstrap,
  getDefaultPermissionsForRole,
  isPrimaryOwnerEmail,
  isValidAdminRole,
  isValidDelegatedRole,
  isValidDocId,
  isValidInviteEmail,
  NO_ADMIN_PERMISSIONS,
  PRIMARY_OWNER_EMAIL,
  sanitizeAdminPermissions,
  validateDriverProvisioningInput,
  validateOwnerUidPin,
  validateRevokeInput,
  validateRoleUpdateInput,
} from './rbacLogic';

test('primary owner email & UID pin validation fail closed and block takeover attempts', () => {
  assert.equal(isPrimaryOwnerEmail('Alaa.moagaza2016@gmail.com'), true);
  assert.equal(isPrimaryOwnerEmail('other@gmail.com'), false);
  assert.equal(validateOwnerUidPin(undefined, 'uid-owner-1'), false);
  assert.equal(validateOwnerUidPin('', 'uid-owner-1'), false);
  assert.equal(validateOwnerUidPin('uid-owner-1', 'uid-owner-1'), true);
  assert.equal(validateOwnerUidPin('uid-owner-1', 'uid-attacker-2'), false);
});

test('evaluateOwnerBootstrap enforces one-time initialization, verified email, and trusted Supabase providers', () => {
  const firstInitGoogle = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['google'],
    lockExists: false,
  });
  assert.deepEqual(firstInitGoogle, { allowed: true });

  const firstInitEmail = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['email'],
    lockExists: false,
  });
  assert.deepEqual(firstInitEmail, { allowed: true });

  const repeatCallSameUid = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['google'],
    lockExists: true,
    lockedOwnerUid: 'uid-owner-1',
  });
  assert.deepEqual(repeatCallSameUid, {
    allowed: false,
    code: 'already-exists',
    reason: 'ALREADY_INITIALIZED',
  });

  const nonOwner = evaluateOwnerBootstrap({
    callerUid: 'uid-other',
    callerEmail: 'other@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['google'],
    lockExists: false,
  });
  assert.deepEqual(nonOwner, {
    allowed: false,
    code: 'permission-denied',
    reason: 'NOT_PRIMARY_OWNER_EMAIL',
  });

  const untrustedProvider = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['anonymous'],
    lockExists: false,
  });
  assert.deepEqual(untrustedProvider, {
    allowed: false,
    code: 'permission-denied',
    reason: 'UNTRUSTED_PROVIDER',
  });

  const disabledAccount = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: true,
    providerIds: ['email'],
    lockExists: false,
  });
  assert.deepEqual(disabledAccount, {
    allowed: false,
    code: 'permission-denied',
    reason: 'USER_DISABLED',
  });
});

test('invite validation supports ERP & legacy delegated roles while forbidding primary owner and invalid roles', () => {
  assert.equal(isValidInviteEmail(PRIMARY_OWNER_EMAIL), false);
  assert.equal(isValidInviteEmail('not-an-email'), false);
  assert.equal(isValidInviteEmail('manager@example.com'), true);
  assert.equal(isValidDelegatedRole('OWNER'), false);
  assert.equal(isValidAdminRole('OWNER'), true);
  assert.equal(isValidDelegatedRole('SUPER_ADMIN'), false);
  assert.equal(isValidAdminRole('SUPER_ADMIN'), false);

  for (const role of [
    'MANAGER',
    'SALES_EMPLOYEE',
    'WAREHOUSE_EMPLOYEE',
    'ACCOUNTANT',
    'DRIVER',
    'CATALOG_EDITOR',
    'ORDER_MANAGER',
    'SUPPORT_VIEWER',
  ] as const) {
    assert.equal(DELEGATED_ADMIN_ROLES.includes(role), true);
    assert.equal(isValidDelegatedRole(role), true);
    assert.equal(isValidAdminRole(role), true);
  }
});

test('sanitizeAdminPermissions enforces zero storefront permissions for DRIVER and strips manageAdmins on delegated roles', () => {
  const sanitized = sanitizeAdminPermissions(
    {
      manageProducts: true,
      manageOrders: true,
      manageAdmins: true,
      arbitraryInjectedFlag: true,
    },
    'MANAGER'
  );
  assert.equal(sanitized.manageProducts, true);
  assert.equal(sanitized.manageOrders, true);
  assert.equal(sanitized.manageAdmins, false);
  assert.equal('arbitraryInjectedFlag' in sanitized, false);

  const driverPerms = sanitizeAdminPermissions(
    {
      manageProducts: true,
      manageOrders: true,
      managePrices: true,
      manageAdmins: true,
      viewAuditLogs: true,
    },
    'DRIVER'
  );
  assert.deepEqual(driverPerms, NO_ADMIN_PERMISSIONS);
  assert.deepEqual(getDefaultPermissionsForRole('DRIVER'), NO_ADMIN_PERMISSIONS);
  assert.equal(getDefaultPermissionsForRole('WAREHOUSE_EMPLOYEE').manageProducts, true);
  assert.equal(getDefaultPermissionsForRole('SALES_EMPLOYEE').manageOrders, true);
  assert.equal(getDefaultPermissionsForRole('ACCOUNTANT').viewAuditLogs, true);

  const ownerPerms = sanitizeAdminPermissions({}, 'OWNER');
  assert.equal(ownerPerms.manageAdmins, true);
  assert.equal(ownerPerms.viewAuditLogs, true);
});

test('validateDriverProvisioningInput enforces required driver name and valid phone when provisioning a DRIVER', () => {
  const missingFields = validateDriverProvisioningInput({
    role: 'DRIVER',
    displayName: '   ',
    driverPhone: '',
    requireFieldsForDriver: true,
  });
  assert.equal(missingFields.valid, false);
  if (!missingFields.valid) {
    assert.equal(missingFields.code, 'DRIVER_PROVISIONING_FIELDS_REQUIRED');
  }

  const badPhone = validateDriverProvisioningInput({
    role: 'DRIVER',
    displayName: 'سائق التوصيل',
    driverPhone: '123',
    requireFieldsForDriver: true,
  });
  assert.equal(badPhone.valid, false);
  if (!badPhone.valid) {
    assert.equal(badPhone.code, 'INVALID_DRIVER_PHONE');
  }

  const okDriver = validateDriverProvisioningInput({
    role: 'DRIVER',
    displayName: ' حسن محمد ',
    driverPhone: ' 01012345678 ',
    driverVehicleInfo: ' فان جامبو ',
    requireFieldsForDriver: true,
  });
  assert.deepEqual(okDriver, {
    valid: true,
    displayName: 'حسن محمد',
    driverPhone: '01012345678',
    driverVehicleInfo: 'فان جامبو',
  });
});

test('evaluateInvitationAcceptance supports ERP roles and rejects expired, mismatched, invalid-role, missing-driver-phone, or revoked invites', () => {
  const now = Date.UTC(2026, 6, 1, 12, 0, 0);

  for (const role of ['MANAGER', 'SALES_EMPLOYEE', 'WAREHOUSE_EMPLOYEE', 'ACCOUNTANT', 'DRIVER'] as const) {
    const ok = evaluateInvitationAcceptance({
      callerEmail: `${role.toLowerCase()}@example.com`,
      inviteEmail: `${role.toLowerCase()}@example.com`,
      inviteStatus: 'pending',
      inviteRole: role,
      expiresAtMs: now + 60_000,
      driverPhone: role === 'DRIVER' ? '01098765432' : undefined,
      nowMs: now,
    });
    assert.deepEqual(ok, { allowed: true, role });
  }

  const driverMissingPhone = evaluateInvitationAcceptance({
    callerEmail: 'drv@example.com',
    inviteEmail: 'drv@example.com',
    inviteStatus: 'pending',
    inviteRole: 'DRIVER',
    expiresAtMs: now + 60_000,
    driverPhone: '',
    nowMs: now,
  });
  assert.deepEqual(driverMissingPhone, { allowed: false, reason: 'DRIVER_PHONE_REQUIRED' });

  const expired = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: now - 1,
    nowMs: now,
  });
  assert.deepEqual(expired, { allowed: false, reason: 'INVITE_EXPIRED' });

  const mismatch = evaluateInvitationAcceptance({
    callerEmail: 'attacker@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: now + 60_000,
    nowMs: now,
  });
  assert.deepEqual(mismatch, { allowed: false, reason: 'INVITE_EMAIL_MISMATCH' });

  const ownerEscalation = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'OWNER',
    expiresAtMs: now + 60_000,
    nowMs: now,
  });
  assert.deepEqual(ownerEscalation, { allowed: false, reason: 'INVITE_INVALID_ROLE' });

  const revokedReaccept = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: now + 60_000,
    existingAdminStatus: 'revoked',
    nowMs: now,
  });
  assert.deepEqual(revokedReaccept, { allowed: false, reason: 'ADMIN_REVOKED_OR_DISABLED' });

  const disabledReaccept = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'WAREHOUSE_EMPLOYEE',
    expiresAtMs: now + 60_000,
    existingAdminStatus: 'disabled',
    nowMs: now,
  });
  assert.deepEqual(disabledReaccept, { allowed: false, reason: 'ADMIN_REVOKED_OR_DISABLED' });
});

test('validateRoleUpdateInput and validateRevokeInput prevent self-lock, primary owner mutation, and OWNER escalation', () => {
  const selfModify = validateRoleUpdateInput({
    actorUid: 'uid-1',
    targetUid: 'uid-1',
    targetEmail: 'mgr@example.com',
    nextRole: 'CATALOG_EDITOR',
    nextStatus: 'disabled',
  });
  assert.equal(selfModify.valid, false);

  const ownerPromote = validateRoleUpdateInput({
    actorUid: 'uid-owner',
    targetUid: 'uid-2',
    targetEmail: 'mgr@example.com',
    nextRole: 'OWNER',
    nextStatus: 'active',
  });
  assert.equal(ownerPromote.valid, false);

  const primaryDemote = validateRoleUpdateInput({
    actorUid: 'uid-owner-2',
    targetUid: 'uid-owner',
    targetEmail: PRIMARY_OWNER_EMAIL,
    nextRole: 'SUPPORT_VIEWER',
    nextStatus: 'disabled',
  });
  assert.equal(primaryDemote.valid, false);

  const validUpdate = validateRoleUpdateInput({
    actorUid: 'uid-owner',
    targetUid: 'uid-2',
    targetEmail: 'mgr@example.com',
    nextRole: 'WAREHOUSE_EMPLOYEE',
    nextStatus: 'active',
  });
  assert.equal(validUpdate.valid, true);

  const selfRevoke = validateRevokeInput({
    actorUid: 'uid-1',
    targetUid: 'uid-1',
    targetEmail: 'mgr@example.com',
  });
  assert.equal(selfRevoke.valid, false);

  const badDocId = validateRevokeInput({
    actorUid: 'uid-owner',
    invitationId: '../adminUsers/uid-owner',
  });
  assert.equal(badDocId.valid, false);
  assert.equal(isValidDocId('valid_id-123'), true);
  assert.equal(isValidDocId('../escape'), false);
});
