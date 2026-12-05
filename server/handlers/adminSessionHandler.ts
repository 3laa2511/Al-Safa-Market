import { verifyAdminRequest } from '../authMiddleware.js';
import { getQueryParam, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes.js';
import {
  getSupabaseAdmin,
  mapAdminInvitationRow,
  mapAdminUserRow,
  mapAuditLogRow,
  mapCategoryRow,
  mapCouponRow,
  mapOrderRow,
  mapProductRow,
  mapPromotionRow,
  mapStoreSettingsRow,
} from '../supabaseAdmin.js';

export async function handleAdminSession(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const admin = await verifyAdminRequest(req);
    const include = getQueryParam(req, 'include');
    if (include !== 'data') {
      res.status(200).json({ admin });
      return;
    }

    const supabase = getSupabaseAdmin();
    const isOwner = admin.role === 'OWNER';
    const perms = admin.permissions;

    const [
      settingsRes,
      categoriesRes,
      productsRes,
      promotionsRes,
      couponsRes,
      ordersRes,
      teamRes,
      invitesRes,
      auditRes,
    ] = await Promise.all([
      supabase.from('store_settings').select('*').eq('id', 'main').maybeSingle(),
      supabase.from('categories').select('*').order('sort_order', { ascending: true }),
      supabase.from('products').select('*').order('sort_order', { ascending: true }),
      supabase.from('promotions').select('*').order('sort_order', { ascending: true }),
      isOwner || perms.managePromotions
        ? supabase.from('coupons').select('*').order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      isOwner || perms.manageOrders
        ? supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(250)
        : Promise.resolve({ data: [], error: null }),
      isOwner || perms.manageAdmins
        ? supabase.from('admin_users').select('*').order('created_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      isOwner || perms.manageAdmins
        ? supabase.from('admin_invitations').select('*').order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      isOwner || perms.viewAuditLogs
        ? supabase
            .from('audit_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (settingsRes.error) throw settingsRes.error;
    if (categoriesRes.error) throw categoriesRes.error;
    if (productsRes.error) throw productsRes.error;
    if (promotionsRes.error) throw promotionsRes.error;
    if (couponsRes.error) throw couponsRes.error;
    if (ordersRes.error) throw ordersRes.error;
    if (teamRes.error) throw teamRes.error;
    if (invitesRes.error) throw invitesRes.error;
    if (auditRes.error) throw auditRes.error;

    res.status(200).json({
      admin,
      settings: mapStoreSettingsRow((settingsRes.data as Record<string, unknown> | null) ?? null),
      categories: (categoriesRes.data || []).map((r) =>
        mapCategoryRow(r as Record<string, unknown>)
      ),
      products: (productsRes.data || []).map((r) =>
        mapProductRow(r as Record<string, unknown>)
      ),
      promotions: (promotionsRes.data || []).map((r) =>
        mapPromotionRow(r as Record<string, unknown>)
      ),
      coupons: (couponsRes.data || []).map((r) =>
        mapCouponRow(r as Record<string, unknown>)
      ),
      orders: (ordersRes.data || []).map((r) => mapOrderRow(r as Record<string, unknown>)),
      adminUsers: (teamRes.data || []).map((r) =>
        mapAdminUserRow(r as Record<string, unknown>)
      ),
      adminInvitations: (invitesRes.data || []).map((r) =>
        mapAdminInvitationRow(r as Record<string, unknown>)
      ),
      auditLogs: (auditRes.data || []).map((r) =>
        mapAuditLogRow(r as Record<string, unknown>)
      ),
    });
  } catch (err) {
    sendApiError(res, err);
  }
}
