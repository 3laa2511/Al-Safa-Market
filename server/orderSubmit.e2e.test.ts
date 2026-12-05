import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from './httpTypes';
import {
  executeOrderSubmit,
  type OrderSubmissionRepo,
  type SubmitOrderInputPayload,
  type SubmitOrderOutput,
} from './handlers/orderSubmitHandler';
import type {
  CatalogProductRecord,
  CouponRecord,
  OrderPricingSettings,
  PromotionRecord,
} from './pricing';

function makeInMemoryRepo(overrides?: {
  settings?: Partial<OrderPricingSettings>;
  products?: CatalogProductRecord[];
  promotions?: PromotionRecord[];
  coupons?: CouponRecord[];
}): OrderSubmissionRepo & {
  ordersByIdem: Map<string, SubmitOrderOutput>;
  stockById: Map<string, number>;
  couponUsedById: Map<string, number>;
} {
  const settings: OrderPricingSettings = {
    isOpen: true,
    onlineOrderingEnabled: true,
    deliveryFee: 20,
    freeDeliveryThreshold: 300,
    minimumOrder: 50,
    ...(overrides?.settings || {}),
  };

  const catalog = new Map<string, CatalogProductRecord>();
  const stockById = new Map<string, number>();

  const defaultProducts: CatalogProductRecord[] = overrides?.products || [
    {
      id: 'prod-1',
      name: 'طماطم بلدي',
      nameAr: 'طماطم بلدي',
      nameEn: 'Local Tomatoes',
      unit: 'كيلوجرام',
      categoryId: 'cat-produce',
      price: 30,
      salePrice: 25,
      isActive: true,
      isAvailable: true,
      trackStock: true,
      stockQuantity: 10,
    },
    {
      id: 'prod-2',
      name: 'زيت زيتون',
      nameAr: 'زيت زيتون',
      nameEn: 'Olive Oil',
      unit: 'لتر',
      categoryId: 'cat-pantry',
      price: 200,
      salePrice: null,
      isActive: true,
      isAvailable: true,
      trackStock: false,
      stockQuantity: null,
    },
  ];

  for (const p of defaultProducts) {
    catalog.set(p.id, { ...p });
    if (p.trackStock && typeof p.stockQuantity === 'number') {
      stockById.set(p.id, p.stockQuantity);
    }
  }

  const promotions: PromotionRecord[] = overrides?.promotions || [
    {
      id: 'promo-1',
      discountType: 'percentage',
      discountValue: 20,
      productIds: ['prod-2'],
      startAt: '2025-01-01T00:00:00.000Z',
      endAt: '2030-12-31T23:59:59.000Z',
      isActive: true,
    },
  ];

  const couponsByCode = new Map<string, CouponRecord>();
  const couponUsedById = new Map<string, number>();
  const defaultCoupons: CouponRecord[] = overrides?.coupons || [
    {
      id: 'coupon-safa10',
      code: 'SAFA10',
      discountType: 'percentage',
      discountValue: 10,
      minOrderAmount: 100,
      maxDiscountAmount: 50,
      maxUses: 2,
      usedCount: 0,
      startAt: '2025-01-01T00:00:00.000Z',
      endAt: '2030-12-31T23:59:59.000Z',
      isActive: true,
    },
    {
      id: 'coupon-expired',
      code: 'EXPIRED5',
      discountType: 'fixed',
      discountValue: 20,
      minOrderAmount: 0,
      maxDiscountAmount: null,
      maxUses: null,
      usedCount: 0,
      startAt: '2020-01-01T00:00:00.000Z',
      endAt: '2021-01-01T00:00:00.000Z',
      isActive: true,
    },
  ];
  for (const cp of defaultCoupons) {
    couponsByCode.set(cp.code.toUpperCase(), { ...cp });
    couponUsedById.set(cp.id, cp.usedCount);
  }

  const ordersByIdem = new Map<string, SubmitOrderOutput>();

  return {
    ordersByIdem,
    stockById,
    couponUsedById,
    async findExistingByIdempotencyKey(key: string) {
      return ordersByIdem.get(key) ?? null;
    },
    async loadPricingContext(productIds: string[], normalizedCouponCode?: string) {
      const subset = new Map<string, CatalogProductRecord>();
      for (const id of productIds) {
        const rec = catalog.get(id);
        if (rec) {
          subset.set(id, {
            ...rec,
            stockQuantity: stockById.has(id) ? stockById.get(id)! : rec.stockQuantity,
          });
        }
      }
      const couponRec = normalizedCouponCode ? couponsByCode.get(normalizedCouponCode) : undefined;
      return {
        settings,
        promotions,
        catalogMap: subset,
        coupon: couponRec
          ? { ...couponRec, usedCount: couponUsedById.get(couponRec.id) ?? couponRec.usedCount }
          : null,
      };
    },
    async commitOrderAtomic(params) {
      for (const item of params.items) {
        if (stockById.has(item.productId)) {
          const current = stockById.get(item.productId)!;
          if (current < item.quantity) {
            throw new ApiError(409, `INSUFFICIENT_STOCK:${item.productId}`, 'INSUFFICIENT_STOCK');
          }
          stockById.set(item.productId, current - item.quantity);
        }
      }
      if (params.couponId) {
        const currentUsed = couponUsedById.get(params.couponId) ?? 0;
        couponUsedById.set(params.couponId, currentUsed + 1);
      }
      const output: SubmitOrderOutput = {
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        originalSubtotal: params.originalSubtotal,
        couponCode: params.couponCode,
        couponDiscount: params.couponDiscount,
        subtotal: params.subtotal,
        deliveryFee: params.deliveryFee,
        total: params.total,
        items: params.items,
      };
      ordersByIdem.set(params.idempotencyKey, output);
      return output;
    },
  };
}

function makePayload(overrides?: Partial<SubmitOrderInputPayload>): SubmitOrderInputPayload {
  return {
    idempotencyKey: 'idem-order-submit-001',
    input: {
      customerName: 'عميل الصفا',
      customerPhone: '01012345678',
      deliveryArea: 'منطقة ١',
      deliveryAddress: '10 شارع الجمهورية، الدور الثاني',
      landmark: 'أمام الصيدلية',
      preferredDeliveryTime: 'مساءً',
      notes: '',
    },
    normalizedPhone: '01012345678',
    items: [
      { productId: 'prod-1', quantity: 2 }, // sale 25 * 2 = 50
      { productId: 'prod-2', quantity: 1 }, // promo 20% off 200 = 160
    ],
    lang: 'ar',
    ...(overrides || {}),
  };
}

test('executeOrderSubmit calculates server promos/totals, decrements stock, and deduplicates retries cleanly', async () => {
  const repo = makeInMemoryRepo();

  const first = await executeOrderSubmit(repo, makePayload());
  // subtotal = 50 + 160 = 210 (< 300 free delivery), deliveryFee = 20, total = 230
  assert.equal(first.subtotal, 210);
  assert.equal(first.deliveryFee, 20);
  assert.equal(first.total, 230);
  assert.equal(first.couponDiscount, 0);
  assert.match(first.orderNumber, /^SF-\d{6}-\d{4}$/);
  assert.equal(repo.stockById.get('prod-1'), 8);

  // Retry with identical idempotency key returns original order without double decrementing stock
  const replay = await executeOrderSubmit(repo, makePayload());
  assert.equal(replay.orderId, first.orderId);
  assert.equal(replay.orderNumber, first.orderNumber);
  assert.equal(repo.stockById.get('prod-1'), 8);
});

test('executeOrderSubmit applies server coupon discount, increments usage count, and rejects exhausted/expired coupons', async () => {
  const repo = makeInMemoryRepo();

  // Order 1 with SAFA10: subtotal = 210, 10% = 21 coupon discount, delivery = 20, total = 209
  const ord1 = await executeOrderSubmit(
    repo,
    makePayload({ idempotencyKey: 'idem-coupon-order-1', couponCode: 'safa10' })
  );
  assert.equal(ord1.originalSubtotal, 210);
  assert.equal(ord1.couponCode, 'SAFA10');
  assert.equal(ord1.couponDiscount, 21);
  assert.equal(ord1.deliveryFee, 20);
  assert.equal(ord1.total, 209);
  assert.equal(repo.couponUsedById.get('coupon-safa10'), 1);

  // Order 2 hits maxUses = 2
  const ord2 = await executeOrderSubmit(
    repo,
    makePayload({ idempotencyKey: 'idem-coupon-order-2', couponCode: 'SAFA10' })
  );
  assert.equal(ord2.couponDiscount, 21);
  assert.equal(repo.couponUsedById.get('coupon-safa10'), 2);

  // Order 3 rejected due to usage limit
  await assert.rejects(
    () =>
      executeOrderSubmit(
        repo,
        makePayload({ idempotencyKey: 'idem-coupon-order-3', couponCode: 'SAFA10' })
      ),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'COUPON_USAGE_LIMIT'
  );

  // Expired coupon rejected
  await assert.rejects(
    () =>
      executeOrderSubmit(
        repo,
        makePayload({ idempotencyKey: 'idem-coupon-expired', couponCode: 'EXPIRED5' })
      ),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'COUPON_EXPIRED'
  );
});

test('executeOrderSubmit rejects out-of-stock, closed store, and bad idempotency key cleanly', async () => {
  const repo = makeInMemoryRepo();
  await assert.rejects(
    () =>
      executeOrderSubmit(
        repo,
        makePayload({
          idempotencyKey: 'idem-stock-excess-1',
          items: [{ productId: 'prod-1', quantity: 99 }],
        })
      ),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /INSUFFICIENT_STOCK/.test(err.code)
  );

  const closedRepo = makeInMemoryRepo({ settings: { isOpen: false } });
  await assert.rejects(
    () => executeOrderSubmit(closedRepo, makePayload({ idempotencyKey: 'idem-closed-store-1' })),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'STORE_CLOSED'
  );

  await assert.rejects(
    () => executeOrderSubmit(repo, makePayload({ idempotencyKey: 'short' })),
    (err: unknown) => err instanceof ApiError && err.statusCode === 400 && err.code === 'INVALID_IDEMPOTENCY_KEY'
  );
});
