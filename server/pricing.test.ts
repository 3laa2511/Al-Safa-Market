import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeServerOrderPricing,
  evaluateServerCoupon,
  isValidEgyptianMobile,
  PricingValidationError,
  type CatalogProductRecord,
  type CouponRecord,
  type PromotionRecord,
} from './pricing';

const baseSettings = {
  isOpen: true,
  onlineOrderingEnabled: true,
  deliveryFee: 20,
  freeDeliveryThreshold: 300,
  minimumOrder: 50,
};

function makeCatalog(): Map<string, CatalogProductRecord> {
  return new Map<string, CatalogProductRecord>([
    [
      'p1',
      {
        id: 'p1',
        name: 'طماطم',
        nameAr: 'طماطم',
        nameEn: 'Tomatoes',
        unit: 'كيلوجرام',
        categoryId: 'cat-1',
        price: 100,
        salePrice: 80,
        isActive: true,
        isAvailable: true,
        trackStock: true,
        stockQuantity: 10,
      },
    ],
    [
      'p2',
      {
        id: 'p2',
        name: 'زيت زيتون',
        nameAr: 'زيت زيتون',
        nameEn: 'Olive Oil',
        unit: 'لتر',
        categoryId: 'cat-2',
        price: 250,
        salePrice: null,
        isActive: true,
        isAvailable: true,
      },
    ],
    [
      'p3_float',
      {
        id: 'p3_float',
        name: 'جبنة',
        nameAr: 'جبنة',
        nameEn: 'Cheese',
        unit: 'علبة',
        categoryId: 'cat-2',
        price: 19.99,
        salePrice: null,
        isActive: true,
        isAvailable: true,
      },
    ],
    [
      'p_hidden',
      {
        id: 'p_hidden',
        name: 'منتج مخفي',
        unit: 'قطعة',
        categoryId: 'cat-1',
        price: 40,
        isActive: false,
        isAvailable: true,
      },
    ],
  ]);
}

test('computeServerOrderPricing ignores client prices and uses catalog + active promotion best price', () => {
  const promos: PromotionRecord[] = [
    {
      id: 'promo-1',
      discountType: 'percentage',
      discountValue: 30,
      productIds: ['p1'],
      startAt: '2025-01-01T00:00:00Z',
      endAt: '2030-01-01T00:00:00Z',
      isActive: true,
    },
  ];
  const res = computeServerOrderPricing({
    requestedItems: [{ productId: 'p1', quantity: 2 }],
    catalogMap: makeCatalog(),
    promotions: promos,
    settings: baseSettings,
    lang: 'en',
    now: new Date('2026-06-01T12:00:00Z'),
  });

  // 30% off 100 = 70 (better than salePrice 80)
  assert.equal(res.items[0].unitPrice, 70);
  assert.equal(res.items[0].discountApplied, 30);
  assert.equal(res.subtotal, 140);
  assert.equal(res.deliveryFee, 20);
  assert.equal(res.total, 160);
});

test('computeServerOrderPricing applies free delivery when threshold reached', () => {
  const res = computeServerOrderPricing({
    requestedItems: [
      { productId: 'p2', quantity: 1 },
      { productId: 'p1', quantity: 1 },
    ],
    catalogMap: makeCatalog(),
    promotions: [],
    settings: baseSettings,
    lang: 'ar',
    now: new Date('2026-06-01T12:00:00Z'),
  });
  // 250 + 80 = 330 >= 300 threshold => deliveryFee = 0
  assert.equal(res.subtotal, 330);
  assert.equal(res.deliveryFee, 0);
  assert.equal(res.total, 330);
});

test('computeServerOrderPricing computes exact integer piaster totals without float drift', () => {
  const res = computeServerOrderPricing({
    requestedItems: [{ productId: 'p3_float', quantity: 3 }],
    catalogMap: makeCatalog(),
    promotions: [],
    settings: { ...baseSettings, deliveryFee: 14.35, freeDeliveryThreshold: 0, minimumOrder: 10 },
    lang: 'en',
    now: new Date('2026-06-01T12:00:00Z'),
  });
  assert.equal(res.items[0].lineTotal, 59.97);
  assert.equal(res.subtotal, 59.97);
  assert.equal(res.deliveryFee, 14.35);
  assert.equal(res.total, 74.32);
});

test('computeServerOrderPricing ignores invalid/NaN/negative promotion discounts safely', () => {
  const promos: PromotionRecord[] = [
    {
      id: 'promo-nan',
      discountType: 'percentage',
      discountValue: Number.NaN,
      productIds: ['p2'],
      startAt: '2025-01-01T00:00:00Z',
      endAt: '2030-01-01T00:00:00Z',
      isActive: true,
    },
    {
      id: 'promo-neg',
      discountType: 'fixed',
      discountValue: -50,
      productIds: ['p2'],
      startAt: '2025-01-01T00:00:00Z',
      endAt: '2030-01-01T00:00:00Z',
      isActive: true,
    },
  ];
  const res = computeServerOrderPricing({
    requestedItems: [{ productId: 'p2', quantity: 1 }],
    catalogMap: makeCatalog(),
    promotions: promos,
    settings: baseSettings,
    lang: 'ar',
    now: new Date('2026-06-01T12:00:00Z'),
  });
  assert.equal(res.items[0].unitPrice, 250);
  assert.equal(res.items[0].discountApplied, 0);
});

test('computeServerOrderPricing rejects hidden products, merged duplicate stock excess, closed store, and minimum order', () => {
  assert.throws(
    () =>
      computeServerOrderPricing({
        requestedItems: [{ productId: 'p_hidden', quantity: 2 }],
        catalogMap: makeCatalog(),
        promotions: [],
        settings: baseSettings,
        lang: 'ar',
      }),
    (err: unknown) => err instanceof PricingValidationError && /PRODUCT_UNAVAILABLE/.test(err.code)
  );

  // Split across two duplicate line entries: 6 + 5 = 11 > stock 10
  assert.throws(
    () =>
      computeServerOrderPricing({
        requestedItems: [
          { productId: 'p1', quantity: 6 },
          { productId: 'p1', quantity: 5 },
        ],
        catalogMap: makeCatalog(),
        promotions: [],
        settings: baseSettings,
        lang: 'ar',
      }),
    (err: unknown) => err instanceof PricingValidationError && /INSUFFICIENT_STOCK/.test(err.code)
  );

  assert.throws(
    () =>
      computeServerOrderPricing({
        requestedItems: [{ productId: 'p1', quantity: 1 }],
        catalogMap: makeCatalog(),
        promotions: [],
        settings: { ...baseSettings, minimumOrder: 200 },
        lang: 'ar',
      }),
    (err: unknown) => err instanceof PricingValidationError && err.code === 'BELOW_MINIMUM_ORDER'
  );

  assert.throws(
    () =>
      computeServerOrderPricing({
        requestedItems: [{ productId: 'p1', quantity: 1 }],
        catalogMap: makeCatalog(),
        promotions: [],
        settings: { ...baseSettings, isOpen: false },
        lang: 'ar',
      }),
    (err: unknown) => err instanceof PricingValidationError && err.code === 'STORE_CLOSED'
  );
});

test('evaluateServerCoupon validates caps, 1 EGP floor, schedules, min order, and usage limits', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  const pctCoupon: CouponRecord = {
    id: 'cp-1',
    code: 'safa10',
    discountType: 'percentage',
    discountValue: 15,
    minOrderAmount: 100,
    maxDiscountAmount: 40,
    maxUses: 10,
    usedCount: 2,
    startAt: '2026-06-01T00:00:00Z',
    endAt: '2026-06-30T23:59:59Z',
    isActive: true,
  };

  // 15% of 400 = 60, capped at 40
  const okPct = evaluateServerCoupon({ coupon: pctCoupon, subtotal: 400, now });
  assert.deepEqual(okPct, { valid: true, couponId: 'cp-1', code: 'SAFA10', discountAmount: 40 });

  // Fixed coupon > subtotal keeps 1 EGP floor
  const fixedLarge: CouponRecord = {
    ...pctCoupon,
    id: 'cp-2',
    code: 'BIG100',
    discountType: 'fixed',
    discountValue: 100,
    minOrderAmount: 50,
    maxDiscountAmount: null,
  };
  const okFixed = evaluateServerCoupon({ coupon: fixedLarge, subtotal: 80, now });
  assert.deepEqual(okFixed, { valid: true, couponId: 'cp-2', code: 'BIG100', discountAmount: 79 });

  assert.deepEqual(evaluateServerCoupon({ coupon: pctCoupon, subtotal: 90, now }), {
    valid: false,
    reason: 'COUPON_MIN_ORDER_NOT_MET',
  });
  assert.deepEqual(evaluateServerCoupon({ coupon: { ...pctCoupon, isActive: false }, subtotal: 200, now }), {
    valid: false,
    reason: 'COUPON_INACTIVE',
  });
  assert.deepEqual(
    evaluateServerCoupon({ coupon: { ...pctCoupon, startAt: '2026-07-01T00:00:00Z' }, subtotal: 200, now }),
    { valid: false, reason: 'COUPON_NOT_STARTED' }
  );
  assert.deepEqual(
    evaluateServerCoupon({ coupon: { ...pctCoupon, endAt: '2026-06-10T00:00:00Z' }, subtotal: 200, now }),
    { valid: false, reason: 'COUPON_EXPIRED' }
  );
  assert.deepEqual(
    evaluateServerCoupon({ coupon: { ...pctCoupon, maxUses: 5, usedCount: 5 }, subtotal: 200, now }),
    { valid: false, reason: 'COUPON_USAGE_LIMIT' }
  );
});

test('computeServerOrderPricing evaluates freeDeliveryThreshold against originalSubtotal before coupon', () => {
  const coupon: CouponRecord = {
    id: 'cp-save50',
    code: 'SAVE50',
    discountType: 'fixed',
    discountValue: 50,
    minOrderAmount: 200,
    maxDiscountAmount: null,
    maxUses: null,
    usedCount: 0,
    startAt: '2025-01-01T00:00:00Z',
    endAt: '2030-01-01T00:00:00Z',
    isActive: true,
  };

  // p2 (250) + p1 (80) = 330 >= 300 free delivery threshold, even though after coupon net subtotal is 280!
  const res = computeServerOrderPricing({
    requestedItems: [
      { productId: 'p2', quantity: 1 },
      { productId: 'p1', quantity: 1 },
    ],
    catalogMap: makeCatalog(),
    promotions: [],
    settings: baseSettings,
    lang: 'en',
    couponCode: 'save50',
    coupon,
    now: new Date('2026-06-01T12:00:00Z'),
  });

  assert.equal(res.originalSubtotal, 330);
  assert.equal(res.couponCode, 'SAVE50');
  assert.equal(res.couponDiscount, 50);
  assert.equal(res.deliveryFee, 0);
  assert.equal(res.total, 280);
});

test('isValidEgyptianMobile accepts 010/011/012/015 and rejects invalid formats', () => {
  assert.equal(isValidEgyptianMobile('01012345678'), true);
  assert.equal(isValidEgyptianMobile('01598765432'), true);
  assert.equal(isValidEgyptianMobile('01912345678'), false);
  assert.equal(isValidEgyptianMobile('12345'), false);
});
