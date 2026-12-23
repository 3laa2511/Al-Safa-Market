import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertLegacyProductCreateAllowed,
  buildProductDbRow,
  createAdminCatalogHandler,
  prepareLegacyProductUpdatePayload,
  resolveInventoryWriteOwner,
} from './handlers/adminCatalogHandler';
import { ApiError, type ApiRequest, type ApiResponse } from './httpTypes';
import { FULL_OWNER_PERMISSIONS } from './rbacLogic';

test('buildProductDbRow recomputes sale_price from structured discount and overrides stale salePrice', () => {
  const row = buildProductDbRow(
    {
      name: 'طماطم',
      nameAr: 'طماطم',
      nameEn: 'Tomatoes',
      description: 'طازجة',
      descriptionAr: 'طازجة',
      descriptionEn: 'Fresh',
      sku: 'VEG-1',
      packageSize: '1 kg',
      imageUrl: '/img.jpg',
      categoryId: 'cat-produce',
      price: 100,
      salePrice: 80, // stale salePrice from previous 20% edit
      discountType: 'percentage',
      discountValue: 30,
      unit: 'كيلوجرام',
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 1,
    },
    'prod-1',
    false,
    true
  );

  assert.equal(row.price, 100);
  assert.equal(row.sale_price, 70);
  assert.equal(row.discount_type, 'percentage');
  assert.equal(row.discount_value, 30);
});

test('buildProductDbRow nullifies rounded sale_price when it equals rawPrice (avoids CHECK violation)', () => {
  const row = buildProductDbRow(
    {
      name: 'منتج صغير',
      nameAr: 'منتج صغير',
      description: '',
      imageUrl: '/img.jpg',
      categoryId: 'cat-produce',
      price: 0.05,
      salePrice: null,
      discountType: 'percentage',
      discountValue: 5, // 0.05 * 0.95 = 0.0475 -> rounds back to 0.05 === price
      unit: 'قطعة',
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 1,
    },
    'prod-tiny',
    true,
    true
  );

  assert.equal(row.price, 0.05);
  assert.equal(row.sale_price, null);
});

test('buildProductDbRow prevents non-price editors from altering existing prices on update', () => {
  const row = buildProductDbRow(
    {
      name: 'زيت زيتون',
      nameAr: 'زيت زيتون',
      description: 'محدث',
      imageUrl: '/img.jpg',
      categoryId: 'cat-pantry',
      price: 1, // Attempted price tamper
      salePrice: 0.5,
      discountType: 'percentage',
      discountValue: 90,
      unit: 'لتر',
      isActive: true,
      isAvailable: true,
      isFeatured: true,
      isPopular: false,
      isNew: false,
      sortOrder: 2,
    },
    'prod-oil',
    false,
    false,
    {
      price: 250,
      sale_price: 220,
      discount_type: 'fixed',
      discount_value: 30,
      discount_start_at: null,
      discount_end_at: null,
    }
  );

  assert.equal(row.price, 250);
  assert.equal(row.sale_price, 220);
  assert.equal(row.discount_type, 'fixed');
  assert.equal(row.discount_value, 30);
});

test('resolveInventoryWriteOwner defaults safely to legacy_storefront on pre-004 rows and honors cutover states', () => {
  assert.equal(resolveInventoryWriteOwner(null), 'legacy_storefront');
  assert.equal(resolveInventoryWriteOwner({}), 'legacy_storefront');
  assert.equal(resolveInventoryWriteOwner({ inventory_write_owner: 'cutover_frozen' }), 'cutover_frozen');
  assert.equal(resolveInventoryWriteOwner({ inventory_write_owner: 'wholesale_erp' }), 'wholesale_erp');
});

test('assertLegacyProductCreateAllowed permits legacy stock before cutover and blocks positive tracked stock after cutover', () => {
  assertLegacyProductCreateAllowed({ track_stock: true, stock_quantity: 25 }, 'legacy_storefront');
  assertLegacyProductCreateAllowed({ track_stock: true, stock_quantity: 0 }, 'wholesale_erp');
  assertLegacyProductCreateAllowed({ track_stock: false, stock_quantity: null }, 'wholesale_erp');

  assert.throws(
    () => assertLegacyProductCreateAllowed({ track_stock: true, stock_quantity: 10 }, 'wholesale_erp'),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'LEGACY_STOCK_WRITE_RETIRED'
  );
  assert.throws(
    () => assertLegacyProductCreateAllowed({ track_stock: true, stock_quantity: 1 }, 'cutover_frozen'),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'LEGACY_STOCK_WRITE_RETIRED'
  );
});

test('prepareLegacyProductUpdatePayload blocks stock edits post-cutover and strips stock columns on non-stock metadata edits', () => {
  const existing = { stock_quantity: 40, track_stock: true, is_available: true };
  const candidate = {
    name: 'زيت ذرة محدث',
    stock_quantity: 40,
    track_stock: true,
    is_available: true,
  };

  // Pre-cutover preserves legacy stock update behavior
  assert.equal(
    prepareLegacyProductUpdatePayload({ ...candidate, stock_quantity: 99 }, existing, 'legacy_storefront').stock_quantity,
    99
  );

  // Post-cutover metadata edit with unchanged stock strips stock columns cleanly
  const sanitized = prepareLegacyProductUpdatePayload(candidate, existing, 'wholesale_erp');
  assert.equal('stock_quantity' in sanitized, false);
  assert.equal('track_stock' in sanitized, false);
  assert.equal('is_available' in sanitized, false);
  assert.equal(sanitized.name, 'زيت ذرة محدث');

  // Post-cutover stock quantity mutation or track_stock toggle is rejected with 409
  assert.throws(
    () =>
      prepareLegacyProductUpdatePayload(
        { ...candidate, stock_quantity: 99 },
        existing,
        'wholesale_erp'
      ),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'LEGACY_STOCK_WRITE_RETIRED'
  );
  assert.throws(
    () =>
      prepareLegacyProductUpdatePayload(
        { ...candidate, track_stock: false },
        existing,
        'cutover_frozen'
      ),
    (err: unknown) => err instanceof ApiError && err.statusCode === 409 && err.code === 'LEGACY_STOCK_WRITE_RETIRED'
  );
});

function createMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res: ApiResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body as Record<string, any>,
  };
}

test('createAdminCatalogHandler routes inline_flags through update_product_flags_atomic and rejects forged identity fields', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  let rpcError: { code?: string; message?: string } | null = null;

  const handler = createAdminCatalogHandler({
    verifyAdmin: async () => ({
      uid: '11111111-1111-4111-8111-111111111111',
      email: 'owner@example.com',
      displayName: 'Owner',
      role: 'OWNER',
      permissions: { ...FULL_OWNER_PERMISSIONS },
      isPrimaryOwner: true,
    }),
    getSupabase: () =>
      ({
        rpc: async (fn: string, params: Record<string, unknown>) => {
          rpcCalls.push({ fn, params });
          return rpcError ? { data: null, error: rpcError } : { data: { ok: true }, error: null };
        },
      }) as any,
  });

  // Forged actorUid rejected 403
  const forged = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: {},
      body: {
        resource: 'products',
        action: 'inline_flags',
        id: 'prod-1',
        actorUid: 'attacker-uid',
        payload: { isFeatured: true },
      },
    } as ApiRequest,
    forged.res
  );
  assert.equal(forged.getStatus(), 403);
  assert.equal(forged.getBody().error, 'FORGED_ACTOR_IDENTITY_REJECTED');
  assert.equal(rpcCalls.length, 0);

  // Valid inline_flags routes through RPC
  const ok = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: { 'x-idempotency-key': 'idem-flags-1' },
      body: {
        resource: 'products',
        action: 'inline_flags',
        id: 'prod-1',
        payload: { isFeatured: true, isNew: false },
      },
    } as ApiRequest,
    ok.res
  );
  assert.equal(ok.getStatus(), 200);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'update_product_flags_atomic');
  assert.equal(rpcCalls[0].params.p_actor_uid, '11111111-1111-4111-8111-111111111111');
  assert.equal(rpcCalls[0].params.p_is_featured, true);
  assert.equal(rpcCalls[0].params.p_is_new, false);
  assert.equal(rpcCalls[0].params.p_idempotency_key, 'idem-flags-1');

  // LEGACY_STOCK_WRITE_RETIRED RPC error maps to 409
  rpcError = { message: 'LEGACY_STOCK_WRITE_RETIRED:wholesale_erp' };
  const retired = createMockRes();
  await handler(
    {
      method: 'PATCH',
      headers: {},
      body: {
        resource: 'products',
        action: 'inline_flags',
        id: 'prod-1',
        payload: { isAvailable: false },
      },
    } as ApiRequest,
    retired.res
  );
  assert.equal(retired.getStatus(), 409);
  assert.equal(retired.getBody().error, 'LEGACY_STOCK_WRITE_RETIRED');
});

test('createAdminCatalogHandler maps FK 23503 on single delete to 409 PRODUCT_REFERENCED and handles bulk_delete partial failure accurately', async () => {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const referencedIds = new Set(['prod-ref-1', 'prod-ref-2']);

  const handler = createAdminCatalogHandler({
    verifyAdmin: async () => ({
      uid: '11111111-1111-4111-8111-111111111111',
      email: 'owner@example.com',
      displayName: 'Owner',
      role: 'OWNER',
      permissions: { ...FULL_OWNER_PERMISSIONS },
      isPrimaryOwner: true,
    }),
    getSupabase: () =>
      ({
        from: (table: string) => ({
          delete: () => ({
            eq: async (_col: string, id: string) => {
              if (table === 'products' && referencedIds.has(id)) {
                return { error: { code: '23503', message: 'violates foreign key constraint' } };
              }
              return { error: null };
            },
          }),
        }),
        rpc: async (fn: string, params: Record<string, unknown>) => {
          rpcCalls.push({ fn, params });
          return { data: null, error: null };
        },
      }) as any,
  });

  // Single referenced delete -> 409 PRODUCT_REFERENCED, zero audit calls
  const singleRef = createMockRes();
  await handler(
    {
      method: 'DELETE',
      headers: {},
      body: { resource: 'products', id: 'prod-ref-1' },
    } as ApiRequest,
    singleRef.res
  );
  assert.equal(singleRef.getStatus(), 409);
  assert.equal(singleRef.getBody().error, 'PRODUCT_REFERENCED');
  assert.equal(rpcCalls.length, 0);

  // Mixed bulk delete -> 207 Multi-Status, deletedIds=['prod-free'], failed=[prod-ref-1], audit logs only prod-free
  const partialBulk = createMockRes();
  await handler(
    {
      method: 'DELETE',
      headers: {},
      body: { resource: 'products', action: 'bulk_delete', ids: ['prod-free', 'prod-ref-1', 'prod-free'] },
    } as ApiRequest,
    partialBulk.res
  );
  assert.equal(partialBulk.getStatus(), 207);
  assert.equal(partialBulk.getBody().ok, false);
  assert.equal(partialBulk.getBody().partial, true);
  assert.deepEqual(partialBulk.getBody().deletedIds, ['prod-free']);
  assert.equal(partialBulk.getBody().failed.length, 1);
  assert.equal(partialBulk.getBody().failed[0].id, 'prod-ref-1');
  assert.equal(partialBulk.getBody().failed[0].code, 'PRODUCT_REFERENCED');
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].fn, 'write_audit_log_atomic');
  assert.deepEqual((rpcCalls[0].params.p_metadata as any).deletedIds, ['prod-free']);

  // All referenced bulk delete -> 409 PRODUCT_REFERENCED, no audit call
  rpcCalls.length = 0;
  const allRef = createMockRes();
  await handler(
    {
      method: 'DELETE',
      headers: {},
      body: { resource: 'products', action: 'bulk_delete', ids: ['prod-ref-1', 'prod-ref-2'] },
    } as ApiRequest,
    allRef.res
  );
  assert.equal(allRef.getStatus(), 409);
  assert.equal(allRef.getBody().error, 'PRODUCT_REFERENCED');
  assert.deepEqual(allRef.getBody().deletedIds, []);
  assert.equal(allRef.getBody().failed.length, 2);
  assert.equal(rpcCalls.length, 0);
});

test('createAdminCatalogHandler maps FK 23001 (ON DELETE RESTRICT) on product and category deletes to 409', async () => {
  const handler = createAdminCatalogHandler({
    verifyAdmin: async () => ({
      uid: '11111111-1111-4111-8111-111111111111',
      email: 'owner@example.com',
      displayName: 'Owner',
      role: 'OWNER',
      permissions: { ...FULL_OWNER_PERMISSIONS },
      isPrimaryOwner: true,
    }),
    getSupabase: () =>
      ({
        from: () => ({
          delete: () => ({
            eq: async () => ({
              error: {
                code: '23001',
                message: 'update or delete on table violates restrict foreign key constraint',
              },
            }),
          }),
        }),
        rpc: async () => ({ data: null, error: null }),
      }) as any,
  });

  const prodRes = createMockRes();
  await handler(
    { method: 'DELETE', headers: {}, body: { resource: 'products', id: 'prod-restrict-1' } } as ApiRequest,
    prodRes.res
  );
  assert.equal(prodRes.getStatus(), 409);
  assert.equal(prodRes.getBody().error, 'PRODUCT_REFERENCED');

  const catRes = createMockRes();
  await handler(
    { method: 'DELETE', headers: {}, body: { resource: 'categories', id: 'cat-restrict-1' } } as ApiRequest,
    catRes.res
  );
  assert.equal(catRes.getStatus(), 409);
  assert.equal(catRes.getBody().error, 'CATEGORY_HAS_PRODUCTS');
});
