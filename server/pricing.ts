export interface CatalogProductRecord {
  id: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  unit: string;
  categoryId: string;
  price: number;
  salePrice?: number | null;
  discountType?: 'none' | 'percentage' | 'fixed';
  discountValue?: number | null;
  discountStartAt?: string | null;
  discountEndAt?: string | null;
  isActive: boolean;
  isAvailable: boolean;
  trackStock?: boolean;
  stockQuantity?: number | null;
}

export interface PromotionRecord {
  id: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  productIds: string[];
  categoryId?: string;
  startAt: string;
  endAt: string;
  isActive: boolean;
}

export interface CouponRecord {
  id: string;
  code: string;
  descriptionAr?: string;
  descriptionEn?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount?: number | null;
  maxUses?: number | null;
  usedCount: number;
  startAt: string;
  endAt: string;
  isActive: boolean;
}

export interface OrderPricingSettings {
  isOpen: boolean;
  onlineOrderingEnabled?: boolean;
  deliveryFee: number;
  freeDeliveryThreshold?: number;
  minimumOrder: number;
}

export interface RequestedOrderItem {
  productId: string;
  quantity: number;
}

export interface ComputedOrderLine {
  productId: string;
  name: string;
  unit: string;
  originalPrice: number;
  unitPrice: number;
  discountApplied: number;
  quantity: number;
  lineTotal: number;
}

export interface ComputedServerPricingResult {
  items: ComputedOrderLine[];
  originalSubtotal: number;
  couponId: string | null;
  couponCode: string;
  couponDiscount: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
}

export class PricingValidationError extends Error {
  constructor(
    public readonly code: string,
    public readonly category: 'invalid-argument' | 'failed-precondition' = 'failed-precondition'
  ) {
    super(code);
    this.name = 'PricingValidationError';
  }
}

export function toPiasters(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromPiasters(piasters: number): number {
  return Math.round(piasters) / 100;
}

export function roundMoney(amount: number): number {
  return fromPiasters(toPiasters(amount));
}

export function isScheduleActive(
  startAt?: string | null,
  endAt?: string | null,
  now: Date = new Date()
): boolean {
  const nowMs = now.getTime();
  if (startAt) {
    const startMs = Date.parse(startAt);
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (endAt) {
    const endMs = Date.parse(endAt);
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function resolveAuthoritativeUnitPrice(
  product: CatalogProductRecord,
  promotions: PromotionRecord[],
  now: Date = new Date()
): { originalPrice: number; finalPrice: number; discountApplied: number } {
  const originalPiasters = Math.max(1, toPiasters(Number(product.price) || 0));
  let bestPiasters = originalPiasters;
  const productWindowActive = isScheduleActive(
    product.discountStartAt,
    product.discountEndAt,
    now
  );

  if (
    productWindowActive &&
    typeof product.salePrice === 'number' &&
    Number.isFinite(product.salePrice) &&
    product.salePrice > 0
  ) {
    const salePiasters = toPiasters(product.salePrice);
    if (salePiasters >= 1 && salePiasters < bestPiasters) {
      bestPiasters = salePiasters;
    }
  }

  if (
    productWindowActive &&
    product.discountType &&
    product.discountType !== 'none' &&
    typeof product.discountValue === 'number' &&
    Number.isFinite(product.discountValue) &&
    product.discountValue > 0
  ) {
    let candidatePiasters = originalPiasters;
    if (product.discountType === 'percentage') {
      const pct = Math.min(95, Math.max(0, product.discountValue));
      candidatePiasters = Math.max(1, Math.round((originalPiasters * (100 - pct)) / 100));
    } else if (product.discountType === 'fixed') {
      candidatePiasters = Math.max(1, originalPiasters - toPiasters(product.discountValue));
    }
    if (candidatePiasters < bestPiasters) {
      bestPiasters = candidatePiasters;
    }
  }

  for (const promo of promotions) {
    if (!promo.isActive || !isScheduleActive(promo.startAt, promo.endAt, now)) continue;
    if (
      typeof promo.discountValue !== 'number' ||
      !Number.isFinite(promo.discountValue) ||
      promo.discountValue <= 0
    ) {
      continue;
    }
    const matches =
      (Array.isArray(promo.productIds) && promo.productIds.includes(product.id)) ||
      Boolean(promo.categoryId && promo.categoryId === product.categoryId);
    if (!matches) continue;

    let promoPiasters = originalPiasters;
    if (promo.discountType === 'percentage') {
      const pct = Math.min(95, Math.max(0, promo.discountValue));
      promoPiasters = Math.max(1, Math.round((originalPiasters * (100 - pct)) / 100));
    } else if (promo.discountType === 'fixed') {
      promoPiasters = Math.max(1, originalPiasters - toPiasters(promo.discountValue));
    }
    if (promoPiasters < bestPiasters) {
      bestPiasters = promoPiasters;
    }
  }

  return {
    originalPrice: fromPiasters(originalPiasters),
    finalPrice: fromPiasters(bestPiasters),
    discountApplied: fromPiasters(Math.max(0, originalPiasters - bestPiasters)),
  };
}

export function normalizeCouponCode(rawCode: string): string {
  return String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export type CouponRejectionReason =
  | 'COUPON_NOT_FOUND'
  | 'COUPON_INACTIVE'
  | 'COUPON_NOT_STARTED'
  | 'COUPON_EXPIRED'
  | 'COUPON_USAGE_LIMIT'
  | 'COUPON_MIN_ORDER_NOT_MET';

export function evaluateServerCoupon(params: {
  coupon: CouponRecord | null | undefined;
  subtotal: number;
  now?: Date;
}):
  | {
      valid: true;
      couponId: string;
      code: string;
      discountAmount: number;
    }
  | {
      valid: false;
      reason: CouponRejectionReason;
    } {
  const { coupon, subtotal, now = new Date() } = params;
  if (!coupon) {
    return { valid: false, reason: 'COUPON_NOT_FOUND' };
  }
  if (!coupon.isActive) {
    return { valid: false, reason: 'COUPON_INACTIVE' };
  }
  const nowMs = now.getTime();
  if (coupon.startAt) {
    const startMs = Date.parse(coupon.startAt);
    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return { valid: false, reason: 'COUPON_NOT_STARTED' };
    }
  }
  if (coupon.endAt) {
    const endMs = Date.parse(coupon.endAt);
    if (!Number.isNaN(endMs) && nowMs > endMs) {
      return { valid: false, reason: 'COUPON_EXPIRED' };
    }
  }
  if (
    typeof coupon.maxUses === 'number' &&
    coupon.maxUses > 0 &&
    coupon.usedCount >= coupon.maxUses
  ) {
    return { valid: false, reason: 'COUPON_USAGE_LIMIT' };
  }

  const subtotalPiasters = Math.max(0, toPiasters(subtotal));
  const minOrderPiasters = Math.max(0, toPiasters(Number(coupon.minOrderAmount) || 0));
  if (subtotalPiasters < minOrderPiasters) {
    return { valid: false, reason: 'COUPON_MIN_ORDER_NOT_MET' };
  }

  let discountPiasters = 0;
  if (coupon.discountType === 'percentage') {
    const pct = Math.min(95, Math.max(0, Number(coupon.discountValue) || 0));
    discountPiasters = Math.round((subtotalPiasters * pct) / 100);
    if (
      typeof coupon.maxDiscountAmount === 'number' &&
      Number.isFinite(coupon.maxDiscountAmount) &&
      coupon.maxDiscountAmount > 0
    ) {
      discountPiasters = Math.min(discountPiasters, toPiasters(coupon.maxDiscountAmount));
    }
  } else {
    discountPiasters = Math.max(0, toPiasters(Number(coupon.discountValue) || 0));
  }

  // Leave at least 1 EGP (100 piasters) on item subtotal so cash-on-delivery orders stay > 0
  const maxAllowedDiscountPiasters = Math.max(0, subtotalPiasters - 100);
  const clampedPiasters = Math.min(discountPiasters, maxAllowedDiscountPiasters);

  return {
    valid: true,
    couponId: coupon.id,
    code: normalizeCouponCode(coupon.code),
    discountAmount: fromPiasters(clampedPiasters),
  };
}

export function computeServerOrderPricing(params: {
  requestedItems: RequestedOrderItem[];
  catalogMap: Map<string, CatalogProductRecord>;
  promotions: PromotionRecord[];
  settings: OrderPricingSettings;
  lang: 'ar' | 'en';
  couponCode?: string | null;
  coupon?: CouponRecord | null;
  now?: Date;
}): ComputedServerPricingResult {
  const {
    requestedItems,
    catalogMap,
    promotions,
    settings,
    lang,
    couponCode,
    coupon,
    now = new Date(),
  } = params;

  if (!settings.isOpen || settings.onlineOrderingEnabled === false) {
    throw new PricingValidationError('STORE_CLOSED', 'failed-precondition');
  }
  if (!Array.isArray(requestedItems) || requestedItems.length === 0 || requestedItems.length > 50) {
    throw new PricingValidationError('INVALID_CART_SIZE', 'invalid-argument');
  }

  const merged = new Map<string, number>();
  for (const raw of requestedItems) {
    if (!raw || typeof raw.productId !== 'string' || !raw.productId.trim()) {
      throw new PricingValidationError('INVALID_PRODUCT_ID', 'invalid-argument');
    }
    const qty = Math.floor(Number(raw.quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
      throw new PricingValidationError('INVALID_QUANTITY', 'invalid-argument');
    }
    merged.set(raw.productId, (merged.get(raw.productId) || 0) + qty);
  }

  const lines: ComputedOrderLine[] = [];
  let subtotalPiasters = 0;

  for (const [productId, quantity] of merged.entries()) {
    if (quantity > 100) {
      throw new PricingValidationError('INVALID_QUANTITY', 'invalid-argument');
    }
    const product = catalogMap.get(productId);
    if (!product || !product.isActive || !product.isAvailable) {
      throw new PricingValidationError(`PRODUCT_UNAVAILABLE:${productId}`, 'failed-precondition');
    }
    if (
      product.trackStock &&
      typeof product.stockQuantity === 'number' &&
      product.stockQuantity < quantity
    ) {
      throw new PricingValidationError(`INSUFFICIENT_STOCK:${productId}`, 'failed-precondition');
    }

    const pricing = resolveAuthoritativeUnitPrice(product, promotions, now);
    const unitPiasters = toPiasters(pricing.finalPrice);
    const linePiasters = unitPiasters * quantity;
    subtotalPiasters += linePiasters;

    const localizedName =
      lang === 'en'
        ? product.nameEn?.trim() || product.nameAr?.trim() || product.name
        : product.nameAr?.trim() || product.name || product.nameEn?.trim() || productId;

    lines.push({
      productId,
      name: localizedName.slice(0, 160),
      unit: (product.unit || 'قطعة').slice(0, 40),
      originalPrice: pricing.originalPrice,
      unitPrice: pricing.finalPrice,
      discountApplied: pricing.discountApplied,
      quantity,
      lineTotal: fromPiasters(linePiasters),
    });
  }

  const minimumOrderPiasters = toPiasters(Math.max(0, Number(settings.minimumOrder) || 0));
  if (subtotalPiasters < minimumOrderPiasters) {
    throw new PricingValidationError('BELOW_MINIMUM_ORDER', 'failed-precondition');
  }

  const normalizedRequestedCode = normalizeCouponCode(couponCode || '');
  let appliedCouponId: string | null = null;
  let appliedCouponCode = '';
  let couponDiscountPiasters = 0;

  if (normalizedRequestedCode) {
    const evalRes = evaluateServerCoupon({
      coupon:
        coupon && normalizeCouponCode(coupon.code) === normalizedRequestedCode ? coupon : null,
      subtotal: fromPiasters(subtotalPiasters),
      now,
    });
    if (!evalRes.valid) {
      throw new PricingValidationError(evalRes.reason, 'failed-precondition');
    }
    appliedCouponId = evalRes.couponId;
    appliedCouponCode = evalRes.code;
    couponDiscountPiasters = toPiasters(evalRes.discountAmount);
  }

  const thresholdPiasters = toPiasters(Math.max(0, Number(settings.freeDeliveryThreshold) || 0));
  const freeApplied = thresholdPiasters > 0 && subtotalPiasters >= thresholdPiasters;
  const deliveryFeePiasters = freeApplied
    ? 0
    : toPiasters(Math.max(0, Number(settings.deliveryFee) || 0));

  const discountedSubtotalPiasters = Math.max(100, subtotalPiasters - couponDiscountPiasters);
  const totalPiasters = discountedSubtotalPiasters + deliveryFeePiasters;

  return {
    items: lines,
    originalSubtotal: fromPiasters(subtotalPiasters),
    couponId: appliedCouponId,
    couponCode: appliedCouponCode,
    couponDiscount: fromPiasters(couponDiscountPiasters),
    subtotal: fromPiasters(subtotalPiasters),
    deliveryFee: fromPiasters(deliveryFeePiasters),
    total: fromPiasters(totalPiasters),
  };
}

export function normalizeEgyptianMobile(rawPhone: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const ascii = String(rawPhone || '')
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/[\s\-().+]/g, '');
  if (ascii.startsWith('20') && ascii.length === 12 && ascii[2] === '1') {
    return `0${ascii.slice(2)}`;
  }
  if (ascii.startsWith('0020') && ascii.length === 14 && ascii[4] === '1') {
    return `0${ascii.slice(4)}`;
  }
  return ascii;
}

export function isValidEgyptianMobile(phone: string): boolean {
  return /^01[0125][0-9]{8}$/.test(phone);
}

export function generateServerOrderNumber(now: Date = new Date()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SF-${yy}${mm}${dd}-${rand}`;
}
