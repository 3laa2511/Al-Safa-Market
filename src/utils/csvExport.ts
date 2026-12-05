import type { Language } from '../i18n/translations';
import type { Category, Order, Product } from '../types/market';
import { formatDateTime } from './marketLogic';

const FORMULA_PREFIX_REGEX = /^[\s\u00A0]*[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_PREFIX_REGEX.test(text)) {
    text = `'${text}`;
  }
  const escaped = text.replace(/"/g, '""');
  if (/[",\n\r]/.test(text) || text.startsWith("'")) {
    return `"${escaped}"`;
  }
  return escaped;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportOrdersCsv(orders: Order[], lang: Language = 'ar'): string {
  const headers =
    lang === 'en'
      ? [
          'Order Number',
          'Created At',
          'Customer Name',
          'Customer Phone',
          'Delivery Area',
          'Delivery Address',
          'Status',
          'Items Count',
          'Subtotal (EGP)',
          'Coupon Code',
          'Coupon Discount (EGP)',
          'Delivery Fee (EGP)',
          'Total (EGP)',
          'Payment Method',
        ]
      : [
          'رقم الطلب',
          'تاريخ الطلب',
          'اسم العميل',
          'رقم الموبايل',
          'منطقة التوصيل',
          'العنوان التفصيلي',
          'حالة الطلب',
          'عدد الأصناف',
          'المجموع الفرعي (جنيه)',
          'كود الكوبون',
          'قيمة الخصم (جنيه)',
          'رسوم التوصيل (جنيه)',
          'الإجمالي النهائي (جنيه)',
          'طريقة الدفع',
        ];

  const rows = orders.map((order) => [
    order.orderNumber,
    formatDateTime(order.createdAt, lang),
    order.customerName,
    order.customerPhone,
    order.deliveryArea,
    order.deliveryAddress,
    order.status,
    order.items.reduce((sum, item) => sum + (item.quantity || 0), 0),
    order.originalSubtotal ?? order.subtotal,
    order.couponCode || '',
    order.couponDiscount ?? 0,
    order.deliveryFee,
    order.total,
    order.paymentMethod,
  ]);

  return buildCsvContent(headers, rows);
}

export function exportProductsCsv(
  products: Product[],
  categories: Category[],
  lang: Language = 'ar'
): string {
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const headers =
    lang === 'en'
      ? [
          'ID',
          'SKU',
          'Name (AR)',
          'Name (EN)',
          'Category',
          'Unit',
          'Price (EGP)',
          'Sale Price (EGP)',
          'Discount Type',
          'Discount Value',
          'Track Stock',
          'Stock Quantity',
          'Visible',
          'In Stock',
        ]
      : [
          'المعرف',
          'كود المنتج',
          'الاسم (عربي)',
          'الاسم (إنجليزي)',
          'القسم',
          'الوحدة',
          'السعر (جنيه)',
          'سعر العرض (جنيه)',
          'نوع الخصم',
          'قيمة الخصم',
          'تتبع المخزون',
          'الكمية بالمخزون',
          'ظاهر بالمتجر',
          'متوفر للطلب',
        ];

  const rows = products.map((product) => {
    const cat = categoryById.get(product.categoryId);
    const catLabel = cat
      ? lang === 'en'
        ? cat.nameEn || cat.nameAr || cat.name
        : cat.nameAr || cat.name || cat.nameEn
      : product.categoryId;
    return [
      product.id,
      product.sku || '',
      product.nameAr || product.name,
      product.nameEn || '',
      catLabel,
      product.unit,
      product.price,
      product.salePrice ?? '',
      product.discountType || 'none',
      product.discountValue ?? '',
      product.trackStock ? 'Yes' : 'No',
      product.stockQuantity ?? '',
      product.isActive ? 'Yes' : 'No',
      product.isAvailable ? 'Yes' : 'No',
    ];
  });

  return buildCsvContent(headers, rows);
}
