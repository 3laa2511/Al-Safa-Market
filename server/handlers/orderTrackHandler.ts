import type { OrderItemSnapshot, OrderStatus, TrackedOrderView } from '../../src/types/market.js';
import { ApiError, getClientIp, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes.js';
import { isValidEgyptianMobile, normalizeEgyptianMobile } from '../pricing.js';
import { getSupabaseAdmin, isSupabaseServerConfigured } from '../supabaseAdmin.js';

const ORDER_NUMBER_REGEX = /^SF-\d{6}-\d{4}$/;

const trackRateLimiter = new Map<string, number[]>();

export function checkTrackRateLimit(clientIp: string, nowMs = Date.now()): boolean {
  const windowMs = 60_000;
  const maxRequests = 15;
  if (trackRateLimiter.size > 500) {
    for (const [ip, list] of trackRateLimiter.entries()) {
      const fresh = list.filter((ts) => nowMs - ts < windowMs);
      if (fresh.length === 0) trackRateLimiter.delete(ip);
      else trackRateLimiter.set(ip, fresh);
    }
  }
  const key = clientIp.trim() || 'unknown';
  const active = (trackRateLimiter.get(key) || []).filter((ts) => nowMs - ts < windowMs);
  if (active.length >= maxRequests) {
    trackRateLimiter.set(key, active);
    return false;
  }
  active.push(nowMs);
  trackRateLimiter.set(key, active);
  return true;
}

export interface OrderTrackInputPayload {
  orderNumber: string;
  customerPhone: string;
}

export interface OrderTrackResult {
  configured: boolean;
  found: boolean;
  order?: TrackedOrderView;
}

export interface OrderTrackRepo {
  isConfigured(): boolean;
  findOrderByNumberAndPhone(
    orderNumber: string,
    normalizedPhone: string
  ): Promise<TrackedOrderView | null>;
}

export function sanitizeTrackedOrderRecord(
  row: Record<string, unknown>,
  deliveryEstimate?: { ar?: string; en?: string }
): TrackedOrderView {
  const rawHistory = Array.isArray(row.status_history) ? row.status_history : [];
  const sanitizedHistory = rawHistory
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      status: (String(entry.status || 'new') as OrderStatus),
      updatedAt: String(entry.updatedAt || ''),
      ...(typeof entry.note === 'string' && entry.note.trim() ? { note: entry.note.trim() } : {}),
    }));

  const rawItems = Array.isArray(row.items) ? row.items : [];
  const sanitizedItems: OrderItemSnapshot[] = rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      productId: String(item.productId || ''),
      name: String(item.name || ''),
      unit: String(item.unit || ''),
      unitPrice: Number(item.unitPrice ?? 0),
      ...(item.originalPrice !== undefined ? { originalPrice: Number(item.originalPrice) } : {}),
      ...(item.discountApplied !== undefined
        ? { discountApplied: Number(item.discountApplied) }
        : {}),
      quantity: Number(item.quantity ?? 1),
      lineTotal: Number(item.lineTotal ?? 0),
    }));

  return {
    orderNumber: String(row.order_number || ''),
    status: (String(row.status || 'new') as OrderStatus),
    statusHistory: sanitizedHistory,
    deliveryArea: String(row.delivery_area || ''),
    items: sanitizedItems,
    subtotal: Number(row.subtotal ?? 0),
    ...(row.coupon_code ? { couponCode: String(row.coupon_code) } : {}),
    couponDiscount: Number(row.coupon_discount ?? 0),
    deliveryFee: Number(row.delivery_fee ?? 0),
    total: Number(row.total ?? 0),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    estimatedDeliveryTimeAr: deliveryEstimate?.ar,
    estimatedDeliveryTimeEn: deliveryEstimate?.en,
  };
}

export async function executeOrderTrack(
  repo: OrderTrackRepo,
  payload: OrderTrackInputPayload
): Promise<OrderTrackResult> {
  const orderNumber = String(payload?.orderNumber || '')
    .trim()
    .toUpperCase();
  if (!ORDER_NUMBER_REGEX.test(orderNumber)) {
    throw new ApiError(400, 'INVALID_ORDER_NUMBER', 'Valid SF-XXXXXX-XXXX order number required.');
  }

  const normalizedPhone = normalizeEgyptianMobile(String(payload?.customerPhone || ''));
  if (!isValidEgyptianMobile(normalizedPhone)) {
    throw new ApiError(400, 'INVALID_CUSTOMER_PHONE', 'Valid Egyptian mobile number required.');
  }

  if (!repo.isConfigured()) {
    return { configured: false, found: false };
  }

  const order = await repo.findOrderByNumberAndPhone(orderNumber, normalizedPhone);
  if (!order) {
    throw new ApiError(404, 'ORDER_NOT_FOUND', 'Order not found for provided number and phone.');
  }

  return {
    configured: true,
    found: true,
    order,
  };
}

function createSupabaseOrderTrackRepo(): OrderTrackRepo {
  return {
    isConfigured() {
      return isSupabaseServerConfigured();
    },
    async findOrderByNumberAndPhone(orderNumber: string, normalizedPhone: string) {
      const supabase = getSupabaseAdmin();
      const [orderRes, settingsRes] = await Promise.all([
        supabase
          .from('orders')
          .select(
            'order_number, status, status_history, delivery_area, items, subtotal, coupon_code, coupon_discount, delivery_fee, total, created_at'
          )
          .eq('order_number', orderNumber)
          .eq('customer_phone', normalizedPhone)
          .maybeSingle(),
        supabase
          .from('store_settings')
          .select('estimated_delivery_time_ar, estimated_delivery_time_en')
          .eq('id', 'main')
          .maybeSingle(),
      ]);

      if (orderRes.error) {
        throw new ApiError(500, 'ORDER_TRACK_FAILED', orderRes.error.message);
      }
      if (!orderRes.data) return null;

      return sanitizeTrackedOrderRecord(orderRes.data as Record<string, unknown>, {
        ar: settingsRes.data?.estimated_delivery_time_ar
          ? String(settingsRes.data.estimated_delivery_time_ar)
          : undefined,
        en: settingsRes.data?.estimated_delivery_time_en
          ? String(settingsRes.data.estimated_delivery_time_en)
          : undefined,
      });
    },
  };
}

export async function handleOrderTrack(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  if (!checkTrackRateLimit(getClientIp(req))) {
    res.status(429).json({ error: 'RATE_LIMITED' });
    return;
  }

  try {
    const repo = createSupabaseOrderTrackRepo();
    const result = await executeOrderTrack(repo, (req.body || {}) as OrderTrackInputPayload);
    res.status(200).json(result);
  } catch (err) {
    sendApiError(res, err);
  }
}
