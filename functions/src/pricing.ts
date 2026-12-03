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
    if (typeof promo.discountValue !== 'number' || !Number.isFinite(promo.discountValue) || promo.discountValue <= 0) {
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

export function computeServerOrderPricing(params: {
  requestedItems: RequestedOrderItem[];
  catalogMap: Map<string, CatalogProductRecord>;
  promotions: PromotionRecord[];
  settings: OrderPricingSettings;
  lang: 'ar' | 'en';
  now?: Date;
}): ComputedServerPricingResult {
  const { requestedItems, catalogMap, promotions, settings, lang, now = new Date() } = params;

  if (!settings.isOpen || settings.onlineOrderingEnabled === false) {
    throw new PricingValidationError('STORE_CLOSED', 'failed-precondition');
  }
  if (!Array.isArray(requestedItems) || requestedItems.length === 0 || requestedItems.length > 50) {
    throw new PricingValidationError('INVALID_CART_SIZE', 'invalid-argument');
  }

  // Merge duplicate productIds cleanly so stock validation is accurate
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

  const thresholdPiasters = toPiasters(Math.max(0, Number(settings.freeDeliveryThreshold) || 0));
  const freeApplied = thresholdPiasters > 0 && subtotalPiasters >= thresholdPiasters;
  const deliveryFeePiasters = freeApplied
    ? 0
    : toPiasters(Math.max(0, Number(settings.deliveryFee) || 0));
  const totalPiasters = subtotalPiasters + deliveryFeePiasters;

  return {
    items: lines,
    subtotal: fromPiasters(subtotalPiasters),
    deliveryFee: fromPiasters(deliveryFeePiasters),
    total: fromPiasters(totalPiasters),
  };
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
