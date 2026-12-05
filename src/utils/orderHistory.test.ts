import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalOrderReceipt } from '../types/market';
import {
  findLocalOrderReceipt,
  getLocalOrderReceipts,
  LOCAL_ORDER_RECEIPTS_KEY,
  saveLocalOrderReceipt,
} from './orderHistory';

function makeMockStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    rawMap: map,
  };
}

function makeReceipt(orderNumber: string, phone = '01012345678'): LocalOrderReceipt {
  return {
    orderNumber,
    customerPhone: phone,
    status: 'new',
    statusHistory: [{ status: 'new', updatedAt: '2026-12-03T12:00:00.000Z' }],
    deliveryArea: 'المعادي',
    createdAt: '2026-12-03T12:00:00.000Z',
    subtotal: 200,
    total: 200,
    deliveryFee: 20,
    couponCode: 'SAFA10',
    couponDiscount: 20,
    items: [
      {
        productId: 'p1',
        name: 'زيت زيتون',
        unit: 'لتر',
        unitPrice: 200,
        quantity: 1,
        lineTotal: 200,
      },
    ],
  };
}

test('saveLocalOrderReceipt normalizes orderNumber/phone, deduplicates, and caps at 10 receipts', () => {
  const storage = makeMockStorage();

  for (let i = 1; i <= 12; i++) {
    const suffix = String(1000 + i);
    saveLocalOrderReceipt(makeReceipt(`sf-261203-${suffix}`, '+201012345678'), storage);
  }

  const stored = getLocalOrderReceipts(storage);
  assert.equal(stored.length, 10);
  assert.equal(stored[0].orderNumber, 'SF-261203-1012');
  assert.equal(stored[0].customerPhone, '01012345678');
  assert.equal(stored.some((r) => r.orderNumber === 'SF-261203-1001'), false);

  // Saving duplicate moves it to top without exceeding 10
  saveLocalOrderReceipt(makeReceipt('SF-261203-1005', '٠١٠١٢٣٤٥٦٧٨'), storage);
  const updated = getLocalOrderReceipts(storage);
  assert.equal(updated.length, 10);
  assert.equal(updated[0].orderNumber, 'SF-261203-1005');
});

test('findLocalOrderReceipt matches case-insensitively and across +20 / Arabic-Indic mobile formats', () => {
  const storage = makeMockStorage();
  saveLocalOrderReceipt(makeReceipt('SF-261203-5544', '01198765432'), storage);

  const foundArabicDigits = findLocalOrderReceipt('sf-261203-5544', '٠١١٩٨٧٦٥٤٣٢', storage);
  assert.ok(foundArabicDigits);
  assert.equal(foundArabicDigits?.orderNumber, 'SF-261203-5544');

  const foundIntl = findLocalOrderReceipt('SF-261203-5544', '+20 11 9876 5432', storage);
  assert.ok(foundIntl);

  assert.equal(findLocalOrderReceipt('SF-261203-5544', '01012345678', storage), null);
});

test('getLocalOrderReceipts gracefully ignores corrupted JSON in storage', () => {
  const storage = makeMockStorage();
  storage.setItem(LOCAL_ORDER_RECEIPTS_KEY, '{invalid-json');
  assert.deepEqual(getLocalOrderReceipts(storage), []);
});
