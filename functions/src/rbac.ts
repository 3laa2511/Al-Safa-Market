import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { writeAuditLog } from './audit';
import {
  evaluateInvitationAcceptance,
  evaluateOwnerBootstrap,
  FULL_OWNER_PERMISSIONS,
  INVITE_TTL_MS,
  isPrimaryOwnerEmail,
  isValidDelegatedRole,
  isValidInviteEmail,
  PRIMARY_OWNER_EMAIL,
  sanitizeAdminPermissions,
  validateOwnerUidPin,
  validateRevokeInput,
  validateRoleUpdateInput,
  type AdminPermissions,
  type AdminRole,
} from './rbacLogic';

export { PRIMARY_OWNER_EMAIL, type AdminRole, type AdminPermissions };

function requireVerifiedCaller(request: CallableRequest<unknown>) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const token = request.auth.token;
  if (!token.email_verified || typeof token.email !== 'string') {
    throw new HttpsError('permission-denied', 'Verified email required.');
  }
  return {
    uid: request.auth.uid,
    email: token.email.toLowerCase(),
    token,
  };
}

export async function isLockedPrimaryOwner(
  db: Firestore,
  uid: string,
  email: string
): Promise<boolean> {
  if (!isPrimaryOwnerEmail(email)) return false;
  const lockSnap = await db.collection('storeMeta').doc('ownerLock').get();
  if (!lockSnap.exists) return false;
  return validateOwnerUidPin(lockSnap.data()?.primaryOwnerUid, uid);
}

export async function requireOwner(db: Firestore, request: CallableRequest<unknown>) {
  const caller = requireVerifiedCaller(request);
  if (isPrimaryOwnerEmail(caller.email)) {
    const allowed = await isLockedPrimaryOwner(db, caller.uid, caller.email);
    if (!allowed) {
      throw new HttpsError('permission-denied', 'Primary owner lock missing or UID mismatch.');
    }
    return { ...caller, role: 'OWNER' as AdminRole };
  }
  const docSnap = await db.collection('adminUsers').doc(caller.uid).get();
  const data = docSnap.data();
  if (
    caller.token.isAdmin === true &&
    caller.token.adminRole === 'OWNER' &&
    data?.status === 'active' &&
    data?.role === 'OWNER'
  ) {
    return { ...caller, role: 'OWNER' as AdminRole };
  }
  throw new HttpsError('permission-denied', 'Owner privilege required.');
}

export function createRbacHandlers(db: Firestore) {
  const auth = getAuth();

  const bootstrapOwner = onCall(async (request) => {
    const caller = requireVerifiedCaller(request);
    const authUser = await auth.getUser(caller.uid);
    const providerIds = authUser.providerData.map((p) => p.providerId);

    const preCheck = evaluateOwnerBootstrap({
      callerUid: caller.uid,
      callerEmail: authUser.email ?? caller.email,
      emailVerified: Boolean(authUser.emailVerified && caller.token.email_verified),
      userDisabled: Boolean(authUser.disabled),
      providerIds,
      lockExists: false,
    });
    if (preCheck.allowed === false) {
      throw new HttpsError(preCheck.code, `Bootstrap rejected: ${preCheck.reason}`);
    }

    const lockRef = db.collection('storeMeta').doc('ownerLock');
    await db.runTransaction(async (tx) => {
      const lockSnap = await tx.get(lockRef);
      const txCheck = evaluateOwnerBootstrap({
        callerUid: caller.uid,
        callerEmail: authUser.email ?? caller.email,
        emailVerified: Boolean(authUser.emailVerified && caller.token.email_verified),
        userDisabled: Boolean(authUser.disabled),
        providerIds,
        lockExists: lockSnap.exists,
        lockedOwnerUid: lockSnap.data()?.primaryOwnerUid,
      });
      if (txCheck.allowed === false) {
        throw new HttpsError(txCheck.code, `Bootstrap rejected: ${txCheck.reason}`);
      }

      tx.create(lockRef, {
        primaryOwnerUid: caller.uid,
        primaryOwnerEmail: caller.email,
        lockedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(
        db.collection('adminUsers').doc(caller.uid),
        {
          uid: caller.uid,
          email: caller.email,
          role: 'OWNER',
          status: 'active',
          permissions: FULL_OWNER_PERMISSIONS,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          lastLoginAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    });

    await auth.setCustomUserClaims(caller.uid, {
      isAdmin: true,
      adminRole: 'OWNER',
      adminPermissions: FULL_OWNER_PERMISSIONS,
    });

    await writeAuditLog({
      db,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: 'OWNER',
      action: 'OWNER_BOOTSTRAPPED',
      targetType: 'adminUsers',
      targetId: caller.uid,
      summary: `Primary owner ${caller.email} initialized and pinned (one-time lock)`,
    });

    return { ok: true, role: 'OWNER', lockedUid: caller.uid };
  });

  const inviteAdmin = onCall<{
    email: string;
    displayName?: string;
    role: AdminRole;
    permissions: Record<string, boolean>;
  }>(async (request) => {
    const actor = await requireOwner(db, request);
    const rawEmail = request.data?.email;
    if (!isValidInviteEmail(rawEmail)) {
      throw new HttpsError('invalid-argument', 'Valid non-primary-owner email required.');
    }
    const targetEmail = rawEmail.trim().toLowerCase();

    const role = request.data?.role;
    if (!isValidDelegatedRole(role)) {
      throw new HttpsError('invalid-argument', 'Invalid target role.');
    }

    const sanitizedPermissions = sanitizeAdminPermissions(request.data?.permissions, role);
    const displayName =
      typeof request.data?.displayName === 'string'
        ? request.data.displayName.trim().slice(0, 120)
        : '';

    const existingPending = await db
      .collection('adminInvitations')
      .where('email', '==', targetEmail)
      .where('status', '==', 'pending')
      .get();

    const inviteRef = db.collection('adminInvitations').doc();
    const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_TTL_MS);

    const batch = db.batch();
    for (const staleDoc of existingPending.docs) {
      batch.update(staleDoc.ref, {
        status: 'revoked',
        revokedReason: 'superseded',
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    batch.set(inviteRef, {
      email: targetEmail,
      displayName,
      role,
      permissions: sanitizedPermissions,
      status: 'pending',
      invitedByEmail: actor.email,
      expiresAt,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    await writeAuditLog({
      db,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ADMIN_INVITED',
      targetType: 'adminInvitations',
      targetId: inviteRef.id,
      summary: `Invited ${targetEmail} as ${role}`,
    });

    return { invitationId: inviteRef.id };
  });

  const acceptAdminInvitation = onCall(async (request) => {
    const caller = requireVerifiedCaller(request);

    if (isPrimaryOwnerEmail(caller.email)) {
      const allowed = await isLockedPrimaryOwner(db, caller.uid, caller.email);
      if (!allowed) {
        throw new HttpsError('permission-denied', 'Primary owner UID mismatch.');
      }
      await auth.setCustomUserClaims(caller.uid, {
        isAdmin: true,
        adminRole: 'OWNER',
        adminPermissions: FULL_OWNER_PERMISSIONS,
      });
      return { role: 'OWNER', permissions: FULL_OWNER_PERMISSIONS };
    }

    const snap = await db
      .collection('adminInvitations')
      .where('email', '==', caller.email)
      .where('status', '==', 'pending')
      .limit(5)
      .get();

    if (snap.empty) {
      throw new HttpsError('permission-denied', 'No active administrator invitation found.');
    }

    const nowMs = Date.now();
    const adminRef = db.collection('adminUsers').doc(caller.uid);
    const adminSnap = await adminRef.get();
    const existingAdminStatus = adminSnap.exists ? adminSnap.data()?.status : undefined;

    let selectedDoc: (typeof snap.docs)[number] | null = null;
    for (const docItem of snap.docs) {
      const data = docItem.data();
      const expiresAtMs =
        data.expiresAt && typeof data.expiresAt.toMillis === 'function'
          ? data.expiresAt.toMillis()
          : null;
      const check = evaluateInvitationAcceptance({
        callerEmail: caller.email,
        inviteEmail: String(data.email || ''),
        inviteStatus: data.status,
        inviteRole: data.role,
        expiresAtMs,
        existingAdminStatus,
        nowMs,
      });
      if (check.allowed) {
        selectedDoc = docItem;
        break;
      }
      if (check.reason === 'INVITE_EXPIRED') {
        await docItem.ref.update({
          status: 'expired',
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else if (check.reason === 'ADMIN_REVOKED_OR_DISABLED') {
        throw new HttpsError(
          'permission-denied',
          'Administrator account is revoked or disabled.'
        );
      }
    }

    if (!selectedDoc) {
      throw new HttpsError('permission-denied', 'No valid non-expired invitation found.');
    }

    const invite = selectedDoc.data();
    const acceptedRole = invite.role as AdminRole;
    const sanitizedPermissions = sanitizeAdminPermissions(invite.permissions, acceptedRole);

    await db.runTransaction(async (tx) => {
      const freshInviteSnap = await tx.get(selectedDoc.ref);
      const freshData = freshInviteSnap.data();
      if (!freshInviteSnap.exists || freshData?.status !== 'pending') {
        throw new HttpsError('failed-precondition', 'Invitation is no longer pending.');
      }

      const freshAdminSnap = await tx.get(adminRef);
      const freshStatus = freshAdminSnap.exists ? freshAdminSnap.data()?.status : undefined;
      if (freshStatus === 'revoked' || freshStatus === 'disabled') {
        throw new HttpsError('permission-denied', 'Administrator access is revoked or disabled.');
      }

      tx.update(selectedDoc.ref, {
        status: 'accepted',
        acceptedAt: FieldValue.serverTimestamp(),
        acceptedUid: caller.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(adminRef, {
        uid: caller.uid,
        email: caller.email,
        displayName: String(invite.displayName || '').slice(0, 120),
        role: acceptedRole,
        status: 'active',
        permissions: sanitizedPermissions,
        invitedBy: String(invite.invitedByEmail || ''),
        createdAt: freshAdminSnap.exists
          ? freshAdminSnap.data()?.createdAt ?? FieldValue.serverTimestamp()
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastLoginAt: FieldValue.serverTimestamp(),
      });
    });

    await auth.setCustomUserClaims(caller.uid, {
      isAdmin: true,
      adminRole: acceptedRole,
      adminPermissions: sanitizedPermissions,
    });

    await writeAuditLog({
      db,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorRole: String(acceptedRole),
      action: 'ADMIN_INVITATION_ACCEPTED',
      targetType: 'adminUsers',
      targetId: caller.uid,
      summary: `${caller.email} accepted role ${acceptedRole}`,
    });

    return { role: acceptedRole, permissions: sanitizedPermissions };
  });

  const updateAdminRole = onCall<{
    targetUid: string;
    role: AdminRole;
    permissions: Record<string, boolean>;
    status?: 'active' | 'disabled';
  }>(async (request) => {
    const actor = await requireOwner(db, request);
    const targetUidRaw = typeof request.data?.targetUid === 'string' ? request.data.targetUid.trim() : '';

    const preCheck = validateRoleUpdateInput({
      actorUid: actor.uid,
      targetUid: targetUidRaw,
      targetEmail: undefined,
      nextRole: request.data?.role,
      nextStatus: request.data?.status,
    });
    if (preCheck.valid === false) {
      throw new HttpsError(preCheck.code, preCheck.message);
    }

    const targetRef = db.collection('adminUsers').doc(preCheck.targetUid);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) {
      throw new HttpsError('not-found', 'Administrator record not found.');
    }
    const targetData = targetSnap.data()!;

    const fullCheck = validateRoleUpdateInput({
      actorUid: actor.uid,
      targetUid: preCheck.targetUid,
      targetEmail: targetData.email,
      nextRole: request.data?.role,
      nextStatus: request.data?.status,
    });
    if (fullCheck.valid === false) {
      throw new HttpsError(fullCheck.code, fullCheck.message);
    }

    const nextPermissions = sanitizeAdminPermissions(request.data?.permissions, fullCheck.role);

    await targetRef.update({
      role: fullCheck.role,
      permissions: nextPermissions,
      status: fullCheck.status,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (fullCheck.status === 'disabled') {
      await auth.setCustomUserClaims(fullCheck.targetUid, {
        isAdmin: false,
        adminRole: null,
        adminPermissions: {},
      });
      await auth.revokeRefreshTokens(fullCheck.targetUid);
    } else {
      await auth.setCustomUserClaims(fullCheck.targetUid, {
        isAdmin: true,
        adminRole: fullCheck.role,
        adminPermissions: nextPermissions,
      });
    }

    await writeAuditLog({
      db,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ADMIN_ROLE_UPDATED',
      targetType: 'adminUsers',
      targetId: fullCheck.targetUid,
      summary: `Updated ${targetData.email} -> ${fullCheck.role} (${fullCheck.status})`,
    });

    return { ok: true };
  });

  const revokeAdminAccess = onCall<{ targetUid?: string; invitationId?: string }>(
    async (request) => {
      const actor = await requireOwner(db, request);
      const { targetUid, invitationId } = request.data || {};

      const preCheck = validateRevokeInput({
        actorUid: actor.uid,
        targetUid: typeof targetUid === 'string' ? targetUid.trim() : targetUid,
        invitationId: typeof invitationId === 'string' ? invitationId.trim() : invitationId,
      });
      if (preCheck.valid === false) {
        throw new HttpsError(preCheck.code, preCheck.message);
      }

      if (preCheck.mode === 'invitation') {
        const inviteRef = db.collection('adminInvitations').doc(preCheck.id);
        const inviteSnap = await inviteRef.get();
        if (!inviteSnap.exists) {
          throw new HttpsError('not-found', 'Invitation record not found.');
        }
        if (inviteSnap.data()?.status !== 'pending') {
          throw new HttpsError('failed-precondition', 'Only pending invitations can be revoked.');
        }
        await inviteRef.update({
          status: 'revoked',
          updatedAt: FieldValue.serverTimestamp(),
        });
        await writeAuditLog({
          db,
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'ADMIN_INVITE_REVOKED',
          targetType: 'adminInvitations',
          targetId: preCheck.id,
          summary: `Revoked admin invitation ${preCheck.id}`,
        });
        return { ok: true };
      }

      const targetRef = db.collection('adminUsers').doc(preCheck.id);
      const snap = await targetRef.get();
      if (!snap.exists) {
        throw new HttpsError('not-found', 'Administrator record not found.');
      }
      const data = snap.data()!;
      const userCheck = validateRevokeInput({
        actorUid: actor.uid,
        targetUid: preCheck.id,
        targetEmail: data.email,
      });
      if (userCheck.valid === false) {
        throw new HttpsError(userCheck.code, userCheck.message);
      }

      await targetRef.update({
        status: 'revoked',
        updatedAt: FieldValue.serverTimestamp(),
      });
      await auth.setCustomUserClaims(preCheck.id, {
        isAdmin: false,
        adminRole: null,
        adminPermissions: {},
      });
      await auth.revokeRefreshTokens(preCheck.id);

      await writeAuditLog({
        db,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'ADMIN_ACCESS_REVOKED',
        targetType: 'adminUsers',
        targetId: preCheck.id,
        summary: `Revoked access for ${data.email}`,
      });

      return { ok: true };
    }
  );

  return {
    bootstrapOwner,
    inviteAdmin,
    acceptAdminInvitation,
    updateAdminRole,
    revokeAdminAccess,
  };
}
