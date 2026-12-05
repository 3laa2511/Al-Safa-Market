import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_COUPONS,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from '../../src/constants/defaults.js';
import { getClientIp, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes.js';
import { evaluateServerCoupon, normalizeCouponCode, type CouponRecord } from '../pricing.js';
import {
  getSupabaseAdmin,
  isSupabaseServerConfigured,
  mapCategoryRow,
  mapCouponRow,
  mapProductRow,
  mapPromotionRow,
  mapStoreSettingsRow,
} from '../supabaseAdmin.js';

const couponRateLimiter = new Map<string, number[]>();

function checkCouponRateLimit(clientIp: string, nowMs = Date.now()): boolean {
  const windowMs = 60_000;
  const maxRequests = 20;
  if (couponRateLimiter.size > 500) {
    for (const [ip, list] of couponRateLimiter.entries()) {
      const fresh = list.filter((ts) => nowMs - ts < windowMs);
      if (fresh.length === 0) couponRateLimiter.delete(ip);
      else couponRateLimiter.set(ip, fresh);
    }
  }
  const key = clientIp.trim() || 'unknown';
  const active = (couponRateLimiter.get(key) || []).filter((ts) => nowMs - ts < windowMs);
  if (active.length >= maxRequests) {
    couponRateLimiter.set(key, active);
    return false;
  }
  active.push(nowMs);
  couponRateLimiter.set(key, active);
  return true;
}

async function handleCouponValidation(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!checkCouponRateLimit(getClientIp(req))) {
    res.status(429).json({ valid: false, error: 'RATE_LIMITED', reason: 'RATE_LIMITED' });
    return;
  }

  const body = (req.body || {}) as {
    action?: unknown;
    code?: unknown;
    subtotal?: unknown;
  };
  if (body.action !== 'validate_coupon') {
    res.status(400).json({ valid: false, error: 'INVALID_ACTION', reason: 'INVALID_ACTION' });
    return;
  }

  const normalizedCode = normalizeCouponCode(typeof body.code === 'string' ? body.code : '');
  const subtotal = Number(body.subtotal);
  if (!normalizedCode || normalizedCode.length < 2 || normalizedCode.length > 40) {
    res.status(200).json({
      valid: false,
      code: normalizedCode,
      discountType: 'fixed',
      discountValue: 0,
      minOrderAmount: 0,
      discountAmount: 0,
      reason: 'COUPON_NOT_FOUND',
    });
    return;
  }
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    res.status(400).json({ valid: false, error: 'INVALID_SUBTOTAL', reason: 'INVALID_SUBTOTAL' });
    return;
  }

  try {
    let coupon: CouponRecord | null = null;

    if (!isSupabaseServerConfigured()) {
      const demoMatch = DEMO_COUPONS.find((c) => normalizeCouponCode(c.code) === normalizedCode);
      if (demoMatch) {
        coupon = {
          id: demoMatch.id,
          code: demoMatch.code,
          descriptionAr: demoMatch.descriptionAr,
          descriptionEn: demoMatch.descriptionEn,
          discountType: demoMatch.discountType,
          discountValue: demoMatch.discountValue,
          minOrderAmount: demoMatch.minOrderAmount,
          maxDiscountAmount: demoMatch.maxDiscountAmount,
          maxUses: demoMatch.maxUses,
          usedCount: demoMatch.usedCount,
          startAt: demoMatch.startAt,
          endAt: demoMatch.endAt,
          isActive: demoMatch.isActive,
        };
      }
    } else {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', normalizedCode)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const mapped = mapCouponRow(data as Record<string, unknown>);
        coupon = {
          id: mapped.id,
          code: mapped.code,
          descriptionAr: mapped.descriptionAr,
          descriptionEn: mapped.descriptionEn,
          discountType: mapped.discountType,
          discountValue: mapped.discountValue,
          minOrderAmount: mapped.minOrderAmount,
          maxDiscountAmount: mapped.maxDiscountAmount,
          maxUses: mapped.maxUses,
          usedCount: mapped.usedCount,
          startAt: mapped.startAt,
          endAt: mapped.endAt,
          isActive: mapped.isActive,
        };
      } else {
        const [settingsCnt, catCnt, prodCnt, couponCnt] = await Promise.all([
          supabase.from('store_settings').select('id', { count: 'exact', head: true }),
          supabase.from('categories').select('id', { count: 'exact', head: true }),
          supabase.from('products').select('id', { count: 'exact', head: true }),
          supabase.from('coupons').select('id', { count: 'exact', head: true }),
        ]);
        const isUnseededDemoStore =
          (settingsCnt.count ?? 0) === 0 &&
          (catCnt.count ?? 0) === 0 &&
          (prodCnt.count ?? 0) === 0 &&
          (couponCnt.count ?? 0) === 0;
        if (isUnseededDemoStore) {
          const demoMatch = DEMO_COUPONS.find(
            (c) => normalizeCouponCode(c.code) === normalizedCode
          );
          if (demoMatch) {
            coupon = {
              id: demoMatch.id,
              code: demoMatch.code,
              descriptionAr: demoMatch.descriptionAr,
              descriptionEn: demoMatch.descriptionEn,
              discountType: demoMatch.discountType,
              discountValue: demoMatch.discountValue,
              minOrderAmount: demoMatch.minOrderAmount,
              maxDiscountAmount: demoMatch.maxDiscountAmount,
              maxUses: demoMatch.maxUses,
              usedCount: demoMatch.usedCount,
              startAt: demoMatch.startAt,
              endAt: demoMatch.endAt,
              isActive: demoMatch.isActive,
            };
          }
        }
      }
    }

    const evalRes = evaluateServerCoupon({ coupon, subtotal });
    if (evalRes.valid === false) {
      res.status(200).json({
        valid: false,
        code: normalizedCode,
        discountType: 'fixed',
        discountValue: 0,
        minOrderAmount:
          evalRes.reason === 'COUPON_MIN_ORDER_NOT_MET' && coupon ? coupon.minOrderAmount : 0,
        discountAmount: 0,
        reason: evalRes.reason,
      });
      return;
    }

    res.status(200).json({
      valid: true,
      code: evalRes.code,
      discountType: coupon!.discountType,
      discountValue: coupon!.discountValue,
      maxDiscountAmount: coupon!.maxDiscountAmount ?? null,
      minOrderAmount: coupon!.minOrderAmount,
      discountAmount: evalRes.discountAmount,
      descriptionAr: coupon!.descriptionAr || '',
      descriptionEn: coupon!.descriptionEn || '',
    });
  } catch (err) {
    sendApiError(res, err);
  }
}

export async function handlePublicStore(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'POST') {
    await handleCouponValidation(req, res);
    return;
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  if (!isSupabaseServerConfigured()) {
    res.status(200).json({
      configured: false,
      demoMode: true,
      settings: DEFAULT_STORE_SETTINGS,
      categories: DEMO_CATEGORIES,
      products: DEMO_PRODUCTS,
      promotions: DEMO_PROMOTIONS,
    });
    return;
  }

  try {
    const supabase = getSupabaseAdmin();

    const [settingsResp, categoriesResp, productsResp, promotionsResp] = await Promise.all([
      supabase.from('store_settings').select('*').eq('id', 'main').maybeSingle(),
      supabase
        .from('categories')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('products')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('promotions')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
    ]);

    if (settingsResp.error) throw settingsResp.error;
    if (categoriesResp.error) throw categoriesResp.error;
    if (productsResp.error) throw productsResp.error;
    if (promotionsResp.error) throw promotionsResp.error;

    const hasPersistedStore =
      Boolean(settingsResp.data) ||
      (categoriesResp.data?.length ?? 0) > 0 ||
      (productsResp.data?.length ?? 0) > 0;

    if (!hasPersistedStore) {
      res.status(200).json({
        configured: true,
        demoMode: true,
        settings: DEFAULT_STORE_SETTINGS,
        categories: DEMO_CATEGORIES,
        products: DEMO_PRODUCTS,
        promotions: DEMO_PROMOTIONS,
      });
      return;
    }

    const settings = mapStoreSettingsRow(
      (settingsResp.data as Record<string, unknown> | null) ?? null
    );
    const categories = (categoriesResp.data || []).map((r) =>
      mapCategoryRow(r as Record<string, unknown>)
    );
    const allActiveProducts = (productsResp.data || []).map((r) =>
      mapProductRow(r as Record<string, unknown>)
    );
    const products = settings.showUnavailableProducts
      ? allActiveProducts
      : allActiveProducts.filter((p) => p.isAvailable);
    const promotions = (promotionsResp.data || []).map((r) =>
      mapPromotionRow(r as Record<string, unknown>)
    );

    res.status(200).json({
      configured: true,
      demoMode: false,
      settings,
      categories,
      products,
      promotions,
    });
  } catch (err) {
    sendApiError(res, err);
  }
}
