import type {
  AdminPermissionKey,
  AdminUserRecord,
  AppliedCouponPreview,
  CartItem,
  Category,
  CheckoutFormInput,
  HomepageSectionConfig,
  Order,
  OrderItemSnapshot,
  Product,
  ProductSortOption,
  PromoBannerSlide,
  Promotion,
  PromotionStatus,
  StoreSettings,
} from '../types/market';
import {
  AUTHORIZED_ADMIN_EMAIL,
  DEFAULT_HOMEPAGE_SECTIONS,
  DEFAULT_PROMO_BANNERS,
} from '../constants/defaults';
import {
  TRANSLATIONS,
  interpolate,
  translateUnit,
  type Language,
} from '../i18n/translations';

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC_DIGITS.indexOf(digit)));
}

export function normalizeArabicText(value: string): string {
  return normalizeDigits(value)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export function getLocalizedText(
  lang: Language,
  arText?: string,
  enText?: string,
  legacyText?: string
): string {
  const ar = arText?.trim() || legacyText?.trim() || '';
  const en = enText?.trim() || '';
  if (lang === 'en') {
    return en || ar;
  }
  return ar || en;
}

export function getLocalizedCategoryName(
  category: Pick<Category, 'name' | 'nameAr' | 'nameEn'>,
  lang: Language
): string {
  return getLocalizedText(lang, category.nameAr, category.nameEn, category.name);
}

export function getLocalizedProductName(
  product: Pick<Product, 'name' | 'nameAr' | 'nameEn'>,
  lang: Language
): string {
  return getLocalizedText(lang, product.nameAr, product.nameEn, product.name);
}

export function getLocalizedProductDescription(
  product: Pick<Product, 'description' | 'descriptionAr' | 'descriptionEn'>,
  lang: Language
): string {
  return getLocalizedText(lang, product.descriptionAr, product.descriptionEn, product.description);
}

export function getLocalizedCartItemName(
  item: Pick<CartItem, 'name' | 'nameAr' | 'nameEn'>,
  lang: Language
): string {
  return getLocalizedText(lang, item.nameAr, item.nameEn, item.name);
}

export function getLocalizedStoreSetting(
  settings: StoreSettings,
  field:
    | 'address'
    | 'openingHours'
    | 'deliveryInfo'
    | 'heroTitle'
    | 'heroSubtitle'
    | 'promoBannerText'
    | 'announcement'
    | 'estimatedDeliveryTime'
    | 'storeSubtitle',
  lang: Language
): string {
  if (field === 'announcement') {
    return getLocalizedText(lang, settings.announcementAr, settings.announcementEn);
  }
  if (field === 'estimatedDeliveryTime') {
    return getLocalizedText(lang, settings.estimatedDeliveryTimeAr, settings.estimatedDeliveryTimeEn);
  }
  if (field === 'storeSubtitle') {
    return getLocalizedText(lang, settings.storeSubtitleAr, settings.storeSubtitleEn);
  }
  const arVal = settings[field];
  const enKey = `${field}En` as keyof StoreSettings;
  const enVal = typeof settings[enKey] === 'string' ? (settings[enKey] as string) : undefined;
  return getLocalizedText(lang, arVal, enVal, arVal);
}

export function hasMissingEnglishTranslation(item: { nameEn?: string }): boolean {
  return !(item.nameEn && item.nameEn.trim().length > 0);
}

export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function getPromotionStatus(
  promo: Pick<Promotion, 'isActive' | 'startAt' | 'endAt'>,
  now: Date = new Date()
): PromotionStatus {
  if (!promo.isActive) return 'draft';
  const startMs = Date.parse(promo.startAt);
  const endMs = Date.parse(promo.endAt);
  const nowMs = now.getTime();
  if (!Number.isNaN(startMs) && nowMs < startMs) return 'scheduled';
  if (!Number.isNaN(endMs) && nowMs > endMs) return 'expired';
  return 'active';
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

export interface ProductDiscountResolution {
  originalPrice: number;
  finalPrice: number;
  discountAmount: number;
  discountPercent: number;
  hasDiscount: boolean;
  promotionId?: string;
}

export function getEffectiveProductDiscount(
  product: Pick<
    Product,
    | 'id'
    | 'price'
    | 'salePrice'
    | 'discountType'
    | 'discountValue'
    | 'discountStartAt'
    | 'discountEndAt'
  > & { categoryId?: string },
  promotions: Promotion[] = [],
  now: Date = new Date()
): ProductDiscountResolution {
  const originalPrice = roundMoney(Math.max(0, Number(product.price) || 0));
  if (originalPrice <= 0) {
    return {
      originalPrice: 0,
      finalPrice: 0,
      discountAmount: 0,
      discountPercent: 0,
      hasDiscount: false,
    };
  }

  let bestPrice = originalPrice;
  let winningPromoId: string | undefined;

  // 1. Legacy/explicit salePrice (honors optional schedule if set)
  const productWindowActive = isScheduleActive(product.discountStartAt, product.discountEndAt, now);

  if (
    productWindowActive &&
    typeof product.salePrice === 'number' &&
    Number.isFinite(product.salePrice) &&
    product.salePrice > 0 &&
    product.salePrice < originalPrice
  ) {
    bestPrice = roundMoney(product.salePrice);
  }

  // 2. Product-level structured discountType / discountValue
  if (
    productWindowActive &&
    product.discountType &&
    product.discountType !== 'none' &&
    typeof product.discountValue === 'number' &&
    Number.isFinite(product.discountValue) &&
    product.discountValue > 0
  ) {
    let candidate = originalPrice;
    if (product.discountType === 'percentage') {
      const pct = Math.min(95, Math.max(0, product.discountValue));
      candidate = roundMoney(originalPrice * (1 - pct / 100));
    } else if (product.discountType === 'fixed') {
      candidate = roundMoney(Math.max(0.01, originalPrice - product.discountValue));
    }
    if (candidate > 0 && candidate < bestPrice) {
      bestPrice = candidate;
    }
  }

  // 3. Active promotions covering this product (choose lowest price for customer benefit)
  for (const promo of promotions) {
    if (getPromotionStatus(promo, now) !== 'active') continue;
    const matchesProduct =
      (Array.isArray(promo.productIds) && promo.productIds.includes(product.id)) ||
      Boolean(promo.categoryId && product.categoryId && promo.categoryId === product.categoryId);
    if (!matchesProduct) continue;

    let promoPrice = originalPrice;
    if (promo.discountType === 'percentage') {
      const pct = Math.min(95, Math.max(0, promo.discountValue));
      promoPrice = roundMoney(originalPrice * (1 - pct / 100));
    } else if (promo.discountType === 'fixed') {
      promoPrice = roundMoney(Math.max(0.01, originalPrice - promo.discountValue));
    }
    if (promoPrice > 0 && promoPrice < bestPrice) {
      bestPrice = promoPrice;
      winningPromoId = promo.id;
    }
  }

  const discountAmount = roundMoney(Math.max(0, originalPrice - bestPrice));
  const discountPercent =
    discountAmount > 0 ? Math.round((discountAmount / originalPrice) * 100) : 0;

  return {
    originalPrice,
    finalPrice: bestPrice,
    discountAmount,
    discountPercent,
    hasDiscount: discountAmount > 0,
    promotionId: winningPromoId,
  };
}

export function getEffectivePrice(
  product: Pick<
    Product,
    'price' | 'salePrice' | 'discountType' | 'discountValue' | 'discountStartAt' | 'discountEndAt'
  > & { id?: string; categoryId?: string },
  promotions: Promotion[] = [],
  now: Date = new Date()
): number {
  return getEffectiveProductDiscount(
    { ...product, id: product.id ?? '' },
    promotions,
    now
  ).finalPrice;
}

export function getDiscountPercent(
  product: Pick<
    Product,
    'price' | 'salePrice' | 'discountType' | 'discountValue' | 'discountStartAt' | 'discountEndAt'
  > & { id?: string; categoryId?: string },
  promotions: Promotion[] = [],
  now: Date = new Date()
): number {
  return getEffectiveProductDiscount(
    { ...product, id: product.id ?? '' },
    promotions,
    now
  ).discountPercent;
}

export function formatCurrency(amount: number, lang: Language = 'ar'): string {
  const rounded = roundMoney(amount);
  const formatted = Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2);
  return `${formatted} ${TRANSLATIONS[lang].common.currency}`;
}

export function formatCurrencyEGP(amount: number, lang: Language = 'ar'): string {
  return formatCurrency(amount, lang);
}

export function formatDateTime(value: unknown, lang: Language = 'ar'): string {
  const locale = lang === 'en' ? 'en-EG' : 'ar-EG';
  if (!value) return lang === 'en' ? 'Just now' : 'الآن';
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const dt = (value as { toDate: () => Date }).toDate();
    return dt.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
  }
  if (value instanceof Date) {
    return value.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
  }
  if (typeof value === 'string') {
    const dt = new Date(value);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
    }
  }
  return '—';
}

export function computeClientCouponDiscount(
  subtotal: number,
  coupon?: Pick<
    AppliedCouponPreview,
    'valid' | 'discountType' | 'discountValue' | 'minOrderAmount' | 'maxDiscountAmount'
  > | null
): number {
  if (!coupon || !coupon.valid) return 0;
  const cleanSubtotal = roundMoney(Math.max(0, subtotal));
  if (cleanSubtotal <= 0 || cleanSubtotal < Math.max(0, Number(coupon.minOrderAmount) || 0)) {
    return 0;
  }
  const subtotalPiasters = Math.round(cleanSubtotal * 100);
  let discountPiasters = 0;
  if (coupon.discountType === 'percentage') {
    const pct = Math.min(95, Math.max(0, Number(coupon.discountValue) || 0));
    discountPiasters = Math.round((subtotalPiasters * pct) / 100);
    if (
      typeof coupon.maxDiscountAmount === 'number' &&
      Number.isFinite(coupon.maxDiscountAmount) &&
      coupon.maxDiscountAmount > 0
    ) {
      discountPiasters = Math.min(discountPiasters, Math.round(coupon.maxDiscountAmount * 100));
    }
  } else {
    discountPiasters = Math.round(Math.max(0, Number(coupon.discountValue) || 0) * 100);
  }
  const clampedPiasters = Math.min(discountPiasters, Math.max(0, subtotalPiasters - 100));
  return roundMoney(clampedPiasters / 100);
}

export function calculateCartTotals(
  items: CartItem[],
  settings: Pick<StoreSettings, 'deliveryFee' | 'minimumOrder' | 'freeDeliveryThreshold'>,
  appliedCoupon?: AppliedCouponPreview | null
): {
  itemCount: number;
  originalSubtotal: number;
  couponCode: string;
  couponDiscount: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  meetsMinimumOrder: boolean;
  amountRemainingForMinimum: number;
  freeDeliveryApplied: boolean;
  amountRemainingForFreeDelivery: number;
} {
  const itemCount = items.reduce((sum, item) => sum + Math.max(0, Math.floor(item.quantity)), 0);
  const subtotal = roundMoney(
    items.reduce((sum, item) => {
      const unitPrice =
        typeof item.effectiveUnitPrice === 'number' && item.effectiveUnitPrice > 0
          ? roundMoney(item.effectiveUnitPrice)
          : getEffectivePrice({ price: item.price, salePrice: item.salePrice });
      return sum + unitPrice * Math.max(0, Math.floor(item.quantity));
    }, 0)
  );

  const couponDiscount = items.length > 0 ? computeClientCouponDiscount(subtotal, appliedCoupon) : 0;
  const couponCode = couponDiscount > 0 && appliedCoupon?.code ? appliedCoupon.code : '';
  const discountedSubtotal =
    items.length > 0 && couponDiscount > 0 ? Math.max(1, roundMoney(subtotal - couponDiscount)) : subtotal;

  const threshold = Math.max(0, Number(settings.freeDeliveryThreshold) || 0);
  const freeDeliveryApplied = items.length > 0 && threshold > 0 && subtotal >= threshold;
  const amountRemainingForFreeDelivery =
    threshold > 0 && !freeDeliveryApplied ? roundMoney(Math.max(0, threshold - subtotal)) : 0;

  const baseFee = roundMoney(Math.max(0, Number(settings.deliveryFee) || 0));
  const deliveryFee = items.length === 0 ? 0 : freeDeliveryApplied ? 0 : baseFee;
  const total = roundMoney(discountedSubtotal + deliveryFee);
  const minimumOrder = Math.max(0, Number(settings.minimumOrder) || 0);
  const meetsMinimumOrder = subtotal >= minimumOrder;
  const amountRemainingForMinimum = meetsMinimumOrder ? 0 : roundMoney(minimumOrder - subtotal);

  return {
    itemCount,
    originalSubtotal: subtotal,
    couponCode,
    couponDiscount,
    subtotal,
    deliveryFee,
    total,
    meetsMinimumOrder,
    amountRemainingForMinimum,
    freeDeliveryApplied,
    amountRemainingForFreeDelivery,
  };
}

export function normalizeEgyptianMobile(rawPhone: string): string {
  const ascii = normalizeDigits(rawPhone).replace(/[\s\-().+]/g, '');
  if (ascii.startsWith('20') && ascii.length === 12 && ascii[2] === '1') {
    return `0${ascii.slice(2)}`;
  }
  if (ascii.startsWith('0020') && ascii.length === 14 && ascii[4] === '1') {
    return `0${ascii.slice(4)}`;
  }
  return ascii;
}

export function isValidEgyptianMobile(rawPhone: string): boolean {
  const normalized = normalizeEgyptianMobile(rawPhone);
  return /^01[0125][0-9]{8}$/.test(normalized);
}

export function validateCheckoutInput(
  input: CheckoutFormInput,
  items: CartItem[],
  settings: Pick<
    StoreSettings,
    'deliveryFee' | 'minimumOrder' | 'isOpen' | 'onlineOrderingEnabled' | 'freeDeliveryThreshold'
  >,
  lang: Language = 'ar'
): {
  valid: boolean;
  errors: Record<string, string>;
  normalizedPhone: string;
} {
  const errors: Record<string, string> = {};
  const normalizedPhone = normalizeEgyptianMobile(input.customerPhone);
  const v = TRANSLATIONS[lang].checkout.validation;

  if (!settings.isOpen || settings.onlineOrderingEnabled === false) {
    errors.storeClosed = v.storeClosed;
  }

  if (items.length === 0) {
    errors.cart = v.emptyCart;
  } else {
    const totals = calculateCartTotals(items, settings);
    if (!totals.meetsMinimumOrder) {
      errors.minimumOrder = interpolate(v.minimumOrder, {
        min: formatCurrency(settings.minimumOrder, lang),
        remaining: formatCurrency(totals.amountRemainingForMinimum, lang),
      });
    }
  }

  if (input.customerName.trim().length < 2) {
    errors.customerName = v.nameTooShort;
  } else if (input.customerName.trim().length > 120) {
    errors.customerName = v.nameTooLong;
  }

  if (!isValidEgyptianMobile(normalizedPhone)) {
    errors.customerPhone = v.invalidPhone;
  }

  if (!input.deliveryArea.trim()) {
    errors.deliveryArea = v.areaRequired;
  }

  if (input.deliveryAddress.trim().length < 5) {
    errors.deliveryAddress = v.addressTooShort;
  } else if (input.deliveryAddress.trim().length > 400) {
    errors.deliveryAddress = v.addressTooLong;
  }

  if (input.landmark.trim().length > 200) {
    errors.landmark = v.landmarkTooLong;
  }

  if (input.notes.trim().length > 500) {
    errors.notes = v.notesTooLong;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedPhone,
  };
}

export function generateOrderNumber(now: Date = new Date()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  return `SF-${yy}${mm}${dd}-${randomPart}`;
}

export function buildOrderSnapshot(params: {
  orderNumber: string;
  input: CheckoutFormInput;
  normalizedPhone: string;
  items: CartItem[];
  deliveryFee: number;
  freeDeliveryThreshold?: number;
  nowIso?: string;
  lang?: Language;
}): Omit<Order, 'id' | 'createdAt' | 'updatedAt'> {
  const lang = params.lang ?? 'ar';
  const nowIso = params.nowIso ?? new Date().toISOString();
  const snapshotItems: OrderItemSnapshot[] = params.items.map((item) => {
    const unitPrice =
      typeof item.effectiveUnitPrice === 'number' && item.effectiveUnitPrice > 0
        ? roundMoney(item.effectiveUnitPrice)
        : getEffectivePrice({ price: item.price, salePrice: item.salePrice });
    const quantity = Math.max(1, Math.min(100, Math.floor(item.quantity)));
    const itemName = getLocalizedCartItemName(item, lang) || item.name;
    return {
      productId: item.productId,
      name: itemName.slice(0, 160),
      unit: item.unit.slice(0, 40),
      unitPrice,
      quantity,
      lineTotal: roundMoney(unitPrice * quantity),
    };
  });

  const subtotal = roundMoney(snapshotItems.reduce((sum, item) => sum + item.lineTotal, 0));
  const threshold = Math.max(0, Number(params.freeDeliveryThreshold) || 0);
  const freeApplied = threshold > 0 && subtotal >= threshold;
  const deliveryFee = freeApplied ? 0 : roundMoney(Math.max(0, params.deliveryFee));
  const total = roundMoney(subtotal + deliveryFee);

  return {
    orderNumber: params.orderNumber,
    customerName: params.input.customerName.trim().slice(0, 120),
    customerPhone: params.normalizedPhone,
    deliveryArea: params.input.deliveryArea.trim().slice(0, 120),
    deliveryAddress: params.input.deliveryAddress.trim().slice(0, 400),
    landmark: params.input.landmark.trim().slice(0, 200),
    preferredDeliveryTime: params.input.preferredDeliveryTime.trim().slice(0, 120),
    notes: params.input.notes.trim().slice(0, 500),
    items: snapshotItems,
    subtotal,
    deliveryFee,
    total,
    paymentMethod: 'cash_on_delivery',
    status: 'new',
    statusHistory: [
      {
        status: 'new',
        updatedAt: nowIso,
        note:
          lang === 'en'
            ? 'Order received from storefront'
            : 'تم استلام الطلب من الموقع الإلكتروني',
      },
    ],
  };
}

export function isPlaceholderWhatsApp(whatsappNumber: string): boolean {
  const trimmed = whatsappNumber.trim();
  if (!trimmed || /x/i.test(trimmed)) return true;
  const digits = normalizeDigits(trimmed).replace(/\D/g, '');
  return digits.length < 10;
}

export function sanitizeWhatsAppNumber(rawNumber: string): string | null {
  if (isPlaceholderWhatsApp(rawNumber)) return null;
  const digits = normalizeDigits(rawNumber).replace(/\D/g, '');
  if (digits.startsWith('0020')) {
    return digits.slice(2);
  }
  if (digits.startsWith('01') && digits.length === 11) {
    return `20${digits.slice(1)}`;
  }
  if (digits.startsWith('20') && digits.length >= 11) {
    return digits;
  }
  return digits.length >= 10 ? digits : null;
}

export function buildWhatsAppOrderMessage(
  order: Pick<
    Order,
    | 'orderNumber'
    | 'customerName'
    | 'customerPhone'
    | 'deliveryArea'
    | 'deliveryAddress'
    | 'landmark'
    | 'preferredDeliveryTime'
    | 'notes'
    | 'items'
    | 'subtotal'
    | 'couponCode'
    | 'couponDiscount'
    | 'deliveryFee'
    | 'total'
  >,
  storeName: string,
  lang: Language = 'ar'
): string {
  const discountVal = Number(order.couponDiscount || 0);
  if (lang === 'en') {
    const lines: string[] = [
      `New Order from *${storeName}*`,
      `Order #: *${order.orderNumber}*`,
      `━━━━━━━━━━━━━━`,
      `*Customer Details:*`,
      `Name: ${order.customerName}`,
      `Mobile: ${order.customerPhone}`,
      `Area: ${order.deliveryArea}`,
      `Address: ${order.deliveryAddress}`,
    ];

    if (order.landmark.trim()) {
      lines.push(`Landmark: ${order.landmark.trim()}`);
    }
    if (order.preferredDeliveryTime.trim()) {
      lines.push(`Preferred Time: ${order.preferredDeliveryTime.trim()}`);
    }

    lines.push(`━━━━━━━━━━━━━━`, `*Ordered Items:*`);
    order.items.forEach((item, index) => {
      const unitLabel = translateUnit(item.unit, 'en');
      lines.push(
        `${index + 1}. ${item.name} (${item.quantity} × ${unitLabel}) — ${formatCurrency(item.unitPrice, 'en')}/unit = ${formatCurrency(item.lineTotal, 'en')}`
      );
    });

    lines.push(
      `━━━━━━━━━━━━━━`,
      `Subtotal: ${formatCurrency(order.subtotal, 'en')}`,
      ...(discountVal > 0
        ? [
            `Coupon (${order.couponCode || 'PROMO'}): -${formatCurrency(discountVal, 'en')}`,
          ]
        : []),
      `Delivery Fee: ${order.deliveryFee === 0 ? 'FREE' : formatCurrency(order.deliveryFee, 'en')}`,
      `*Total Due: ${formatCurrency(order.total, 'en')}*`,
      `Payment Method: Cash on Delivery`
    );

    if (order.notes.trim()) {
      lines.push(`Customer Notes: ${order.notes.trim()}`);
    }

    return lines.join('\n');
  }

  const lines: string[] = [
    `طلب جديد من *${storeName}*`,
    `رقم الطلب: *${order.orderNumber}*`,
    `━━━━━━━━━━━━━━`,
    `*بيانات العميل:*`,
    `الاسم: ${order.customerName}`,
    `الموبايل: ${order.customerPhone}`,
    `المنطقة: ${order.deliveryArea}`,
    `العنوان: ${order.deliveryAddress}`,
  ];

  if (order.landmark.trim()) {
    lines.push(`علامة مميزة: ${order.landmark.trim()}`);
  }
  if (order.preferredDeliveryTime.trim()) {
    lines.push(`الوقت المفضل للتوصيل: ${order.preferredDeliveryTime.trim()}`);
  }

  lines.push(`━━━━━━━━━━━━━━`, `*المنتجات المطلوبة:*`);
  order.items.forEach((item, index) => {
    lines.push(
      `${index + 1}. ${item.name} (${item.quantity} × ${item.unit}) — ${formatCurrency(item.unitPrice, 'ar')} للوحدة = ${formatCurrency(item.lineTotal, 'ar')}`
    );
  });

  lines.push(
    `━━━━━━━━━━━━━━`,
    `المجموع الفرعي: ${formatCurrency(order.subtotal, 'ar')}`,
    ...(discountVal > 0
      ? [`خصم الكوبون (${order.couponCode || 'كوبون'}): -${formatCurrency(discountVal, 'ar')}`]
      : []),
    `رسوم التوصيل: ${order.deliveryFee === 0 ? 'مجاني' : formatCurrency(order.deliveryFee, 'ar')}`,
    `*الإجمالي النهائي: ${formatCurrency(order.total, 'ar')}*`,
    `طريقة الدفع: الدفع نقدًا عند الاستلام`
  );

  if (order.notes.trim()) {
    lines.push(`ملاحظات العميل: ${order.notes.trim()}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppUrl(whatsappNumber: string, message: string): string | null {
  const sanitized = sanitizeWhatsAppNumber(whatsappNumber);
  if (!sanitized) return null;
  return `https://wa.me/${sanitized}?text=${encodeURIComponent(message)}`;
}

export function buildCustomerWhatsAppUrl(customerPhone: string, message?: string): string | null {
  const normalized = normalizeEgyptianMobile(customerPhone);
  if (!isValidEgyptianMobile(normalized)) return null;
  const intl = `20${normalized.slice(1)}`;
  return message
    ? `https://wa.me/${intl}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${intl}`;
}

export function filterAndSortProducts(
  products: Product[],
  options: {
    searchQuery?: string;
    categoryId?: string | null;
    offersOnly?: boolean;
    sortBy?: ProductSortOption;
    promotions?: Promotion[];
    now?: Date;
  }
): Product[] {
  const queryNorm = options.searchQuery ? normalizeArabicText(options.searchQuery) : '';
  const promos = options.promotions ?? [];
  const now = options.now ?? new Date();

  const filtered = products.filter((product) => {
    if (options.categoryId && product.categoryId !== options.categoryId) {
      return false;
    }
    if (options.offersOnly && getDiscountPercent(product, promos, now) <= 0) {
      return false;
    }
    if (queryNorm) {
      const searchableFields = [
        product.name,
        product.nameAr,
        product.nameEn,
        product.description,
        product.descriptionAr,
        product.descriptionEn,
        product.sku,
        product.packageSize,
      ];
      const matches = searchableFields.some(
        (field) => field && normalizeArabicText(field).includes(queryNorm)
      );
      if (!matches) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  switch (options.sortBy) {
    case 'price_asc':
      sorted.sort((a, b) => getEffectivePrice(a, promos, now) - getEffectivePrice(b, promos, now));
      break;
    case 'price_desc':
      sorted.sort((a, b) => getEffectivePrice(b, promos, now) - getEffectivePrice(a, promos, now));
      break;
    case 'discount':
      sorted.sort(
        (a, b) => getDiscountPercent(b, promos, now) - getDiscountPercent(a, promos, now)
      );
      break;
    case 'newest':
      sorted.sort((a, b) => {
        if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
        return a.sortOrder - b.sortOrder;
      });
      break;
    case 'default':
    default:
      sorted.sort((a, b) => a.sortOrder - b.sortOrder);
      break;
  }
  return sorted;
}

export function sortHomepageSections(
  sections?: HomepageSectionConfig[],
  legacySettings?: Pick<
    StoreSettings,
    | 'showCategoriesSection'
    | 'showFeaturedSection'
    | 'showOffersSection'
    | 'showPopularSection'
    | 'showNewSection'
  >
): HomepageSectionConfig[] {
  const source =
    sections && sections.length > 0 ? sections : DEFAULT_HOMEPAGE_SECTIONS;

  const byId = new Map<string, HomepageSectionConfig>();
  for (const def of DEFAULT_HOMEPAGE_SECTIONS) {
    byId.set(def.id, { ...def });
  }
  for (const sec of source) {
    const existing = byId.get(sec.id);
    if (existing) {
      byId.set(sec.id, { ...existing, ...sec });
    }
  }

  if (legacySettings && (!sections || sections.length === 0)) {
    const setVisible = (id: string, v: boolean) => {
      const item = byId.get(id);
      if (item) item.visible = v;
    };
    setVisible('categories', legacySettings.showCategoriesSection);
    setVisible('featured', legacySettings.showFeaturedSection);
    setVisible('offers', legacySettings.showOffersSection);
    setVisible('popular', legacySettings.showPopularSection);
    setVisible('new', legacySettings.showNewSection);
  }

  return Array.from(byId.values()).sort((a, b) => a.sortOrder - b.sortOrder);
}

export function sortBanners(
  banners?: PromoBannerSlide[],
  activeOnly = false
): PromoBannerSlide[] {
  const list = banners && banners.length > 0 ? banners : DEFAULT_PROMO_BANNERS;
  const filtered = activeOnly ? list.filter((b) => b.isActive) : list;
  return [...filtered].sort((a, b) => a.sortOrder - b.sortOrder);
}

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateImageFile(
  file: { type: string; size: number; name?: string },
  lang: Language = 'ar'
): { valid: boolean; error?: string } {
  const tStorage = TRANSLATIONS[lang].storage;
  const mime = (file.type || '').toLowerCase();
  const isMimeAllowed = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mime);
  if (!isMimeAllowed) {
    return { valid: false, error: tStorage.invalidFileType };
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return { valid: false, error: tStorage.fileTooLarge };
  }
  return { valid: true };
}

export function validatePromotionInput(
  input: Pick<Promotion, 'titleAr' | 'discountType' | 'discountValue' | 'startAt' | 'endAt'>,
  lang: Language = 'ar'
): { valid: boolean; error?: string } {
  const p = TRANSLATIONS[lang].admin.promotions;
  if (!input.titleAr || !input.titleAr.trim()) {
    return { valid: false, error: p.validationTitle };
  }
  if (input.discountType === 'percentage') {
    if (!Number.isFinite(input.discountValue) || input.discountValue < 1 || input.discountValue > 95) {
      return { valid: false, error: p.validationDiscount };
    }
  } else if (input.discountType === 'fixed') {
    if (!Number.isFinite(input.discountValue) || input.discountValue <= 0) {
      return { valid: false, error: p.validationDiscount };
    }
  }
  const startMs = Date.parse(input.startAt);
  const endMs = Date.parse(input.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return { valid: false, error: p.validationDates };
  }
  return { valid: true };
}

export function isAuthorizedAdminEmail(
  email: string | null | undefined,
  authorizedEmail: string = AUTHORIZED_ADMIN_EMAIL
): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === authorizedEmail.trim().toLowerCase();
}

export function hasAdminPermission(
  userEmail: string | null | undefined,
  adminRecord: AdminUserRecord | null | undefined,
  permission: AdminPermissionKey
): boolean {
  if (isAuthorizedAdminEmail(userEmail, AUTHORIZED_ADMIN_EMAIL)) {
    return true;
  }
  if (!adminRecord || adminRecord.status !== 'active') {
    return false;
  }
  if (adminRecord.role === 'OWNER') {
    return true;
  }
  return Boolean(adminRecord.permissions?.[permission]);
}

export function resolveOrderSubmitError(err: unknown, lang: Language = 'ar'): string {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message)
        : '';
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const combined = `${code} ${msg}`.toUpperCase();

  if (combined.includes('STORE_CLOSED')) {
    return TRANSLATIONS[lang].checkout.validation.storeClosed;
  }
  if (combined.includes('NO_VALID_ITEMS') || combined.includes('INVALID_CART_SIZE')) {
    return TRANSLATIONS[lang].checkout.validation.emptyCart;
  }
  if (combined.includes('COUPON_NOT_FOUND')) {
    return TRANSLATIONS[lang].coupons.errors.COUPON_NOT_FOUND;
  }
  if (combined.includes('COUPON_INACTIVE')) {
    return TRANSLATIONS[lang].coupons.errors.COUPON_INACTIVE;
  }
  if (combined.includes('COUPON_NOT_STARTED')) {
    return TRANSLATIONS[lang].coupons.errors.COUPON_NOT_STARTED;
  }
  if (combined.includes('COUPON_EXPIRED')) {
    return TRANSLATIONS[lang].coupons.errors.COUPON_EXPIRED;
  }
  if (combined.includes('COUPON_USAGE_LIMIT') || combined.includes('COUPON_UNAVAILABLE')) {
    return TRANSLATIONS[lang].coupons.errors.COUPON_USAGE_LIMIT;
  }
  if (combined.includes('COUPON_MIN_ORDER_NOT_MET')) {
    return lang === 'en'
      ? 'Order subtotal does not meet the applied coupon minimum.'
      : 'إجمالي الطلب أقل من الحد الأدنى المطلوب لتفعيل الكوبون.';
  }
  if (combined.includes('INSUFFICIENT_STOCK') || combined.includes('OUT_OF_STOCK')) {
    return lang === 'en'
      ? 'One or more items in your cart exceed available stock. Please update your cart.'
      : 'الكمية المطلوبة من أحد المنتجات غير متوفرة بالمخزون حاليًا. يرجى تعديل السلة.';
  }
  if (combined.includes('PRODUCT_UNAVAILABLE') || combined.includes('PRODUCT_NOT_AVAILABLE')) {
    return lang === 'en'
      ? 'One or more selected products are currently unavailable. Please review your cart.'
      : 'أحد المنتجات المختارة غير متاح حاليًا. يرجى مراجعة السلة.';
  }
  if (combined.includes('BELOW_MINIMUM_ORDER') || combined.includes('MINIMUM_ORDER_NOT_MET')) {
    return lang === 'en'
      ? 'Your order total is below the store minimum order amount.'
      : 'إجمالي الطلب أقل من الحد الأدنى المسموح به للطلب في المتجر.';
  }
  if (
    combined.includes('SUPABASE_NOT_CONFIGURED') ||
    combined.includes('HTTP_503') ||
    combined.includes('NOT-FOUND') ||
    combined.includes('UNIMPLEMENTED')
  ) {
    return lang === 'en'
      ? 'Online checkout service is temporarily unavailable. Please configure Supabase keys or try again shortly.'
      : 'خدمة إتمام الطلب الإلكتروني غير مفعّلة حاليًا (بانتظار ربط مفاتيح Supabase). يرجى المحاولة لاحقًا.';
  }

  return TRANSLATIONS[lang].checkout.submitError;
}
