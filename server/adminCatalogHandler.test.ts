import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertLegacyProductCreateAllowed,
  buildProductDbRow,
  prepareLegacyProductUpdatePayload,
  resolveInventoryWriteOwner,
} from './handlers/adminCatalogHandler';
import { ApiError } from './httpTypes';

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
