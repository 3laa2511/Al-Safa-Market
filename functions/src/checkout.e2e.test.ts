/**
 * Isolated End-to-End Server Checkout Test Suite
 * Exercises `executeSubmitOrder` from `functions/src/orders.ts` against an
 * in-memory transactional Firestore test harness (never touches production).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { executeSubmitOrder, type SubmitOrderInputPayload } from './orders';

interface StoredDoc {
  [key: string]: unknown;
}

class InMemoryFirestoreHarness {
  private readonly collections = new Map<string, Map<string, StoredDoc>>();
  private autoIdSeq = 0;

  seed(col: string, id: string, data: StoredDoc) {
    if (!this.collections.has(col)) {
      this.collections.set(col, new Map());
    }
    this.collections.get(col)!.set(id, structuredClone(data));
  }

  readDoc(col: string, id: string): StoredDoc | undefined {
    const val = this.collections.get(col)?.get(id);
    return val ? structuredClone(val) : undefined;
  }

  listCol(col: string): Array<{ id: string; data: StoredDoc }> {
    const map = this.collections.get(col);
    if (!map) return [];
    return Array.from(map.entries()).map(([id, data]) => ({
      id,
      data: structuredClone(data),
    }));
  }

  private docRef(col: string, id?: string) {
    const resolvedId = id ?? `auto-order-${++this.autoIdSeq}`;
    return {
      col,
      id: resolvedId,
    };
  }

  collection(col: string) {
    return {
      doc: (id?: string) => this.docRef(col, id),
      where: (field: string, op: string, value: unknown) => ({
        _kind: 'query' as const,
        col,
        field,
        op,
        value,
      }),
    };
  }

  async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    const snapshotState = new Map<string, Map<string, StoredDoc>>();
    for (const [k, m] of this.collections.entries()) {
      snapshotState.set(k, new Map(Array.from(m.entries()).map(([id, d]) => [id, structuredClone(d)])));
    }
    const stagedWrites: Array<() => void> = [];

    const readFromSnapshot = (ref: { col: string; id: string }) => {
      const data = snapshotState.get(ref.col)?.get(ref.id);
      return {
        id: ref.id,
        exists: data !== undefined,
        data: () => (data ? structuredClone(data) : undefined),
      };
    };

    const tx = {
      get: async (target: { col: string; id?: string; _kind?: string; field?: string; value?: unknown }) => {
        if (target._kind === 'query') {
          const map = snapshotState.get(target.col) ?? new Map<string, StoredDoc>();
          const docs = Array.from(map.entries())
            .filter(([, d]) => d[target.field!] === target.value)
            .map(([id, d]) => ({
              id,
              exists: true,
              data: () => structuredClone(d),
            }));
          return { docs, empty: docs.length === 0 };
        }
        return readFromSnapshot(target as { col: string; id: string });
      },
      getAll: async (...refs: Array<{ col: string; id: string }>) =>
        refs.map((r) => readFromSnapshot(r)),
      set: (ref: { col: string; id: string }, data: StoredDoc) => {
        stagedWrites.push(() => {
          if (!this.collections.has(ref.col)) this.collections.set(ref.col, new Map());
          this.collections.get(ref.col)!.set(ref.id, structuredClone(data));
        });
      },
      update: (ref: { col: string; id: string }, patch: StoredDoc) => {
        stagedWrites.push(() => {
          const existing = this.collections.get(ref.col)?.get(ref.id);
          if (!existing) throw new Error(`Missing doc ${ref.col}/${ref.id}`);
          this.collections.get(ref.col)!.set(ref.id, { ...existing, ...structuredClone(patch) });
        });
      },
    };

    const result = await fn(tx);
    for (const commit of stagedWrites) {
      commit();
    }
    return result;
  }

  asFirestore(): Firestore {
    return this as unknown as Firestore;
  }
}

function buildSeededStore() {
  const db = new InMemoryFirestoreHarness();
  db.seed('storeSettings', 'main', {
    isOpen: true,
    onlineOrderingEnabled: true,
    deliveryFee: 25,
    freeDeliveryThreshold: 300,
    minimumOrder: 50,
  });
  db.seed('products', 'prod-rice', {
    name: 'أرز بسمتي',
    nameAr: 'أرز بسمتي',
    nameEn: 'Basmati Rice',
    unit: 'كيس 1 كجم',
    categoryId: 'cat-staples',
    price: 120,
    salePrice: 100,
    isActive: true,
    isAvailable: true,
    trackStock: true,
    stockQuantity: 4,
  });
  db.seed('products', 'prod-oil', {
    name: 'زيت زيتون',
    nameAr: 'زيت زيتون',
    nameEn: 'Olive Oil',
    unit: 'زجاجة',
    categoryId: 'cat-oils',
    price: 200,
    salePrice: null,
    isActive: true,
    isAvailable: true,
    trackStock: true,
    stockQuantity: 10,
  });
  db.seed('promotions', 'promo-oil', {
    discountType: 'percentage',
    discountValue: 10,
    productIds: ['prod-oil'],
    startAt: '2025-01-01T00:00:00Z',
    endAt: '2030-01-01T00:00:00Z',
    isActive: true,
  });
  return db;
}

const TEST_CUSTOMER_INPUT = {
  customerName: 'عميل اختبار',
  customerPhone: '01012345678',
  deliveryArea: 'منطقة الاختبار',
  deliveryAddress: '10 شارع الاختبار التجريبي',
  landmark: 'بجوار المتجر',
  preferredDeliveryTime: '5 مساءً',
  notes: 'اختبار معزول',
};

test('E2E checkout retrieves catalog, computes server pricing/discounts/delivery, persists order, decrements stock, and deduplicates retries', async () => {
  const db = buildSeededStore();
  const payload: SubmitOrderInputPayload = {
    idempotencyKey: 'idem-checkout-test-001',
    input: TEST_CUSTOMER_INPUT,
    normalizedPhone: '01012345678',
    items: [
      { productId: 'prod-rice', quantity: 1 }, // salePrice 100
      { productId: 'prod-oil', quantity: 1 }, // 200 - 10% promo = 180
    ],
    lang: 'ar',
  };

  const first = await executeSubmitOrder(db.asFirestore(), payload);

  // Server computes: 100 + 180 = 280 subtotal (< 300 threshold => +25 deliveryFee => 305 total)
  assert.equal(first.subtotal, 280);
  assert.equal(first.deliveryFee, 25);
  assert.equal(first.total, 305);
  assert.match(first.orderNumber, /^SF-\d{6}-\d{4}$/);

  const savedOrder = db.readDoc('orders', first.orderId);
  assert.ok(savedOrder);
  assert.equal(savedOrder.pricingSource, 'server');
  assert.equal(savedOrder.paymentMethod, 'cash_on_delivery');
  assert.equal(savedOrder.total, 305);

  const idemRecord = db.readDoc('orderIdempotency', payload.idempotencyKey);
  assert.equal(idemRecord?.orderId, first.orderId);

  // Stock decremented atomically
  assert.equal(db.readDoc('products', 'prod-rice')?.stockQuantity, 3);
  assert.equal(db.readDoc('products', 'prod-oil')?.stockQuantity, 9);

  // Duplicate retry with identical idempotencyKey returns existing order without double-charging stock
  const duplicate = await executeSubmitOrder(db.asFirestore(), payload);
  assert.equal(duplicate.orderId, first.orderId);
  assert.equal(duplicate.orderNumber, first.orderNumber);
  assert.equal(db.listCol('orders').length, 1);
  assert.equal(db.readDoc('products', 'prod-rice')?.stockQuantity, 3);
});

test('E2E checkout applies free delivery threshold and marks product unavailable when stock hits zero', async () => {
  const db = buildSeededStore();
  const result = await executeSubmitOrder(db.asFirestore(), {
    idempotencyKey: 'idem-checkout-test-002',
    input: TEST_CUSTOMER_INPUT,
    normalizedPhone: '01012345678',
    items: [
      { productId: 'prod-rice', quantity: 4 }, // 4 * 100 = 400 >= 300 threshold => free delivery
    ],
    lang: 'en',
  });

  assert.equal(result.subtotal, 400);
  assert.equal(result.deliveryFee, 0);
  assert.equal(result.total, 400);

  const riceAfter = db.readDoc('products', 'prod-rice');
  assert.equal(riceAfter?.stockQuantity, 0);
  assert.equal(riceAfter?.isAvailable, false);
});

test('E2E checkout rejects OUT_OF_STOCK, STORE_CLOSED, and bad idempotencyKey without persisting order', async () => {
  const db = buildSeededStore();

  await assert.rejects(
    executeSubmitOrder(db.asFirestore(), {
      idempotencyKey: 'idem-checkout-out-of-stock',
      input: TEST_CUSTOMER_INPUT,
      normalizedPhone: '01012345678',
      items: [{ productId: 'prod-rice', quantity: 99 }],
      lang: 'ar',
    }),
    (err: unknown) =>
      err instanceof HttpsError &&
      err.code === 'failed-precondition' &&
      err.message === 'INSUFFICIENT_STOCK:prod-rice'
  );
  assert.equal(db.listCol('orders').length, 0);
  assert.equal(db.readDoc('products', 'prod-rice')?.stockQuantity, 4);

  db.seed('storeSettings', 'main', {
    isOpen: false,
    onlineOrderingEnabled: true,
    deliveryFee: 25,
    freeDeliveryThreshold: 300,
    minimumOrder: 50,
  });
  await assert.rejects(
    executeSubmitOrder(db.asFirestore(), {
      idempotencyKey: 'idem-checkout-closed',
      input: TEST_CUSTOMER_INPUT,
      normalizedPhone: '01012345678',
      items: [{ productId: 'prod-rice', quantity: 1 }],
      lang: 'ar',
    }),
    (err: unknown) =>
      err instanceof HttpsError &&
      err.code === 'failed-precondition' &&
      err.message === 'STORE_CLOSED'
  );
  assert.equal(db.listCol('orders').length, 0);

  await assert.rejects(
    executeSubmitOrder(db.asFirestore(), {
      idempotencyKey: '!!!!!!',
      input: TEST_CUSTOMER_INPUT,
      normalizedPhone: '01012345678',
      items: [{ productId: 'prod-rice', quantity: 1 }],
      lang: 'ar',
    }),
    (err: unknown) => err instanceof HttpsError && err.code === 'invalid-argument'
  );
});
