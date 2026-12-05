import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from './httpTypes';
import {
  checkTrackRateLimit,
  executeOrderTrack,
  sanitizeTrackedOrderRecord,
  type OrderTrackRepo,
} from './handlers/orderTrackHandler';

test('sanitizeTrackedOrderRecord strictly excludes customer PII fields', () => {
  const row = {
    id: 'order-secret-id',
    order_number: 'SF-261203-1234',
    status: 'preparing',
    status_history: [
      { status: 'new', updatedAt: '2026-12-03T10:00:00Z', updatedBy: 'admin@example.com', note: 'Created' },
      { status: 'preparing', updatedAt: '2026-12-03T10:15:00Z', updatedBy: 'staff@example.com' },
    ],
    customer_name: 'عميل سري للغاية',
    customer_phone: '01012345678',
    delivery_area: 'المعادي',
    delivery_address: '١٥ شارع ٩ الدور الخامس شقة ١٢',
    landmark: 'بجوار البنك',
    notes: 'ملاحظة خاصة',
    items: [
      { productId: 'p1', name: 'زيت زيتون', unit: 'لتر', unitPrice: 200, quantity: 1, lineTotal: 200 },
    ],
    subtotal: 200,
    coupon_code: 'SAFA10',
    coupon_discount: 20,
    delivery_fee: 20,
    total: 200,
    created_at: '2026-12-03T10:00:00Z',
  };

  const view = sanitizeTrackedOrderRecord(row, { ar: '45 دقيقة', en: '45 mins' });
  const json = JSON.stringify(view);

  assert.equal(view.orderNumber, 'SF-261203-1234');
  assert.equal(view.status, 'preparing');
  assert.equal(view.deliveryArea, 'المعادي');
  assert.equal(view.couponCode, 'SAFA10');
  assert.equal(view.couponDiscount, 20);
  assert.equal(view.total, 200);
  assert.equal(view.estimatedDeliveryTimeEn, '45 mins');
  assert.equal('customerName' in view, false);
  assert.equal('customerPhone' in view, false);
  assert.equal('deliveryAddress' in view, false);
  assert.equal('landmark' in view, false);
  assert.equal('notes' in view, false);
  assert.equal(json.includes('عميل سري للغاية'), false);
  assert.equal(json.includes('01012345678'), false);
  assert.equal(json.includes('شقة ١٢'), false);
  assert.equal(json.includes('admin@example.com'), false);
  assert.equal(json.includes('updatedBy'), false);
});

test('executeOrderTrack validates orderNumber/phone, unconfigured preview, 404, and matched lookup', async () => {
  const unconfiguredRepo: OrderTrackRepo = {
    isConfigured: () => false,
    async findOrderByNumberAndPhone() {
      throw new Error('Should not query when unconfigured');
    },
  };

  await assert.rejects(
    () => executeOrderTrack(unconfiguredRepo, { orderNumber: 'BAD-1', customerPhone: '01012345678' }),
    (err: unknown) => err instanceof ApiError && err.statusCode === 400 && err.code === 'INVALID_ORDER_NUMBER'
  );

  await assert.rejects(
    () => executeOrderTrack(unconfiguredRepo, { orderNumber: 'SF-261203-1234', customerPhone: '12345' }),
    (err: unknown) => err instanceof ApiError && err.statusCode === 400 && err.code === 'INVALID_CUSTOMER_PHONE'
  );

  const previewResult = await executeOrderTrack(unconfiguredRepo, {
    orderNumber: 'sf-261203-1234',
    customerPhone: '٠١٠١٢٣٤٥٦٧٨',
  });
  assert.deepEqual(previewResult, { configured: false, found: false });

  let capturedPhone = '';
  const configuredRepo: OrderTrackRepo = {
    isConfigured: () => true,
    async findOrderByNumberAndPhone(orderNumber, normalizedPhone) {
      capturedPhone = normalizedPhone;
      if (orderNumber === 'SF-261203-1234' && normalizedPhone === '01012345678') {
        return {
          orderNumber: 'SF-261203-1234',
          status: 'confirmed',
          statusHistory: [{ status: 'new', updatedAt: '2026-12-03T10:00:00Z' }],
          deliveryArea: 'المعادي',
          items: [],
          subtotal: 150,
          couponDiscount: 0,
          deliveryFee: 20,
          total: 170,
        };
      }
      return null;
    },
  };

  const found = await executeOrderTrack(configuredRepo, {
    orderNumber: 'sf-261203-1234',
    customerPhone: '+201012345678',
  });
  assert.equal(capturedPhone, '01012345678');
  assert.equal(found.configured, true);
  assert.equal(found.found, true);
  assert.equal(found.order?.orderNumber, 'SF-261203-1234');

  await assert.rejects(
    () =>
      executeOrderTrack(configuredRepo, {
        orderNumber: 'SF-261203-9999',
        customerPhone: '01012345678',
      }),
    (err: unknown) => err instanceof ApiError && err.statusCode === 404 && err.code === 'ORDER_NOT_FOUND'
  );
});

test('checkTrackRateLimit enforces 15 requests/minute cap per IP', () => {
  const ip = `test-track-ip-${Date.now()}`;
  const t0 = Date.now();
  for (let i = 0; i < 15; i++) {
    assert.equal(checkTrackRateLimit(ip, t0 + i), true);
  }
  assert.equal(checkTrackRateLimit(ip, t0 + 500), false);
  assert.equal(checkTrackRateLimit(`${ip}-other`, t0 + 500), true);
});
