import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from '../../src/constants/defaults';
import { sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import {
  getSupabaseAdmin,
  isSupabaseServerConfigured,
  mapCategoryRow,
  mapProductRow,
  mapPromotionRow,
  mapStoreSettingsRow,
} from '../supabaseAdmin';

export async function handlePublicStore(req: ApiRequest, res: ApiResponse): Promise<void> {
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
