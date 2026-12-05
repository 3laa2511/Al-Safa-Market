import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category, Order, Product } from '../types/market';
import {
  buildCsvContent,
  exportOrdersCsv,
  exportProductsCsv,
  sanitizeCsvCell,
} from './csvExport';

test('sanitizeCsvCell neutralizes formula injection prefixes and escapes quotes', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+1+2'), `"'+1+2"`);
  assert.equal(sanitizeCsvCell('-SUM(A1:A2)'), `"'-SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('@HYPERLINK("evil")'), `"'@HYPERLINK(""evil"")"`);
  assert.equal(sanitizeCsvCell('  \t=1+1'), `"'  \t=1+1"`);
  assert.equal(sanitizeCsvCell('زيت, بكر'), `"زيت, بكر"`);
  assert.equal(sanitizeCsvCell('عادي'), 'عادي');
  assert.equal(sanitizeCsvCell(null), '');
});

test('buildCsvContent emits UTF-8 BOM and CRLF line endings', () => {
  const csv = buildCsvContent(['Col1', 'Col2'], [['أحمد', '=1+1']]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv, `\uFEFFCol1,Col2\r\nأحمد,"'=1+1"`);
});

test('exportOrdersCsv includes coupon discount fields and bilingual headers safely', () => {
  const orders: Order[] = [
    {
      id: 'ord-1',
      orderNumber: 'SF-261202-1001',
      customerName: '=أحمد',
      customerPhone: '01012345678',
      deliveryArea: 'المعادي',
      deliveryAddress: '10 شارع 9',
      landmark: '',
      preferredDeliveryTime: '',
      notes: '',
      items: [
        { productId: 'p1', name: 'طماطم', unit: 'كيلوجرام', unitPrice: 25, quantity: 4, lineTotal: 100 },
      ],
      originalSubtotal: 100,
      couponCode: 'SAFA10',
      couponDiscount: 10,
      subtotal: 100,
      deliveryFee: 20,
      total: 110,
      paymentMethod: 'cash_on_delivery',
      status: 'confirmed',
      statusHistory: [],
      createdAt: '2026-12-02T10:00:00.000Z',
    },
  ];

  const csvEn = exportOrdersCsv(orders, 'en');
  assert.equal(csvEn.startsWith('\uFEFF'), true);
  assert.match(csvEn, /^[\uFEFF]Order Number,Created At,Customer Name,.*Coupon Code,Coupon Discount \(EGP\),Delivery Fee \(EGP\),Total \(EGP\),Payment Method/);
  assert.match(csvEn, /SF-261202-1001/);
  assert.match(csvEn, /"'=أحمد"/);
  assert.match(csvEn, /,100,SAFA10,10,20,110,cash_on_delivery/);

  const csvAr = exportOrdersCsv(orders, 'ar');
  assert.match(csvAr, /رقم الطلب,تاريخ الطلب/);
  assert.match(csvAr, /كود الكوبون,قيمة الخصم \(جنيه\)/);
});

test('exportProductsCsv maps localized categories and neutralizes product names', () => {
  const categories: Category[] = [
    { id: 'c1', name: 'بقالة', nameAr: 'بقالة', nameEn: 'Pantry', imageUrl: '', sortOrder: 1, isActive: true },
  ];
  const products: Product[] = [
    {
      id: 'p1',
      sku: 'SF-101',
      name: '+سكر أبيض',
      nameAr: '+سكر أبيض',
      nameEn: 'White Sugar',
      description: '',
      imageUrl: '',
      categoryId: 'c1',
      price: 45,
      salePrice: 39,
      unit: 'كيلوجرام',
      trackStock: true,
      stockQuantity: 15,
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: false,
      sortOrder: 1,
    },
  ];

  const csvEn = exportProductsCsv(products, categories, 'en');
  assert.equal(csvEn.startsWith('\uFEFF'), true);
  assert.match(csvEn, /Pantry/);
  assert.match(csvEn, /"'\+سكر أبيض"/);
  assert.match(csvEn, /Yes,15,Yes,Yes/);

  const csvAr = exportProductsCsv(products, categories, 'ar');
  assert.match(csvAr, /بقالة/);
  assert.match(csvAr, /الاسم \(عربي\)/);
});
