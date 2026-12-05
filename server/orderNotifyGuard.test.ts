import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAllowedNotifyOrigin,
  OrderNotifyRateLimiter,
  validateOrderNotifyPayload,
} from './orderNotifyGuard';

function makeValidOrderPayload() {
  return {
    orderNumber: 'SF-260601-1234',
    customerName: 'أحمد محمود',
    customerPhone: '01012345678',
    deliveryArea: 'وسط البلد',
    deliveryAddress: '15 شارع التحرير، الدور الثالث',
    landmark: 'بجوار الصيدلية',
    preferredDeliveryTime: 'مساءً',
    notes: 'يرجى الاتصال قبل الوصول',
    items: [
      { name: 'طماطم بلدي', unit: 'كيلوجرام', unitPrice: 25, quantity: 2, lineTotal: 50 },
      { name: 'زيت زيتون', unit: 'زجاجة', unitPrice: 120.5, quantity: 1, lineTotal: 120.5 },
    ],
    subtotal: 170.5,
    deliveryFee: 20,
    total: 190.5,
    storeNameAr: 'الصفا ماركت',
  };
}

test('validateOrderNotifyPayload accepts valid order snapshot and rejects tampered math/phone/orderNumber', () => {
  const valid = validateOrderNotifyPayload(makeValidOrderPayload());
  assert.equal(valid.ok, true);

  const tamperedTotal = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    total: 1,
  });
  assert.deepEqual(tamperedTotal, { ok: false, error: 'TOTAL_MISMATCH' });

  const tamperedLine = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    items: [{ name: 'طماطم', unit: 'كيلو', unitPrice: 25, quantity: 2, lineTotal: 1 }],
    subtotal: 1,
    total: 21,
  });
  assert.deepEqual(tamperedLine, { ok: false, error: 'ITEM_TOTAL_MISMATCH' });

  const badPhone = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    customerPhone: '12345',
  });
  assert.deepEqual(badPhone, { ok: false, error: 'INVALID_CUSTOMER_PHONE' });

  const badOrderNum = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    orderNumber: 'SPOOFED-1',
  });
  assert.deepEqual(badOrderNum, { ok: false, error: 'INVALID_ORDER_NUMBER' });

  const validCoupon = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    couponCode: 'safa10',
    couponDiscount: 20.5,
    total: 170,
  });
  assert.equal(validCoupon.ok, true);
  if (validCoupon.ok) {
    assert.equal(validCoupon.data.couponCode, 'SAFA10');
    assert.equal(validCoupon.data.couponDiscount, 20.5);
  }

  const excessiveDiscount = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    couponCode: 'EVIL999',
    couponDiscount: 500,
    total: 20,
  });
  assert.deepEqual(excessiveDiscount, { ok: false, error: 'INVALID_COUPON_DISCOUNT' });

  const mismatchedCouponTotal = validateOrderNotifyPayload({
    ...makeValidOrderPayload(),
    couponCode: 'SAFA10',
    couponDiscount: 20,
    total: 190.5,
  });
  assert.deepEqual(mismatchedCouponTotal, { ok: false, error: 'TOTAL_MISMATCH' });
});

test('OrderNotifyRateLimiter deduplicates orderNumber and enforces IP rate cap', () => {
  const limiter = new OrderNotifyRateLimiter(60_000, 3, 60_000);
  const t0 = 1_000_000;

  assert.deepEqual(limiter.checkAndConsume('1.2.3.4', 'SF-260601-1001', t0), { allowed: true });
  // Same orderNumber replay blocked immediately
  assert.deepEqual(limiter.checkAndConsume('1.2.3.4', 'SF-260601-1001', t0 + 100), {
    allowed: false,
    reason: 'DUPLICATE_ORDER_NOTIFICATION',
  });
  assert.deepEqual(limiter.checkAndConsume('1.2.3.4', 'SF-260601-1002', t0 + 200), { allowed: true });
  assert.deepEqual(limiter.checkAndConsume('1.2.3.4', 'SF-260601-1003', t0 + 300), { allowed: true });
  // 4th distinct order from same IP within window is rate-limited
  assert.deepEqual(limiter.checkAndConsume('1.2.3.4', 'SF-260601-1004', t0 + 400), {
    allowed: false,
    reason: 'RATE_LIMITED',
  });
  // Separate IP still allowed
  assert.deepEqual(limiter.checkAndConsume('5.6.7.8', 'SF-260601-1004', t0 + 400), { allowed: true });
});

test('isAllowedNotifyOrigin enforces configured APP_URL while allowing localhost and unset placeholders', () => {
  assert.equal(isAllowedNotifyOrigin(undefined, undefined, 'MY_APP_URL'), true);
  assert.equal(
    isAllowedNotifyOrigin('https://alsafa-market.run.app', undefined, 'https://alsafa-market.run.app'),
    true
  );
  assert.equal(
    isAllowedNotifyOrigin('https://evil.example.com', undefined, 'https://alsafa-market.run.app'),
    false
  );
  assert.equal(
    isAllowedNotifyOrigin('http://localhost:3000', undefined, 'https://alsafa-market.run.app'),
    true
  );
  assert.equal(
    isAllowedNotifyOrigin(
      'https://alsafa-preview-123.vercel.app',
      undefined,
      'https://alsafa-market.vercel.app',
      'alsafa-preview-123.vercel.app'
    ),
    true
  );
});
