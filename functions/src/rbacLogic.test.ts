import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateInvitationAcceptance,
  evaluateOwnerBootstrap,
  isPrimaryOwnerEmail,
  isValidDelegatedRole,
  isValidDocId,
  isValidInviteEmail,
  PRIMARY_OWNER_EMAIL,
  sanitizeAdminPermissions,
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

test('evaluateOwnerBootstrap enforces one-time initialization, verified email, and Google provider', () => {
  const firstInit = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['google.com'],
    lockExists: false,
  });
  assert.deepEqual(firstInit, { allowed: true });

  const repeatCallSameUid = evaluateOwnerBootstrap({
    callerUid: 'uid-owner-1',
    callerEmail: 'Alaa.moagaza2016@gmail.com',
    emailVerified: true,
    userDisabled: false,
    providerIds: ['google.com'],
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
    providerIds: ['google.com'],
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
    providerIds: ['password'],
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
    providerIds: ['google.com'],
    lockExists: false,
  });
  assert.deepEqual(disabledAccount, {
    allowed: false,
    code: 'permission-denied',
    reason: 'USER_DISABLED',
  });
});

test('invite validation forbids inviting primary owner or invalid emails/roles', () => {
  assert.equal(isValidInviteEmail(PRIMARY_OWNER_EMAIL), false);
  assert.equal(isValidInviteEmail('not-an-email'), false);
  assert.equal(isValidInviteEmail('manager@example.com'), true);
  assert.equal(isValidDelegatedRole('OWNER'), false);
  assert.equal(isValidDelegatedRole('SUPER_ADMIN'), false);
  assert.equal(isValidDelegatedRole('MANAGER'), true);
  assert.equal(isValidDelegatedRole('CATALOG_EDITOR'), true);
});

test('sanitizeAdminPermissions strips unknown keys and prevents manageAdmins escalation on delegated roles', () => {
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

  const ownerPerms = sanitizeAdminPermissions({}, 'OWNER');
  assert.equal(ownerPerms.manageAdmins, true);
  assert.equal(ownerPerms.viewAuditLogs, true);
});

test('evaluateInvitationAcceptance rejects expired, mismatched, invalid-role, or revoked invites', () => {
  const now = Date.UTC(2026, 6, 1, 12, 0, 0);

  const ok = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: now + 60_000,
    nowMs: now,
  });
  assert.equal(ok.allowed, true);

  const expired = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: now - 1,
    nowMs: now,
  });
  assert.deepEqual(expired, { allowed: false, reason: 'INVITE_EXPIRED' });

  const missingExpiry = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: null,
    nowMs: now,
  });
  assert.deepEqual(missingExpiry, { allowed: false, reason: 'INVITE_EXPIRY_INVALID' });

  const invalidExpiry = evaluateInvitationAcceptance({
    callerEmail: 'mgr@example.com',
    inviteEmail: 'mgr@example.com',
    inviteStatus: 'pending',
    inviteRole: 'MANAGER',
    expiresAtMs: Number.NaN,
    nowMs: now,
  });
  assert.deepEqual(invalidExpiry, { allowed: false, reason: 'INVITE_EXPIRY_INVALID' });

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
    nextRole: 'ORDER_MANAGER',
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
