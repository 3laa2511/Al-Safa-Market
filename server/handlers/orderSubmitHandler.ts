import { ApiError, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import {
  computeServerOrderPricing,
  generateServerOrderNumber,
  isValidEgyptianMobile,
  normalizeCouponCode,
  PricingValidationError,
  type CatalogProductRecord,
  type ComputedOrderLine,
  type CouponRecord,
  type OrderPricingSettings,
  type PromotionRecord,
} from '../pricing';
import { isValidDocId } from '../rbacLogic';
import { getSupabaseAdmin, makeSafeId } from '../supabaseAdmin';

export interface SubmitOrderInputPayload {
  idempotencyKey: string;
  input: {
    customerName: string;
    customerPhone: string;
    deliveryArea: string;
    deliveryAddress: string;
    landmark: string;
    preferredDeliveryTime: string;
    notes: string;
    couponCode?: string;
  };
  normalizedPhone: string;
  items: { productId: string; quantity: number }[];
  couponCode?: string;
  lang: 'ar' | 'en';
}

export interface SubmitOrderOutput {
  orderId: string;
  orderNumber: string;
  originalSubtotal: number;
  couponCode: string;
  couponDiscount: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  items: ComputedOrderLine[];
}

export interface OrderSubmissionRepo {
  findExistingByIdempotencyKey(idempotencyKey: string): Promise<SubmitOrderOutput | null>;
  loadPricingContext(
    productIds: string[],
    normalizedCouponCode?: string
  ): Promise<{
    settings: OrderPricingSettings;
    promotions: PromotionRecord[];
    catalogMap: Map<string, CatalogProductRecord>;
    coupon?: CouponRecord | null;
  }>;
  commitOrderAtomic(params: {
    orderId: string;
    orderNumber: string;
    idempotencyKey: string;
    customerName: string;
    customerPhone: string;
    deliveryArea: string;
    deliveryAddress: string;
    landmark: string;
    preferredDeliveryTime: string;
    notes: string;
    items: ComputedOrderLine[];
    originalSubtotal: number;
    couponId: string | null;
    couponCode: string;
    couponDiscount: number;
    subtotal: number;
    deliveryFee: number;
    total: number;
    statusHistory: Array<{ status: string; updatedAt: string; note: string }>;
  }): Promise<SubmitOrderOutput>;
}

export async function executeOrderSubmit(
  repo: OrderSubmissionRepo,
  payload: SubmitOrderInputPayload
): Promise<SubmitOrderOutput> {
  if (!payload || typeof payload.idempotencyKey !== 'string') {
    throw new ApiError(400, 'INVALID_IDEMPOTENCY_KEY', 'Valid idempotencyKey required.');
  }

  const idempotencyKey = payload.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  if (idempotencyKey.length < 8) {
    throw new ApiError(400, 'INVALID_IDEMPOTENCY_KEY', 'Valid idempotencyKey required.');
  }

  const phone = (payload.normalizedPhone || '').trim();
  if (!isValidEgyptianMobile(phone)) {
    throw new ApiError(400, 'INVALID_CUSTOMER_PHONE', 'Valid Egyptian mobile number required.');
  }

  const customerName =
    typeof payload.input?.customerName === 'string'
      ? payload.input.customerName.trim().slice(0, 120)
      : '';
  const deliveryArea =
    typeof payload.input?.deliveryArea === 'string'
      ? payload.input.deliveryArea.trim().slice(0, 120)
      : '';
  const deliveryAddress =
    typeof payload.input?.deliveryAddress === 'string'
      ? payload.input.deliveryAddress.trim().slice(0, 400)
      : '';

  if (customerName.length < 2 || !deliveryArea || deliveryAddress.length < 5) {
    throw new ApiError(400, 'INCOMPLETE_DELIVERY_DETAILS', 'Incomplete delivery address details.');
  }

  if (!Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > 50) {
    throw new ApiError(400, 'INVALID_ITEMS_LIST', 'Valid items list required.');
  }
  for (const item of payload.items) {
    if (!item || !isValidDocId(item.productId)) {
      throw new ApiError(400, 'INVALID_PRODUCT_ID', 'Invalid productId in cart.');
    }
  }

  const lang: 'ar' | 'en' = payload.lang === 'en' ? 'en' : 'ar';

  const existing = await repo.findExistingByIdempotencyKey(idempotencyKey);
  if (existing) {
    return existing;
  }

  const uniqueProductIds = Array.from(
    new Set(payload.items.map((i) => i.productId).filter(isValidDocId))
  ).slice(0, 50);

  const normalizedCouponCode = normalizeCouponCode(
    payload.couponCode || payload.input?.couponCode || ''
  );

  const { settings, promotions, catalogMap, coupon } = await repo.loadPricingContext(
    uniqueProductIds,
    normalizedCouponCode || undefined
  );

  let computed;
  try {
    computed = computeServerOrderPricing({
      requestedItems: payload.items,
      catalogMap,
      promotions,
      settings,
      lang,
      couponCode: normalizedCouponCode || undefined,
      coupon: coupon ?? null,
    });
  } catch (err) {
    if (err instanceof PricingValidationError) {
      throw new ApiError(
        err.category === 'invalid-argument' ? 400 : 409,
        err.code,
        err.code
      );
    }
    throw err;
  }

  const orderId = makeSafeId('order');
  const orderNumber = generateServerOrderNumber();
  const nowIso = new Date().toISOString();

  return repo.commitOrderAtomic({
    orderId,
    orderNumber,
    idempotencyKey,
    customerName,
    customerPhone: phone,
    deliveryArea,
    deliveryAddress,
    landmark:
      typeof payload.input?.landmark === 'string'
        ? payload.input.landmark.trim().slice(0, 200)
        : '',
    preferredDeliveryTime:
      typeof payload.input?.preferredDeliveryTime === 'string'
        ? payload.input.preferredDeliveryTime.trim().slice(0, 120)
        : '',
    notes:
      typeof payload.input?.notes === 'string'
        ? payload.input.notes.trim().slice(0, 500)
        : '',
    items: computed.items,
    originalSubtotal: computed.originalSubtotal,
    couponId: computed.couponId,
    couponCode: computed.couponCode,
    couponDiscount: computed.couponDiscount,
    subtotal: computed.subtotal,
    deliveryFee: computed.deliveryFee,
    total: computed.total,
    statusHistory: [
      {
        status: 'new',
        updatedAt: nowIso,
        note:
          lang === 'en'
            ? 'Order verified and created by server'
            : 'تم التحقق من الأسعار وتسجيل الطلب من الخادم',
      },
    ],
  });
}

function createSupabaseOrderRepo(): OrderSubmissionRepo {
  const supabase = getSupabaseAdmin();

  return {
    async findExistingByIdempotencyKey(idempotencyKey: string) {
      const { data, error } = await supabase
        .from('orders')
        .select(
          'id, order_number, original_subtotal, coupon_code, coupon_discount, subtotal, delivery_fee, total, items'
        )
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();

      if (error) {
        throw new ApiError(500, 'IDEMPOTENCY_LOOKUP_FAILED', error.message);
      }
      if (!data) return null;
      return {
        orderId: String(data.id),
        orderNumber: String(data.order_number),
        originalSubtotal: Number(data.original_subtotal ?? data.subtotal),
        couponCode: data.coupon_code ? String(data.coupon_code) : '',
        couponDiscount: Number(data.coupon_discount ?? 0),
        subtotal: Number(data.subtotal),
        deliveryFee: Number(data.delivery_fee),
        total: Number(data.total),
        items: (Array.isArray(data.items) ? data.items : []) as ComputedOrderLine[],
      };
    },

    async loadPricingContext(productIds: string[], normalizedCouponCode?: string) {
      const [settingsRes, promosRes, productsRes, couponRes] = await Promise.all([
        supabase
          .from('store_settings')
          .select('is_open, online_ordering_enabled, delivery_fee, free_delivery_threshold, minimum_order')
          .eq('id', 'main')
          .maybeSingle(),
        supabase.from('promotions').select('*').eq('is_active', true),
        productIds.length > 0
          ? supabase.from('products').select('*').in('id', productIds)
          : Promise.resolve({ data: [], error: null }),
        normalizedCouponCode
          ? supabase
              .from('coupons')
              .select('*')
              .eq('code', normalizedCouponCode)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (settingsRes.error) {
        throw new ApiError(500, 'SETTINGS_LOAD_FAILED', settingsRes.error.message);
      }
      if (promosRes.error) {
        throw new ApiError(500, 'PROMOTIONS_LOAD_FAILED', promosRes.error.message);
      }
      if (productsRes.error) {
        throw new ApiError(500, 'PRODUCTS_LOAD_FAILED', productsRes.error.message);
      }
      if (couponRes.error) {
        throw new ApiError(500, 'COUPON_LOAD_FAILED', couponRes.error.message);
      }

      const settings: OrderPricingSettings = settingsRes.data
        ? {
            isOpen: settingsRes.data.is_open !== false,
            onlineOrderingEnabled: settingsRes.data.online_ordering_enabled !== false,
            deliveryFee: Number(settingsRes.data.delivery_fee ?? 20),
            freeDeliveryThreshold: Number(settingsRes.data.free_delivery_threshold ?? 350),
            minimumOrder: Number(settingsRes.data.minimum_order ?? 50),
          }
        : {
            isOpen: true,
            onlineOrderingEnabled: true,
            deliveryFee: 20,
            freeDeliveryThreshold: 350,
            minimumOrder: 50,
          };

      const promotions: PromotionRecord[] = (promosRes.data || []).map((row) => ({
        id: String(row.id),
        discountType: row.discount_type === 'fixed' ? 'fixed' : 'percentage',
        discountValue: Number(row.discount_value ?? 0),
        productIds: Array.isArray(row.product_ids) ? (row.product_ids as string[]) : [],
        categoryId: row.category_id ? String(row.category_id) : undefined,
        startAt: String(row.start_at ?? ''),
        endAt: String(row.end_at ?? ''),
        isActive: row.is_active !== false,
      }));

      const catalogMap = new Map<string, CatalogProductRecord>();
      for (const row of productsRes.data || []) {
        catalogMap.set(String(row.id), {
          id: String(row.id),
          name: String(row.name || row.name_ar || ''),
          nameAr: String(row.name_ar ?? row.name ?? ''),
          nameEn: String(row.name_en ?? ''),
          unit: String(row.unit ?? 'قطعة'),
          categoryId: String(row.category_id ?? ''),
          price: Number(row.price ?? 0),
          salePrice:
            row.sale_price !== null && row.sale_price !== undefined
              ? Number(row.sale_price)
              : null,
          discountType: (row.discount_type as CatalogProductRecord['discountType']) || 'none',
          discountValue:
            row.discount_value !== null && row.discount_value !== undefined
              ? Number(row.discount_value)
              : null,
          discountStartAt: row.discount_start_at ? String(row.discount_start_at) : null,
          discountEndAt: row.discount_end_at ? String(row.discount_end_at) : null,
          isActive: row.is_active !== false,
          isAvailable: row.is_available !== false,
          trackStock: Boolean(row.track_stock),
          stockQuantity:
            row.stock_quantity !== null && row.stock_quantity !== undefined
              ? Number(row.stock_quantity)
              : null,
        });
      }

      const couponRow = couponRes.data as Record<string, unknown> | null;
      const coupon: CouponRecord | null = couponRow
        ? {
            id: String(couponRow.id),
            code: String(couponRow.code ?? '').trim().toUpperCase(),
            descriptionAr: String(couponRow.description_ar ?? ''),
            descriptionEn: String(couponRow.description_en ?? ''),
            discountType: couponRow.discount_type === 'fixed' ? 'fixed' : 'percentage',
            discountValue: Number(couponRow.discount_value ?? 0),
            minOrderAmount: Number(couponRow.min_order_amount ?? 0),
            maxDiscountAmount:
              couponRow.max_discount_amount !== null && couponRow.max_discount_amount !== undefined
                ? Number(couponRow.max_discount_amount)
                : null,
            maxUses:
              couponRow.max_uses !== null && couponRow.max_uses !== undefined
                ? Number(couponRow.max_uses)
                : null,
            usedCount: Number(couponRow.used_count ?? 0),
            startAt: String(couponRow.start_at ?? ''),
            endAt: String(couponRow.end_at ?? ''),
            isActive: couponRow.is_active !== false,
          }
        : null;

      return { settings, promotions, catalogMap, coupon };
    },

    async commitOrderAtomic(params) {
      const { data, error } = await supabase.rpc('submit_order_atomic', {
        p_order_id: params.orderId,
        p_order_number: params.orderNumber,
        p_idempotency_key: params.idempotencyKey,
        p_customer_name: params.customerName,
        p_customer_phone: params.customerPhone,
        p_delivery_area: params.deliveryArea,
        p_delivery_address: params.deliveryAddress,
        p_landmark: params.landmark,
        p_preferred_delivery_time: params.preferredDeliveryTime,
        p_notes: params.notes,
        p_items: params.items,
        p_subtotal: params.subtotal,
        p_delivery_fee: params.deliveryFee,
        p_total: params.total,
        p_status_history: params.statusHistory,
        p_original_subtotal: params.originalSubtotal,
        p_coupon_code: params.couponCode,
        p_coupon_discount: params.couponDiscount,
        p_coupon_id: params.couponId,
      });

      if (error) {
        const msg = error.message || '';
        if (msg.includes('LEGACY_ORDERING_RETIRED')) {
          throw new ApiError(409, 'LEGACY_ORDERING_RETIRED', 'Legacy consumer ordering has been retired.');
        }
        if (msg.includes('PRODUCT_UNAVAILABLE:') || msg.includes('INSUFFICIENT_STOCK:')) {
          const code = msg.match(/(PRODUCT_UNAVAILABLE|INSUFFICIENT_STOCK):[a-zA-Z0-9_-]+/)?.[0] || msg;
          throw new ApiError(409, code, code);
        }
        if (msg.includes('COUPON_UNAVAILABLE:')) {
          throw new ApiError(409, 'COUPON_UNAVAILABLE', 'COUPON_UNAVAILABLE');
        }
        throw new ApiError(500, 'ORDER_COMMIT_FAILED', msg);
      }

      const row = (data || {}) as Record<string, unknown>;
      return {
        orderId: String(row.orderId || params.orderId),
        orderNumber: String(row.orderNumber || params.orderNumber),
        originalSubtotal: Number(row.originalSubtotal ?? params.originalSubtotal),
        couponCode: String(row.couponCode ?? params.couponCode),
        couponDiscount: Number(row.couponDiscount ?? params.couponDiscount),
        subtotal: Number(row.subtotal ?? params.subtotal),
        deliveryFee: Number(row.deliveryFee ?? params.deliveryFee),
        total: Number(row.total ?? params.total),
        items: (Array.isArray(row.items) ? row.items : params.items) as ComputedOrderLine[],
      };
    },
  };
}

export async function handleOrderSubmit(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const repo = createSupabaseOrderRepo();
    const result = await executeOrderSubmit(repo, req.body as SubmitOrderInputPayload);
    res.status(200).json(result);
  } catch (err) {
    sendApiError(res, err);
  }
}
