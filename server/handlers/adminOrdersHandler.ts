import type { OrderStatus } from '../../src/types/market';
import { verifyAdminRequest, type AuthenticatedAdmin } from '../authMiddleware';
import { assertNoForgedIdentityInputs } from '../erpTrustedActor';
import { ApiError, getHeader, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import { isValidDocId } from '../rbacLogic';
import { getSupabaseAdmin } from '../supabaseAdmin';

const VALID_STATUSES: OrderStatus[] = [
  'new',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

export interface AdminOrdersHandlerDeps {
  verifyAdmin: (req: ApiRequest) => Promise<AuthenticatedAdmin>;
  getSupabase: () => ReturnType<typeof getSupabaseAdmin>;
}

function mapOrderRpcError(error: { message?: string }): never {
  const msg = String(error?.message || 'Order status update failed.');
  if (msg.includes('ORDER_NOT_FOUND')) {
    throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }
  if (msg.includes('INVALID_ORDER_STATUS')) {
    throw new ApiError(400, 'INVALID_ORDER_STATUS_UPDATE', 'Valid orderId and nextStatus required.');
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('FORBIDDEN_ROLE') || msg.includes('UNAUTHORIZED_ACTOR')) {
    throw new ApiError(403, 'PERMISSION_DENIED', 'Permission manageOrders required.');
  }
  throw new ApiError(500, 'ORDER_UPDATE_FAILED', msg);
}

export function createAdminOrdersHandler(deps: AdminOrdersHandlerDeps) {
  return async function handleAdminOrdersRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (req.method !== 'PATCH') {
      res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
      return;
    }

    try {
      assertNoForgedIdentityInputs(req, { allowTargetRoleField: false });
      const admin = await deps.verifyAdmin(req);
      const supabase = deps.getSupabase();
      const body = (req.body || {}) as {
        orderId?: unknown;
        nextStatus?: unknown;
        note?: unknown;
        idempotencyKey?: unknown;
      };

      const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
      const nextStatus = typeof body.nextStatus === 'string' ? (body.nextStatus as OrderStatus) : null;
      if (!isValidDocId(orderId) || !nextStatus || !VALID_STATUSES.includes(nextStatus)) {
        throw new ApiError(400, 'INVALID_ORDER_STATUS_UPDATE', 'Valid orderId and nextStatus required.');
      }

      const cleanNote =
        typeof body.note === 'string' && body.note.trim()
          ? body.note.trim().slice(0, 240)
          : `Status updated to ${nextStatus}`;

      const fromBody = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
      const fromHeader = (getHeader(req, 'x-idempotency-key') || '').trim();
      const idempotencyKey = (fromBody || fromHeader).slice(0, 128);

      const { error } = await supabase.rpc('update_admin_order_status_atomic', {
        p_actor_uid: admin.uid,
        p_order_id: orderId,
        p_next_status: nextStatus,
        p_note: cleanNote,
        p_idempotency_key: idempotencyKey,
      });

      if (error) {
        mapOrderRpcError(error);
      }

      res.status(200).json({ ok: true });
    } catch (err) {
      sendApiError(res, err);
    }
  };
}

export const handleAdminOrders = createAdminOrdersHandler({
  verifyAdmin: (req) => verifyAdminRequest(req, { requiredPermission: 'manageOrders' }),
  getSupabase: getSupabaseAdmin,
});
