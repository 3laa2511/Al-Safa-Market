/**
 * Post-Blaze Firestore Security Rules Verification Suite (20 Adversarial Cases)
 * Covers the full Security Test Matrix plus live admin revocation,
 * own-record read vs list isolation, percentage discount upper bounds, and anonymous catalog tamper denial.
 *
 * Requires Firebase Emulator Suite + Java runtime:
 *   firebase emulators:exec --only firestore "npx tsx --test firestore.rules.test.ts"
 */
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

let testEnv: RulesTestEnvironment;

const OWNER_EMAIL = 'Alaa.moagaza2016@gmail.com';
const DATABASE_ID = 'ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259';

before(async () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules.upgraded'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: 'euphoric-practice-x98sv',
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'storeMeta/ownerLock'), {
      primaryOwnerUid: 'owner-1',
      primaryOwnerEmail: OWNER_EMAIL.toLowerCase(),
    });
    await setDoc(doc(db, 'adminUsers/support-1'), {
      uid: 'support-1',
      email: 'support@example.com',
      role: 'SUPPORT_VIEWER',
      status: 'active',
      permissions: { manageOrders: true, manageProducts: false, managePrices: false },
    });
    await setDoc(doc(db, 'adminUsers/ordermgr-1'), {
      uid: 'ordermgr-1',
      email: 'orders@example.com',
      role: 'ORDER_MANAGER',
      status: 'active',
      permissions: { manageOrders: true },
    });
    await setDoc(doc(db, 'adminUsers/ordermgr-2'), {
      uid: 'ordermgr-2',
      email: 'orders2@example.com',
      role: 'ORDER_MANAGER',
      status: 'active',
      permissions: { manageOrders: true },
    });
    await setDoc(doc(db, 'adminUsers/mgr-1'), {
      uid: 'mgr-1',
      email: 'manager@example.com',
      role: 'MANAGER',
      status: 'active',
      permissions: { manageProducts: true, manageAdmins: false, viewAuditLogs: false },
    });
    await setDoc(doc(db, 'adminUsers/revoked-1'), {
      uid: 'revoked-1',
      email: 'revoked@example.com',
      role: 'MANAGER',
      status: 'revoked',
      permissions: { manageProducts: true, manageOrders: true },
    });

    await setDoc(doc(db, 'categories/cat-1'), {
      name: 'خضروات',
      imageUrl: 'https://example.com/cat.jpg',
      isActive: true,
      sortOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'products/prod-active'), {
      name: 'طماطم',
      description: 'طازجة',
      imageUrl: 'https://example.com/p.jpg',
      categoryId: 'cat-1',
      price: 20,
      unit: 'كيلوجرام',
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'products/prod-hidden'), {
      name: 'مخفي',
      description: 'مخفي',
      imageUrl: 'https://example.com/h.jpg',
      categoryId: 'cat-1',
      price: 50,
      unit: 'قطعة',
      isActive: false,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'orders/ord-1'), {
      orderNumber: 'SF-260101-1111',
      customerName: 'عميل',
      customerPhone: '01012345678',
      deliveryArea: 'المنطقة 1',
      deliveryAddress: 'شارع النيل',
      landmark: '',
      preferredDeliveryTime: '',
      notes: '',
      items: [{ productId: 'prod-active', name: 'طماطم', unit: 'كيلوجرام', unitPrice: 20, quantity: 2, lineTotal: 40 }],
      subtotal: 40,
      deliveryFee: 20,
      total: 60,
      paymentMethod: 'cash_on_delivery',
      status: 'new',
      statusHistory: [{ status: 'new', updatedAt: new Date().toISOString() }],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });
});

test('1. Unauthenticated user cannot read orders', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'orders/ord-1')));
});

test('2. Non-admin authenticated user cannot read orders', async () => {
  const db = testEnv.authenticatedContext('user-1', { email: 'random@gmail.com', email_verified: true }).firestore();
  await assertFails(getDocs(collection(db, 'orders')));
});

test('3. Unverified owner email token cannot write products', async () => {
  const db = testEnv.authenticatedContext('owner-1', { email: OWNER_EMAIL, email_verified: false }).firestore();
  await assertFails(updateDoc(doc(db, 'products/prod-active'), { price: 1, updatedAt: serverTimestamp() }));
});

test('4. Unauthenticated user cannot read hidden product', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'products/prod-hidden')));
});

test('5. Unauthenticated user CAN read active & available product via filtered query', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertSucceeds(
    getDocs(query(collection(db, 'products'), where('isActive', '==', true), where('isAvailable', '==', true)))
  );
});

test('6. Customer cannot bypass submitOrder Cloud Function via direct order create', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(
    setDoc(doc(db, 'orders/ord-spoof'), {
      orderNumber: 'SF-999999-0000',
      subtotal: 1,
      deliveryFee: 0,
      total: 1,
      status: 'new',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('7. SUPPORT_VIEWER cannot update product price or catalog', async () => {
  const db = testEnv
    .authenticatedContext('support-1', {
      email: 'support@example.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'SUPPORT_VIEWER',
      adminPermissions: { manageOrders: true, manageProducts: false, managePrices: false },
    })
    .firestore();
  await assertFails(updateDoc(doc(db, 'products/prod-active'), { price: 1, updatedAt: serverTimestamp() }));
});

test('8. ORDER_MANAGER CAN read orders and update status + statusHistory only', async () => {
  const db = testEnv
    .authenticatedContext('ordermgr-1', {
      email: 'orders@example.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'ORDER_MANAGER',
      adminPermissions: { manageOrders: true },
    })
    .firestore();
  await assertSucceeds(getDoc(doc(db, 'orders/ord-1')));
  await assertSucceeds(
    updateDoc(doc(db, 'orders/ord-1'), {
      status: 'confirmed',
      statusHistory: [
        { status: 'new', updatedAt: '2026-01-01T00:00:00Z' },
        { status: 'confirmed', updatedAt: '2026-01-01T01:00:00Z' },
      ],
      updatedAt: serverTimestamp(),
    })
  );
});

test('9. ORDER_MANAGER cannot tamper with order total or items on update', async () => {
  const db = testEnv
    .authenticatedContext('ordermgr-2', {
      email: 'orders2@example.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'ORDER_MANAGER',
      adminPermissions: { manageOrders: true },
    })
    .firestore();
  await assertFails(
    updateDoc(doc(db, 'orders/ord-1'), {
      total: 0.01,
      updatedAt: serverTimestamp(),
    })
  );
});

test('10. Non-owner manager cannot list adminUsers or read auditLogs, but CAN read own adminUsers doc', async () => {
  const db = testEnv
    .authenticatedContext('mgr-1', {
      email: 'manager@example.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'MANAGER',
      adminPermissions: { manageProducts: true, manageAdmins: false, viewAuditLogs: false },
    })
    .firestore();
  await assertSucceeds(getDoc(doc(db, 'adminUsers/mgr-1')));
  await assertFails(getDocs(collection(db, 'adminUsers')));
  await assertFails(getDocs(collection(db, 'auditLogs')));
});

test('11. Even primary OWNER cannot write directly to auditLogs or adminUsers or storeMeta from client SDK', async () => {
  const db = testEnv
    .authenticatedContext('owner-1', {
      email: OWNER_EMAIL,
      email_verified: true,
      isAdmin: true,
      adminRole: 'OWNER',
    })
    .firestore();
  await assertFails(
    setDoc(doc(db, 'auditLogs/fake-log'), { action: 'TAMPER', createdAt: serverTimestamp() })
  );
  await assertFails(
    setDoc(doc(db, 'adminUsers/fake-admin'), { role: 'OWNER', status: 'active' })
  );
  await assertFails(
    setDoc(doc(db, 'storeMeta/ownerLock'), { primaryOwnerUid: 'attacker' })
  );
});

test('12. Primary OWNER CAN read adminUsers and create valid promotions', async () => {
  const db = testEnv
    .authenticatedContext('owner-1', {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
  await assertSucceeds(getDocs(collection(db, 'adminUsers')));
  await assertSucceeds(
    setDoc(doc(db, 'promotions/promo-1'), {
      titleAr: 'عرض نهاية الأسبوع',
      discountType: 'percentage',
      discountValue: 15,
      productIds: ['prod-active'],
      startAt: '2026-01-01T00:00:00Z',
      endAt: '2026-12-31T23:59:59Z',
      isActive: true,
      sortOrder: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('13. Orders cannot be deleted even by OWNER', async () => {
  const db = testEnv
    .authenticatedContext('owner-1', {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
  await assertFails(deleteDoc(doc(db, 'orders/ord-1')));
});

test('14. Unauthenticated user cannot read orderIdempotency', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'orderIdempotency/key-1')));
});

test('15. Product creation referencing non-existent category fails', async () => {
  const db = testEnv
    .authenticatedContext('owner-1', {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
  await assertFails(
    setDoc(doc(db, `products/prod-bad-${DATABASE_ID.slice(0, 6)}`), {
      name: 'تجربة',
      description: 'وصف',
      imageUrl: 'https://example.com/a.jpg',
      categoryId: 'cat-missing',
      price: 10,
      unit: 'قطعة',
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('16. Revoked admin is immediately blocked in Firestore even with unexpired Custom Claims', async () => {
  const db = testEnv
    .authenticatedContext('revoked-1', {
      email: 'revoked@example.com',
      email_verified: true,
      isAdmin: true,
      adminRole: 'MANAGER',
      adminPermissions: { manageProducts: true, manageOrders: true },
    })
    .firestore();
  await assertFails(getDocs(collection(db, 'orders')));
  await assertFails(updateDoc(doc(db, 'products/prod-active'), { price: 5, updatedAt: serverTimestamp() }));
});

test('17. Primary owner email from mismatched UID after ownerLock is denied', async () => {
  const db = testEnv
    .authenticatedContext('owner-impostor', {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
  await assertFails(getDocs(collection(db, 'orders')));
});

test('18. Percentage promotion > 95% is rejected by rules validation', async () => {
  const db = testEnv
    .authenticatedContext('owner-1', {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
  await assertFails(
    setDoc(doc(db, 'promotions/promo-bad'), {
      titleAr: 'عرض غير صالح',
      discountType: 'percentage',
      discountValue: 99,
      productIds: ['prod-active'],
      startAt: '2026-01-01T00:00:00Z',
      endAt: '2026-12-31T23:59:59Z',
      isActive: true,
      sortOrder: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
});

test('19. Primary owner email without storeMeta/ownerLock is denied by upgraded rules', async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), 'storeMeta/ownerLock'));
  });
  const db = testEnv
    .authenticatedContext('owner-1', {
      email: OWNER_EMAIL,
      email_verified: true,
    })
    .firestore();
  await assertFails(getDocs(collection(db, 'orders')));
});

test('20. Anonymous user cannot modify product price or catalog', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(
    updateDoc(doc(db, 'products/prod-active'), {
      price: 0.01,
      updatedAt: serverTimestamp(),
    })
  );
});
