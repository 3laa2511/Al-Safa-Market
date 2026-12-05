export const AUTHORIZED_ADMIN_EMAIL = 'alaa.moagaza2016@gmail.com';

const ORDER_NUMBER_REGEX = /^SF-\d{6}-\d{4}$/;
const EGYPT_MOBILE_REGEX = /^01[0125][0-9]{8}$/;

export interface OrderNotifyItemInput {
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderNotifyBodyInput {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryArea: string;
  deliveryAddress: string;
  landmark?: string;
  preferredDeliveryTime?: string;
  notes?: string;
  items: OrderNotifyItemInput[];
  subtotal: number;
  couponCode?: string;
  couponDiscount?: number;
  deliveryFee: number;
  total: number;
  storeNameAr?: string;
}

export interface ValidatedOrderNotifyPayload {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryArea: string;
  deliveryAddress: string;
  landmark: string;
  preferredDeliveryTime: string;
  notes: string;
  storeNameAr: string;
  items: OrderNotifyItemInput[];
  subtotal: number;
  couponCode: string;
  couponDiscount: number;
  deliveryFee: number;
  total: number;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isFiniteNonNeg(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

function isFinitePos(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

export function validateOrderNotifyPayload(
  raw: unknown
): { ok: true; data: ValidatedOrderNotifyPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'INVALID_ORDER_PAYLOAD' };
  }
  const body = raw as Partial<OrderNotifyBodyInput>;

  const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
  const deliveryArea = typeof body.deliveryArea === 'string' ? body.deliveryArea.trim() : '';
  const deliveryAddress =
    typeof body.deliveryAddress === 'string' ? body.deliveryAddress.trim() : '';

  if (!ORDER_NUMBER_REGEX.test(orderNumber)) {
    return { ok: false, error: 'INVALID_ORDER_NUMBER' };
  }
  if (customerName.length < 2 || customerName.length > 120) {
    return { ok: false, error: 'INVALID_CUSTOMER_NAME' };
  }
  if (!EGYPT_MOBILE_REGEX.test(customerPhone)) {
    return { ok: false, error: 'INVALID_CUSTOMER_PHONE' };
  }
  if (deliveryArea.length < 1 || deliveryArea.length > 120) {
    return { ok: false, error: 'INVALID_DELIVERY_AREA' };
  }
  if (deliveryAddress.length < 5 || deliveryAddress.length > 400) {
    return { ok: false, error: 'INVALID_DELIVERY_ADDRESS' };
  }

  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) {
    return { ok: false, error: 'INVALID_ITEMS_LIST' };
  }

  const sanitizedItems: OrderNotifyItemInput[] = [];
  let computedSubtotalPiasters = 0;

  for (const rawItem of body.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      return { ok: false, error: 'INVALID_ORDER_ITEM' };
    }
    const item = rawItem as Partial<OrderNotifyItemInput>;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const unit = typeof item.unit === 'string' ? item.unit.trim() : '';
    if (name.length < 1 || name.length > 160 || unit.length < 1 || unit.length > 40) {
      return { ok: false, error: 'INVALID_ORDER_ITEM' };
    }
    if (
      !isFinitePos(item.unitPrice) ||
      item.unitPrice > 1_000_000 ||
      typeof item.quantity !== 'number' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 100 ||
      !isFinitePos(item.lineTotal) ||
      item.lineTotal > 10_000_000
    ) {
      return { ok: false, error: 'INVALID_ITEM_PRICING' };
    }

    const expectedLine = roundMoney(item.unitPrice * item.quantity);
    if (Math.abs(item.lineTotal - expectedLine) > 0.05) {
      return { ok: false, error: 'ITEM_TOTAL_MISMATCH' };
    }

    const cleanUnitPrice = roundMoney(item.unitPrice);
    const cleanLineTotal = roundMoney(item.lineTotal);
    computedSubtotalPiasters += Math.round(cleanLineTotal * 100);
    sanitizedItems.push({
      name,
      unit,
      unitPrice: cleanUnitPrice,
      quantity: item.quantity,
      lineTotal: cleanLineTotal,
    });
  }

  if (
    !isFinitePos(body.subtotal) ||
    body.subtotal > 1_000_000 ||
    !isFiniteNonNeg(body.deliveryFee) ||
    body.deliveryFee > 10_000 ||
    !isFinitePos(body.total) ||
    body.total > 1_010_000
  ) {
    return { ok: false, error: 'INVALID_ORDER_TOTALS' };
  }

  const rawCouponDiscount = body.couponDiscount ?? 0;
  if (!isFiniteNonNeg(rawCouponDiscount) || rawCouponDiscount > body.subtotal) {
    return { ok: false, error: 'INVALID_COUPON_DISCOUNT' };
  }

  const subtotal = roundMoney(body.subtotal);
  const couponDiscount = roundMoney(rawCouponDiscount);
  const deliveryFee = roundMoney(body.deliveryFee);
  const total = roundMoney(body.total);
  const computedSubtotal = computedSubtotalPiasters / 100;

  if (Math.abs(subtotal - computedSubtotal) > 0.5) {
    return { ok: false, error: 'SUBTOTAL_MISMATCH' };
  }
  const expectedDiscountedSubtotal = couponDiscount > 0 ? Math.max(1, roundMoney(subtotal - couponDiscount)) : subtotal;
  if (Math.abs(total - roundMoney(expectedDiscountedSubtotal + deliveryFee)) > 0.05) {
    return { ok: false, error: 'TOTAL_MISMATCH' };
  }

  const couponCode =
    typeof body.couponCode === 'string'
      ? body.couponCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 40)
      : '';
  const landmark = typeof body.landmark === 'string' ? body.landmark.trim().slice(0, 200) : '';
  const preferredDeliveryTime =
    typeof body.preferredDeliveryTime === 'string'
      ? body.preferredDeliveryTime.trim().slice(0, 120)
      : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
  const storeNameAr =
    typeof body.storeNameAr === 'string' && body.storeNameAr.trim()
      ? body.storeNameAr.trim().slice(0, 100)
      : 'الصفا ماركت';

  return {
    ok: true,
    data: {
      orderNumber,
      customerName,
      customerPhone,
      deliveryArea,
      deliveryAddress,
      landmark,
      preferredDeliveryTime,
      notes,
      storeNameAr,
      items: sanitizedItems,
      subtotal,
      couponCode,
      couponDiscount,
      deliveryFee,
      total,
    },
  };
}

export class OrderNotifyRateLimiter {
  private readonly ipTimestamps = new Map<string, number[]>();
  private readonly seenOrders = new Map<string, number>();

  constructor(
    private readonly windowMs: number = 15 * 60 * 1000,
    private readonly maxRequestsPerWindow: number = 10,
    private readonly orderDedupeMs: number = 15 * 60 * 1000
  ) {}

  checkAndConsume(
    clientIp: string,
    orderNumber: string,
    nowMs: number = Date.now()
  ): { allowed: true } | { allowed: false; reason: 'RATE_LIMITED' | 'DUPLICATE_ORDER_NOTIFICATION' } {
    this.prune(nowMs);

    const seenAt = this.seenOrders.get(orderNumber);
    if (seenAt !== undefined && nowMs - seenAt < this.orderDedupeMs) {
      return { allowed: false, reason: 'DUPLICATE_ORDER_NOTIFICATION' };
    }

    const key = clientIp.trim() || 'unknown';
    const history = (this.ipTimestamps.get(key) || []).filter((ts) => nowMs - ts < this.windowMs);
    if (history.length >= this.maxRequestsPerWindow) {
      this.ipTimestamps.set(key, history);
      return { allowed: false, reason: 'RATE_LIMITED' };
    }

    history.push(nowMs);
    this.ipTimestamps.set(key, history);
    this.seenOrders.set(orderNumber, nowMs);
    return { allowed: true };
  }

  private prune(nowMs: number) {
    if (this.ipTimestamps.size > 500) {
      for (const [ip, list] of this.ipTimestamps.entries()) {
        const active = list.filter((ts) => nowMs - ts < this.windowMs);
        if (active.length === 0) this.ipTimestamps.delete(ip);
        else this.ipTimestamps.set(ip, active);
      }
    }
    if (this.seenOrders.size > 1000) {
      for (const [ord, ts] of this.seenOrders.entries()) {
        if (nowMs - ts >= this.orderDedupeMs) {
          this.seenOrders.delete(ord);
        }
      }
    }
  }
}

export function isAllowedNotifyOrigin(
  originHeader: string | undefined,
  refererHeader: string | undefined,
  configuredAppUrl: string | undefined,
  requestHost?: string | undefined
): boolean {
  const rawAppUrl = (configuredAppUrl || '').trim();
  if (!rawAppUrl || rawAppUrl === 'MY_APP_URL') {
    return true;
  }

  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(rawAppUrl).origin.toLowerCase();
  } catch {
    return true;
  }

  const candidate = originHeader?.trim() || refererHeader?.trim();
  if (!candidate) {
    return false;
  }

  try {
    const parsed = new URL(candidate);
    const candidateOrigin = parsed.origin.toLowerCase();
    if (candidateOrigin === expectedOrigin) return true;
    const cleanHost = (requestHost || '').trim().toLowerCase();
    if (cleanHost && parsed.host.toLowerCase() === cleanHost) return true;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}
