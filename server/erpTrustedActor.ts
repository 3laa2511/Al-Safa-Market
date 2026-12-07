// ============================================================================
// Wholesale ERP — Trusted-Actor Session Verification & RPC Identity Binding
// Security Invariant:
//   - Actor UID & role MUST come exclusively from a verified Supabase JWT session.
//   - Never trust actor_uid, p_actor_uid, role, driverId, or x-actor-* headers
//     from request body, query params, or untrusted headers.
//   - Drivers resolve strictly 1:1 via drivers.user_uid = verifiedSession.uid.
// ============================================================================

import { ApiError, getHeader, type ApiRequest } from './httpTypes';
import { verifyAdminRequest, type AuthenticatedAdmin } from './authMiddleware';
import { normalizeToErpRole, type ErpRole } from './erpRbac';

export interface TrustedErpActor {
  uid: string;
  email: string;
  displayName: string;
  erpRole: ErpRole;
  rawRole: string;
}

export interface DriverProfileRecord {
  id: string;
  userUid: string | null;
  fullName: string;
  isActive: boolean;
}

const FORBIDDEN_IDENTITY_BODY_KEYS = [
  'actor_uid',
  'actorUid',
  'p_actor_uid',
  'actor_role',
  'actorRole',
  'p_actor_role',
  'approved_by_uid',
  'approvedByUid',
] as const;

const FORBIDDEN_IDENTITY_HEADERS = [
  'x-actor-uid',
  'x-user-id',
  'x-actor-role',
  'x-user-role',
  'x-driver-id',
] as const;

/**
 * Rejects any attempt by a client to inject forged actor identity or role
 * via request body, query string, or untrusted custom headers.
 */
export function assertNoForgedIdentityInputs(
  req: ApiRequest,
  options: { allowTargetRoleField?: boolean } = {}
): void {
  for (const headerName of FORBIDDEN_IDENTITY_HEADERS) {
    const val = getHeader(req, headerName);
    if (val && val.trim() !== '') {
      throw new ApiError(
        403,
        'FORGED_ACTOR_IDENTITY_REJECTED',
        `Untrusted identity header "${headerName}" is forbidden.`
      );
    }
  }

  const sources: Array<Record<string, unknown> | undefined> = [
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : undefined,
    req.query && typeof req.query === 'object'
      ? (req.query as Record<string, unknown>)
      : undefined,
  ];

  for (const src of sources) {
    if (!src) continue;
    for (const key of FORBIDDEN_IDENTITY_BODY_KEYS) {
      if (src[key] !== undefined && src[key] !== null && String(src[key]).trim() !== '') {
        throw new ApiError(
          403,
          'FORGED_ACTOR_IDENTITY_REJECTED',
          `Client-supplied identity field "${key}" is forbidden.`
        );
      }
    }
    if (
      !options.allowTargetRoleField &&
      src.role !== undefined &&
      src.role !== null &&
      String(src.role).trim() !== ''
    ) {
      throw new ApiError(
        403,
        'FORGED_ACTOR_IDENTITY_REJECTED',
        'Client-supplied "role" override is forbidden.'
      );
    }
  }
}

export type SessionVerifier = (req: ApiRequest) => Promise<AuthenticatedAdmin>;

export async function verifyTrustedErpActor(
  req: ApiRequest,
  options: {
    allowedRoles: readonly ErpRole[];
    allowTargetRoleField?: boolean;
    sessionVerifier?: SessionVerifier;
  }
): Promise<TrustedErpActor> {
  // 1. Verify Bearer token and resolve authoritative Supabase JWT identity
  const authHeader = getHeader(req, 'authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ') || !authHeader.slice(7).trim()) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Valid Bearer Supabase JWT required.');
  }

  // 2. Reject forged identity parameters or untrusted headers BEFORE business logic
  assertNoForgedIdentityInputs(req, {
    allowTargetRoleField: options.allowTargetRoleField,
  });

  const verifier: SessionVerifier =
    options.sessionVerifier ?? ((r) => verifyAdminRequest(r));
  const verifiedAdmin = await verifier(req);

  const erpRole = normalizeToErpRole(verifiedAdmin.role);
  if (!erpRole) {
    throw new ApiError(
      403,
      'ROLE_NOT_ELIGIBLE_FOR_ERP',
      `Role "${verifiedAdmin.role}" has no wholesale ERP privileges.`
    );
  }

  if (!options.allowedRoles.includes(erpRole)) {
    throw new ApiError(
      403,
      'FORBIDDEN_ERP_ROLE',
      `Role "${erpRole}" is not permitted for this operation.`
    );
  }

  return {
    uid: verifiedAdmin.uid,
    email: verifiedAdmin.email,
    displayName: verifiedAdmin.displayName,
    erpRole,
    rawRole: verifiedAdmin.role,
  };
}

/**
 * Resolves the single active driver profile mapped to a verified DRIVER JWT UID.
 * Rejects unlinked (0), ambiguous (>1), inactive, or mismatched driverId claims.
 */
export async function resolveTrustedDriverProfile(params: {
  actor: TrustedErpActor;
  requestedDriverId?: string | null;
  findActiveDriversByUserUid: (userUid: string) => Promise<DriverProfileRecord[]>;
}): Promise<DriverProfileRecord> {
  const { actor, requestedDriverId, findActiveDriversByUserUid } = params;

  const matches = (await findActiveDriversByUserUid(actor.uid)).filter((d) => d.isActive);

  if (matches.length === 0) {
    throw new ApiError(
      403,
      'DRIVER_PROFILE_NOT_LINKED',
      'No active driver profile is linked to this authenticated user.'
    );
  }
  if (matches.length > 1) {
    throw new ApiError(
      409,
      'AMBIGUOUS_DRIVER_PROFILE',
      'Authenticated driver maps to multiple active driver profiles.'
    );
  }

  const driver = matches[0];
  if (driver.userUid !== actor.uid) {
    throw new ApiError(403, 'DRIVER_UID_MISMATCH', 'Driver profile UID mismatch.');
  }

  const trimmedReqId = typeof requestedDriverId === 'string' ? requestedDriverId.trim() : '';
  if (trimmedReqId && trimmedReqId !== driver.id) {
    throw new ApiError(
      403,
      'FORBIDDEN_OTHER_DRIVER_IMPERSONATION',
      'Drivers may only operate on their own driver profile.'
    );
  }

  return driver;
}

/**
 * Constructs RPC arguments strictly from whitelisted parameters and injects
 * p_actor_uid exclusively from the verified JWT session.
 */
export function bindTrustedRpcActor<T extends Record<string, unknown>>(
  actor: TrustedErpActor,
  whitelistedParams: Omit<T, 'p_actor_uid'>
): T & { p_actor_uid: string } {
  return {
    ...(whitelistedParams as Record<string, unknown>),
    p_actor_uid: actor.uid,
  } as T & { p_actor_uid: string };
}
