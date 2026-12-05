import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderSnapshot,
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  calculateCartTotals,
  computeClientCouponDiscount,
  filterAndSortProducts,
  formatCurrency,
  getDiscountPercent,
  getEffectivePrice,
  getEffectiveProductDiscount,
  getLocalizedCategoryName,
  getLocalizedProductDescription,
  getLocalizedProductName,
  getPromotionStatus,
  hasAdminPermission,
  hasMissingEnglishTranslation,
  isAuthorizedAdminEmail,
  isPlaceholderWhatsApp,
  isValidEgyptianMobile,
  normalizeEgyptianMobile,
  resolveOrderSubmitError,
  sanitizeWhatsAppNumber,
  sortHomepageSections,
  validateCheckoutInput,
  validateImageFile,
  validatePromotionInput,
} from './marketLogic';
import { TRANSLATIONS } from '../i18n/translations';
import type { AdminUserRecord, CartItem, Product, Promotion } from '../types/market';

test('effective price and discount percentage calculate accurately', () => {
  assert.equal(getEffectivePrice({ price: 100, salePrice: 80 }), 80);
  assert.equal(getEffectivePrice({ price: 100, salePrice: null }), 100);
  assert.equal(getEffectivePrice({ price: 100, salePrice: 120 }), 100);
  assert.equal(getDiscountPercent({ price: 100, salePrice: 75 }), 25);
  assert.equal(getDiscountPercent({ price: 100, salePrice: null }), 0);
});

test('promotions status and effective product discount resolve lowest active price', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  const promos: Promotion[] = [
    {
      id: 'promo-active',
      titleAr: 'عرض الصيف',
      titleEn: 'Summer Deal',
      descriptionAr: 'خصم صيفي',
      descriptionEn: 'Summer discount',
      badgeAr: 'خصم 30%',
      badgeEn: '30% OFF',
      imageUrl: '',
      discountType: 'percentage',
      discountValue: 30,
      productIds: ['p1'],
      startAt: '2026-06-01T00:00:00Z',
      endAt: '2026-06-30T23:59:59Z',
      isActive: true,
      sortOrder: 1,
    },
    {
      id: 'promo-scheduled',
      titleAr: 'عرض قادم',
      titleEn: 'Upcoming Deal',
      descriptionAr: '',
      descriptionEn: '',
      badgeAr: '',
      badgeEn: '',
      imageUrl: '',
      discountType: 'percentage',
      discountValue: 50,
      productIds: ['p1'],
      startAt: '2026-07-01T00:00:00Z',
      endAt: '2026-07-15T23:59:59Z',
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'promo-expired',
      titleAr: 'عرض منتهي',
      titleEn: 'Expired Deal',
      descriptionAr: '',
      descriptionEn: '',
      badgeAr: '',
      badgeEn: '',
      imageUrl: '',
      discountType: 'fixed',
      discountValue: 60,
      productIds: ['p1'],
      startAt: '2026-05-01T00:00:00Z',
      endAt: '2026-05-15T23:59:59Z',
      isActive: true,
      sortOrder: 3,
    },
    {
      id: 'promo-draft',
      titleAr: 'مسودة',
      titleEn: 'Draft Deal',
      descriptionAr: '',
      descriptionEn: '',
      badgeAr: '',
      badgeEn: '',
      imageUrl: '',
      discountType: 'percentage',
      discountValue: 70,
      productIds: ['p1'],
      startAt: '2026-06-01T00:00:00Z',
      endAt: '2026-06-30T23:59:59Z',
      isActive: false,
      sortOrder: 4,
    },
  ];

  assert.equal(getPromotionStatus(promos[0], now), 'active');
  assert.equal(getPromotionStatus(promos[1], now), 'scheduled');
  assert.equal(getPromotionStatus(promos[2], now), 'expired');
  assert.equal(getPromotionStatus(promos[3], now), 'draft');

  const resolved = getEffectiveProductDiscount(
    { id: 'p1', categoryId: 'cat-1', price: 100, salePrice: 80 },
    promos,
    now
  );
  assert.equal(resolved.finalPrice, 70);
  assert.equal(resolved.discountPercent, 30);
  assert.equal(resolved.promotionId, 'promo-active');
  assert.equal(resolved.hasDiscount, true);
});

test('currency formats properly in Arabic and English', () => {
  assert.equal(formatCurrency(125, 'ar'), '125 جنيه');
  assert.equal(formatCurrency(125, 'en'), '125 EGP');
  assert.equal(formatCurrency(19.5, 'en'), '19.50 EGP');
});

test('bilingual product and category fallbacks work safely when English translation is absent', () => {
  const legacyProduct: Product = {
    id: 'legacy-1',
    name: 'سكر أبيض فاخر',
    description: 'عبوة ١ كيلو',
    imageUrl: '',
    categoryId: 'cat-1',
    price: 35,
    salePrice: null,
    unit: 'كيلوجرام',
    isActive: true,
    isAvailable: true,
    isFeatured: false,
    isPopular: false,
    isNew: false,
    sortOrder: 1,
  };

  assert.equal(getLocalizedProductName(legacyProduct, 'ar'), 'سكر أبيض فاخر');
  assert.equal(getLocalizedProductName(legacyProduct, 'en'), 'سكر أبيض فاخر');
  assert.equal(getLocalizedProductDescription(legacyProduct, 'en'), 'عبوة ١ كيلو');
  assert.equal(hasMissingEnglishTranslation(legacyProduct), true);

  const bilingualProduct: Product = {
    ...legacyProduct,
    nameAr: 'سكر أبيض فاخر',
    nameEn: 'Pure White Sugar',
    descriptionAr: 'عبوة ١ كيلو',
    descriptionEn: '1 kg pack',
  };
  assert.equal(getLocalizedProductName(bilingualProduct, 'en'), 'Pure White Sugar');
  assert.equal(getLocalizedProductDescription(bilingualProduct, 'en'), '1 kg pack');
  assert.equal(hasMissingEnglishTranslation(bilingualProduct), false);

  assert.equal(
    getLocalizedCategoryName({ name: 'ألبان', nameAr: 'ألبان', nameEn: 'Dairy' }, 'en'),
    'Dairy'
  );
  assert.equal(getLocalizedCategoryName({ name: 'ألبان' }, 'en'), 'ألبان');
});

test('cart totals compute subtotal, delivery fee, free delivery threshold, total, and minimum order check', () => {
  const items: CartItem[] = [
    {
      productId: 'p1',
      name: 'طماطم',
      nameAr: 'طماطم',
      nameEn: 'Tomatoes',
      imageUrl: '',
      unit: 'كيلوجرام',
      price: 25,
      salePrice: 20,
      quantity: 2,
    },
    {
      productId: 'p2',
      name: 'حليب',
      nameAr: 'حليب',
      nameEn: 'Milk',
      imageUrl: '',
      unit: 'لتر',
      price: 40,
      salePrice: null,
      quantity: 1,
    },
  ];
  const totals = calculateCartTotals(items, {
    deliveryFee: 20,
    minimumOrder: 100,
    freeDeliveryThreshold: 120,
  });
  assert.equal(totals.itemCount, 3);
  assert.equal(totals.subtotal, 80);
  assert.equal(totals.deliveryFee, 20);
  assert.equal(totals.total, 100);
  assert.equal(totals.meetsMinimumOrder, false);
  assert.equal(totals.amountRemainingForMinimum, 20);
  assert.equal(totals.freeDeliveryApplied, false);
  assert.equal(totals.amountRemainingForFreeDelivery, 40);

  const freeTotals = calculateCartTotals(
    [{ ...items[1], quantity: 4 }],
    { deliveryFee: 20, minimumOrder: 50, freeDeliveryThreshold: 120 }
  );
  assert.equal(freeTotals.subtotal, 160);
  assert.equal(freeTotals.freeDeliveryApplied, true);
  assert.equal(freeTotals.deliveryFee, 0);
  assert.equal(freeTotals.total, 160);

  const emptyTotals = calculateCartTotals([], {
    deliveryFee: 20,
    minimumOrder: 50,
    freeDeliveryThreshold: 120,
  });
  assert.equal(emptyTotals.deliveryFee, 0);
  assert.equal(emptyTotals.total, 0);
  assert.equal(emptyTotals.freeDeliveryApplied, false);
});

test('Egyptian mobile validation supports standard and Arabic-Indic digits', () => {
  assert.equal(isValidEgyptianMobile('01012345678'), true);
  assert.equal(isValidEgyptianMobile('011 1234 5678'), true);
  assert.equal(isValidEgyptianMobile('+201212345678'), true);
  assert.equal(isValidEgyptianMobile('٠١٥١٢٣٤٥٦٧٨'), true);
  assert.equal(normalizeEgyptianMobile('٠١٠١٢٣٤٥٦٧٨'), '01012345678');
  assert.equal(isValidEgyptianMobile('01312345678'), false);
  assert.equal(isValidEgyptianMobile('0101234567'), false);
});

test('checkout validation enforces required fields, onlineOrderingEnabled, and localized errors', () => {
  const items: CartItem[] = [
    {
      productId: 'p1',
      name: 'أرز بسمتي',
      nameEn: 'Basmati Rice',
      imageUrl: '',
      unit: 'كيلوجرام',
      price: 85,
      salePrice: null,
      quantity: 1,
    },
  ];

  const paused = validateCheckoutInput(
    {
      customerName: 'أحمد محمود',
      customerPhone: '01098765432',
      deliveryArea: 'المنطقة الأولى',
      deliveryAddress: 'شارع النصر عمارة ١٢ الدور الثالث',
      landmark: '',
      preferredDeliveryTime: '',
      notes: '',
    },
    items,
    {
      deliveryFee: 20,
      minimumOrder: 50,
      isOpen: true,
      onlineOrderingEnabled: false,
      freeDeliveryThreshold: 300,
    },
    'en'
  );
  assert.equal(paused.valid, false);
  assert.ok(paused.errors.storeClosed);

  const badAr = validateCheckoutInput(
    {
      customerName: 'أ',
      customerPhone: '12345',
      deliveryArea: '',
      deliveryAddress: 'قصير',
      landmark: '',
      preferredDeliveryTime: '',
      notes: '',
    },
    items,
    { deliveryFee: 20, minimumOrder: 50, isOpen: true },
    'ar'
  );
  assert.equal(badAr.valid, false);
  assert.match(badAr.errors.customerPhone, /مصري/);

  const badEn = validateCheckoutInput(
    {
      customerName: 'A',
      customerPhone: '12345',
      deliveryArea: '',
      deliveryAddress: 'bad',
      landmark: '',
      preferredDeliveryTime: '',
      notes: '',
    },
    items,
    { deliveryFee: 20, minimumOrder: 50, isOpen: true },
    'en'
  );
  assert.equal(badEn.valid, false);
  assert.match(badEn.errors.customerPhone, /Egyptian mobile/);

  const okResult = validateCheckoutInput(
    {
      customerName: 'أحمد محمود',
      customerPhone: '01098765432',
      deliveryArea: 'المنطقة الأولى',
      deliveryAddress: 'شارع النصر عمارة ١٢ الدور الثالث',
      landmark: 'بجوار المسجد',
      preferredDeliveryTime: 'مساءً',
      notes: 'الاتصال قبل الوصول',
    },
    items,
    { deliveryFee: 20, minimumOrder: 50, isOpen: true },
    'en'
  );
  assert.equal(okResult.valid, true);
  assert.equal(okResult.normalizedPhone, '01098765432');
});

test('order snapshot and WhatsApp message/URL work in Arabic and English', () => {
  assert.equal(isPlaceholderWhatsApp('20XXXXXXXXXX'), true);
  assert.equal(sanitizeWhatsAppNumber('20XXXXXXXXXX'), null);
  assert.equal(sanitizeWhatsAppNumber('01012345678'), '201012345678');

  const snapshot = buildOrderSnapshot({
    orderNumber: 'SF-261202-1042',
    input: {
      customerName: 'منى علي',
      customerPhone: '01234567890',
      deliveryArea: 'الحي الأول',
      deliveryAddress: '١٥ شارع التحرير',
      landmark: 'أمام الصيدلية',
      preferredDeliveryTime: 'بعد الظهر',
      notes: 'بدون أكياس زيادة',
    },
    normalizedPhone: '01234567890',
    items: [
      {
        productId: 'p1',
        name: 'جبنة بيضاء',
        nameAr: 'جبنة بيضاء',
        nameEn: 'White Cheese',
        imageUrl: '',
        unit: 'نصف كيلو',
        price: 95,
        salePrice: 80,
        quantity: 2,
      },
    ],
    deliveryFee: 20,
    freeDeliveryThreshold: 300,
    nowIso: '2026-12-02T12:00:00.000Z',
    lang: 'ar',
  });

  assert.equal(snapshot.subtotal, 160);
  assert.equal(snapshot.total, 180);

  const msgAr = buildWhatsAppOrderMessage(snapshot, 'الصفا ماركت', 'ar');
  assert.match(msgAr, /الصفا ماركت/);
  assert.match(msgAr, /180 جنيه/);

  const msgEn = buildWhatsAppOrderMessage(snapshot, 'Al Safa Market', 'en');
  assert.match(msgEn, /Al Safa Market/);
  assert.match(msgEn, /180 EGP/);
  assert.match(msgEn, /Cash on Delivery/);

  assert.equal(buildWhatsAppUrl('20XXXXXXXXXX', msgAr), null);
  const url = buildWhatsAppUrl('201012345678', msgEn);
  assert.ok(url?.startsWith('https://wa.me/201012345678?text='));
});

test('search filters across both Arabic and English product fields and sorts properly', () => {
  const products: Product[] = [
    {
      id: '1',
      name: 'أرز بسمتي',
      nameAr: 'أرز بسمتي',
      nameEn: 'Long Grain Basmati Rice',
      description: 'أرز فاخر',
      descriptionEn: 'Fluffy rice',
      imageUrl: '',
      categoryId: 'c1',
      price: 90,
      salePrice: null,
      unit: 'كيلوجرام',
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 2,
    },
    {
      id: '2',
      name: 'جبنة بيضاء',
      nameAr: 'جبنة بيضاء',
      nameEn: 'Creamy White Cheese',
      description: 'طازجة',
      descriptionEn: 'Natural dairy',
      imageUrl: '',
      categoryId: 'c2',
      price: 100,
      salePrice: 70,
      unit: 'نصف كيلو',
      isActive: true,
      isAvailable: true,
      isFeatured: true,
      isPopular: true,
      isNew: false,
      sortOrder: 1,
    },
  ];

  assert.equal(filterAndSortProducts(products, { searchQuery: 'ارز' })[0]?.id, '1');
  assert.equal(filterAndSortProducts(products, { searchQuery: 'basmati' })[0]?.id, '1');
  assert.equal(filterAndSortProducts(products, { searchQuery: 'جبنه' })[0]?.id, '2');
  assert.equal(filterAndSortProducts(products, { searchQuery: 'cheese' })[0]?.id, '2');
  assert.equal(filterAndSortProducts(products, { sortBy: 'price_asc' })[0]?.id, '2');
});

test('validateImageFile enforces allowed MIME types and 5 MB size cap', () => {
  assert.equal(validateImageFile({ type: 'image/webp', size: 1024 * 1024 }, 'en').valid, true);
  assert.equal(validateImageFile({ type: 'image/svg+xml', size: 1024 }, 'en').valid, false);
  assert.equal(validateImageFile({ type: 'image/png', size: 6 * 1024 * 1024 }, 'en').valid, false);
  assert.equal(validateImageFile({ type: 'image/jpeg', size: 0 }, 'en').valid, false);
});

test('validatePromotionInput checks title, discount bounds, and chronological dates', () => {
  assert.equal(
    validatePromotionInput(
      {
        titleAr: 'عرض رمضان',
        discountType: 'percentage',
        discountValue: 20,
        startAt: '2026-06-01T10:00:00Z',
        endAt: '2026-06-02T10:00:00Z',
      },
      'en'
    ).valid,
    true
  );
  assert.equal(
    validatePromotionInput(
      {
        titleAr: '',
        discountType: 'percentage',
        discountValue: 20,
        startAt: '2026-06-01T10:00:00Z',
        endAt: '2026-06-02T10:00:00Z',
      },
      'en'
    ).valid,
    false
  );
  assert.equal(
    validatePromotionInput(
      {
        titleAr: 'عرض',
        discountType: 'percentage',
        discountValue: 99,
        startAt: '2026-06-01T10:00:00Z',
        endAt: '2026-06-02T10:00:00Z',
      },
      'en'
    ).valid,
    false
  );
  assert.equal(
    validatePromotionInput(
      {
        titleAr: 'عرض',
        discountType: 'fixed',
        discountValue: 15,
        startAt: '2026-06-05T10:00:00Z',
        endAt: '2026-06-02T10:00:00Z',
      },
      'en'
    ).valid,
    false
  );
});

test('sortHomepageSections preserves order and applies legacy visibility fallback', () => {
  const sections = sortHomepageSections(undefined, {
    showCategoriesSection: true,
    showFeaturedSection: false,
    showOffersSection: true,
    showPopularSection: true,
    showNewSection: false,
  });
  const featured = sections.find((s) => s.id === 'featured');
  const newSec = sections.find((s) => s.id === 'new');
  assert.equal(featured?.visible, false);
  assert.equal(newSec?.visible, false);
});

test('translation dictionaries maintain identical top-level and nested key parity between ar and en', () => {
  function collectPaths(obj: Record<string, unknown>, prefix = ''): string[] {
    const keys: string[] = [];
    for (const [k, val] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        keys.push(...collectPaths(val as Record<string, unknown>, path));
      } else {
        keys.push(path);
      }
    }
    return keys.sort();
  }

  const arPaths = collectPaths(TRANSLATIONS.ar as unknown as Record<string, unknown>);
  const enPaths = collectPaths(TRANSLATIONS.en as unknown as Record<string, unknown>);
  assert.deepEqual(arPaths, enPaths);
});

test('admin authorization email and RBAC permission checks enforce primary owner and status', () => {
  assert.equal(isAuthorizedAdminEmail('alaa.moagaza2016@gmail.com', 'Alaa.moagaza2016@gmail.com'), true);
  assert.equal(isAuthorizedAdminEmail('other@gmail.com', 'Alaa.moagaza2016@gmail.com'), false);
  assert.equal(isAuthorizedAdminEmail(null, 'Alaa.moagaza2016@gmail.com'), false);

  const activeEditor: AdminUserRecord = {
    uid: 'u2',
    email: 'editor@example.com',
    role: 'CATALOG_EDITOR',
    status: 'active',
    permissions: {
      manageProducts: true,
      managePrices: true,
      manageCategories: true,
      managePromotions: false,
      manageOrders: false,
      manageHomepage: false,
      manageAppearance: false,
      manageStoreSettings: false,
      manageAdmins: false,
      viewAuditLogs: false,
    },
  };
  assert.equal(hasAdminPermission('editor@example.com', activeEditor, 'manageProducts'), true);
  assert.equal(hasAdminPermission('editor@example.com', activeEditor, 'manageOrders'), false);
  assert.equal(
    hasAdminPermission('editor@example.com', { ...activeEditor, status: 'disabled' }, 'manageProducts'),
    false
  );
  assert.equal(hasAdminPermission('Alaa.moagaza2016@gmail.com', null, 'manageAdmins'), true);
});

test('resolveOrderSubmitError maps server pricing, coupon, stock, storeClosed, and network errors cleanly', () => {
  assert.equal(
    resolveOrderSubmitError(new Error('STORE_CLOSED'), 'en'),
    TRANSLATIONS.en.checkout.validation.storeClosed
  );
  assert.equal(
    resolveOrderSubmitError(new Error('COUPON_EXPIRED'), 'en'),
    TRANSLATIONS.en.coupons.errors.COUPON_EXPIRED
  );
  assert.equal(
    resolveOrderSubmitError(new Error('COUPON_USAGE_LIMIT'), 'ar'),
    TRANSLATIONS.ar.coupons.errors.COUPON_USAGE_LIMIT
  );
  assert.equal(
    resolveOrderSubmitError(new Error('OUT_OF_STOCK'), 'ar').includes('بالمخزون'),
    true
  );
  assert.equal(
    resolveOrderSubmitError({ code: 'functions/not-found', message: 'not found' }, 'en').includes(
      'temporarily unavailable'
    ),
    true
  );
  assert.equal(
    resolveOrderSubmitError(new Error('Network timeout'), 'ar'),
    TRANSLATIONS.ar.checkout.submitError
  );
});

test('computeClientCouponDiscount, calculateCartTotals with coupon, and buildWhatsAppOrderMessage handle coupons cleanly', () => {
  const coupon = {
    valid: true,
    code: 'SAFA10',
    discountType: 'percentage' as const,
    discountValue: 10,
    minOrderAmount: 100,
    maxDiscountAmount: 25,
    discountAmount: 25,
  };

  assert.equal(computeClientCouponDiscount(90, coupon), 0);
  assert.equal(computeClientCouponDiscount(150, coupon), 15);
  assert.equal(computeClientCouponDiscount(400, coupon), 25);

  const items: CartItem[] = [
    {
      productId: 'p1',
      name: 'زيت',
      nameAr: 'زيت',
      nameEn: 'Oil',
      imageUrl: '',
      unit: 'لتر',
      price: 300,
      salePrice: null,
      quantity: 1,
    },
  ];

  // Original subtotal = 300 >= freeDeliveryThreshold 300 => deliveryFee 0, net total = 275
  const totals = calculateCartTotals(
    items,
    { deliveryFee: 20, minimumOrder: 50, freeDeliveryThreshold: 300 },
    coupon
  );
  assert.equal(totals.originalSubtotal, 300);
  assert.equal(totals.couponCode, 'SAFA10');
  assert.equal(totals.couponDiscount, 25);
  assert.equal(totals.deliveryFee, 0);
  assert.equal(totals.total, 275);

  const waEn = buildWhatsAppOrderMessage(
    {
      orderNumber: 'SF-261203-1111',
      customerName: 'Nadia',
      customerPhone: '01012345678',
      deliveryArea: 'Maadi',
      deliveryAddress: '10 Road 9',
      landmark: '',
      preferredDeliveryTime: '',
      notes: '',
      items: [
        { productId: 'p1', name: 'Oil', unit: 'Liter', unitPrice: 300, quantity: 1, lineTotal: 300 },
      ],
      subtotal: 300,
      couponCode: 'SAFA10',
      couponDiscount: 25,
      deliveryFee: 0,
      total: 275,
    },
    'Al Safa Market',
    'en'
  );
  assert.match(waEn, /Coupon \(SAFA10\): -25 EGP/);
});

