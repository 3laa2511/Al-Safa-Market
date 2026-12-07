import type { OrderStatus } from '../../src/types/market';
import { verifyAdminRequest } from '../authMiddleware';
import { ApiError, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import { isValidDocId } from '../rbacLogic';
import { getSupabaseAdmin, writeAuditLog } from '../supabaseAdmin';

const VALID_STATUSES: OrderStatus[] = [
  'new',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

export async function handleAdminOrders(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'PATCH') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const admin = await verifyAdminRequest(req, { requiredPermission: 'manageOrders' });
    const supabase = getSupabaseAdmin();
    const body = (req.body || {}) as {
      orderId?: unknown;
      nextStatus?: unknown;
      note?: unknown;
    };

    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const nextStatus = typeof body.nextStatus === 'string' ? (body.nextStatus as OrderStatus) : null;
    if (!isValidDocId(orderId) || !nextStatus || !VALID_STATUSES.includes(nextStatus)) {
      throw new ApiError(400, 'INVALID_ORDER_STATUS_UPDATE', 'Valid orderId and nextStatus required.');
    }

    const { data: orderRow, error: fetchErr } = await supabase
      .from('orders')
      .select('id, order_number, status_history')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchErr) throw new ApiError(500, 'ORDER_LOOKUP_FAILED', fetchErr.message);
    if (!orderRow) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found.');

    const cleanNote =
      typeof body.note === 'string' && body.note.trim()
        ? body.note.trim().slice(0, 240)
        : `Status updated to ${nextStatus}`;

    const prevHistory = Array.isArray(orderRow.status_history) ? orderRow.status_history : [];
    const nextHistory = [
      ...prevHistory,
      {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.email,
        note: cleanNote,
      },
    ].slice(-20);

    const { error: updateErr } = await supabase
      .from('orders')
      .update({
        status: nextStatus,
        status_history: nextHistory,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);

    if (updateErr) throw new ApiError(500, 'ORDER_UPDATE_FAILED', updateErr.message);

    await writeAuditLog(
      supabase,
      {
        actorUid: admin.uid,
        actorEmail: admin.email,
        actorRole: admin.role,
        action: 'ORDER_STATUS_UPDATED',
        targetType: 'orders',
        targetId: orderId,
        summary: `Order ${orderRow.order_number} -> ${nextStatus}`,
      },
      { critical: true }
    );

    res.status(200).json({ ok: true });
  } catch (err) {
    sendApiError(res, err);
  }
}
