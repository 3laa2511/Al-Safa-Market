import assert from 'node:assert/strict';
import test from 'node:test';
import { buildProductDbRow } from './handlers/adminCatalogHandler';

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
