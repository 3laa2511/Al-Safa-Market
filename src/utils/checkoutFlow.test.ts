import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_STORE_SETTINGS } from '../constants/defaults';
import type { CartItem, CheckoutFormInput, Order } from '../types/market';
import { executeCheckoutSubmission } from './checkoutFlow';
import { resolveOrderSubmitError } from './marketLogic';

const TEST_CART: CartItem[] = [
  {
    productId: 'prod-test-1',
    name: 'طماطم بلدي',
    nameAr: 'طماطم بلدي',
    nameEn: 'Local Tomatoes',
    unit: 'كيلوجرام',
    price: 25,
    salePrice: null,
    effectiveUnitPrice: 25,
    imageUrl: 'https://example.com/t.jpg',
    quantity: 2,
  },
];

const TEST_INPUT: CheckoutFormInput = {
  customerName: 'عميل تجريبي',
  customerPhone: '01012345678',
  deliveryArea: 'منطقة الاختبار',
  deliveryAddress: '15 شارع التجربة',
  landmark: '',
  preferredDeliveryTime: '',
  notes: '',
};

const TEST_SETTINGS = {
  ...DEFAULT_STORE_SETTINGS,
  whatsappNumber: '201012345678',
  deliveryFee: 20,
  freeDeliveryThreshold: 300,
  minimumOrder: 30,
};

test('Client checkout E2E uses submitOrder when enabled, respects server totals, and avoids real WhatsApp/email side effects until success', async () => {
  let clearedCart = false;
  let openedWhatsAppUrl: string | null = null;
  let legacyCalled = false;
  let emailPayloadReceived: Record<string, unknown> | null = null;

  const result = await executeCheckoutSubmission({
    useCloudFunctions: true,
    trustedFunctionReady: true,
    idempotencyKey: 'idem-client-e2e-1',
    input: TEST_INPUT,
    normalizedPhone: '01012345678',
    items: TEST_CART,
    settings: TEST_SETTINGS,
    lang: 'ar',
    submitViaFunction: async (payload) => {
      assert.equal(payload.idempotencyKey, 'idem-client-e2e-1');
      assert.deepEqual(payload.items, [{ productId: 'prod-test-1', quantity: 2 }]);
      return {
        orderId: 'ord-srv-1',
        orderNumber: 'SF-261203-9001',
        subtotal: 40, // server promo discount applied
        deliveryFee: 20,
        total: 60,
        items: [
          {
            productId: 'prod-test-1',
            name: 'طماطم بلدي',
            unit: 'كيلوجرام',
            unitPrice: 20,
            quantity: 2,
            lineTotal: 40,
          },
        ],
      };
    },
    createLegacyOrder: async () => {
      legacyCalled = true;
      return 'unused';
    },
    notifyOrder: async (payload) => {
      emailPayloadReceived = payload;
      return { sent: false };
    },
  });

  if (result.order.orderNumber) {
    clearedCart = true;
    openedWhatsAppUrl = result.whatsappUrl;
  }

  assert.equal(legacyCalled, false);
  assert.equal(result.serverVerified, true);
  assert.equal(result.order.total, 60);
  assert.equal(result.order.pricingSource, 'server');
  assert.equal(clearedCart, true);
  assert.ok(openedWhatsAppUrl?.startsWith('https://wa.me/201012345678?text='));
  assert.equal((emailPayloadReceived as Record<string, unknown> | null)?.total, 60);
});

test('Client checkout E2E preserves cart and NEVER opens WhatsApp when submitOrder fails', async () => {
  let clearedCart = false;
  let openedWhatsApp = false;
  let emailCalled = false;

  await assert.rejects(
    async () => {
      try {
        const res = await executeCheckoutSubmission({
          useCloudFunctions: true,
          trustedFunctionReady: true,
          idempotencyKey: 'idem-client-e2e-fail',
          input: TEST_INPUT,
          normalizedPhone: '01012345678',
          items: TEST_CART,
          settings: TEST_SETTINGS,
          lang: 'en',
          submitViaFunction: async () => {
            throw new Error('INSUFFICIENT_STOCK:prod-rice');
          },
          createLegacyOrder: async () => 'unused',
          notifyOrder: async () => {
            emailCalled = true;
            return { sent: true };
          },
        });
        clearedCart = true;
        if (res.whatsappUrl) openedWhatsApp = true;
      } catch (err) {
        const localized = resolveOrderSubmitError(err, 'en');
        assert.match(localized, /available stock/i);
        throw err;
      }
    },
    /INSUFFICIENT_STOCK/
  );

  assert.equal(clearedCart, false);
  assert.equal(openedWhatsApp, false);
  assert.equal(emailCalled, false);
});

test('Legacy client checkout E2E works against legacy rules when Cloud Functions flag is false', async () => {
  let persistedLegacy: Omit<Order, 'id' | 'createdAt' | 'updatedAt'> | null = null;

  const result = await executeCheckoutSubmission({
    useCloudFunctions: false,
    trustedFunctionReady: false,
    idempotencyKey: 'unused-legacy',
    input: TEST_INPUT,
    normalizedPhone: '01012345678',
    items: TEST_CART,
    settings: TEST_SETTINGS,
    lang: 'ar',
    submitViaFunction: async () => {
      throw new Error('SHOULD_NOT_CALL_FUNCTIONS');
    },
    createLegacyOrder: async (payload) => {
      persistedLegacy = payload;
      return 'ord-legacy-1';
    },
    notifyOrder: async () => ({ sent: false }),
  });

  assert.equal(result.serverVerified, false);
  assert.ok(persistedLegacy);
  assert.equal((persistedLegacy as Omit<Order, 'id' | 'createdAt' | 'updatedAt'>).total, 70);
  // Legacy order snapshots omit `pricingSource` to satisfy legacy /firestore.rules `hasOnly` allowlist
  assert.equal((persistedLegacy as Omit<Order, 'id' | 'createdAt' | 'updatedAt'>).pricingSource, undefined);
});
