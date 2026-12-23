import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from '../constants/defaults';
import type { Language } from '../i18n/translations';
import type {
  AdminInvitationRecord,
  AdminPermissions,
  AdminRole,
  AdminUserRecord,
  AppliedCouponPreview,
  AuditLogEntry,
  Category,
  CheckoutFormInput,
  Coupon,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  Product,
  Promotion,
  StoreSettings,
  TrackedOrderView,
} from '../types/market';
import { getSupabaseAccessToken, supabase } from './supabaseClient';

export const ADMIN_MUTATED_EVENT = 'alsafa:admin-mutated';
export const STORE_MUTATED_EVENT = 'alsafa:store-mutated';

function notifyLocalListeners(includeStore = true) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(ADMIN_MUTATED_EVENT));
  if (includeStore) {
    window.dispatchEvent(new Event(STORE_MUTATED_EVENT));
  }
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
  } & T;
  if (!res.ok) {
    throw new Error(payload.error || payload.message || `HTTP_${res.status}`);
  }
  return payload;
}

async function adminFetch<T>(
  url: string,
  init: RequestInit = {},
  notifyStoreAfter = false
): Promise<T> {
  const token = await getSupabaseAccessToken();
  if (!token) {
    throw new Error('UNAUTHORIZED');
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const data = await parseApiJson<T>(res);
  if (init.method && init.method !== 'GET') {
    notifyLocalListeners(notifyStoreAfter);
  }
  return data;
}

// ============================================================================
// Public Storefront Reads & Realtime
// ============================================================================

export interface PublicStoreSnapshot {
  configured: boolean;
  demoMode: boolean;
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  promotions: Promotion[];
}

export async function fetchPublicStoreSnapshot(): Promise<PublicStoreSnapshot> {
  try {
    const res = await fetch('/api/store/public', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = (await res.json()) as PublicStoreSnapshot;
    return {
      configured: Boolean(data.configured),
      demoMode: Boolean(data.demoMode),
      settings: data.settings ?? DEFAULT_STORE_SETTINGS,
      categories: Array.isArray(data.categories) ? data.categories : DEMO_CATEGORIES,
      products: Array.isArray(data.products) ? data.products : DEMO_PRODUCTS,
      promotions: Array.isArray(data.promotions) ? data.promotions : DEMO_PROMOTIONS,
    };
  } catch {
    return {
      configured: false,
      demoMode: true,
      settings: DEFAULT_STORE_SETTINGS,
      categories: DEMO_CATEGORIES,
      products: DEMO_PRODUCTS,
      promotions: DEMO_PROMOTIONS,
    };
  }
}

export function subscribePublicStoreRealtime(onChange: () => void): () => void {
  const client = supabase;
  if (!client) return () => {};
  const channel = client
    .channel('public-storefront-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'store_settings' },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'categories' },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'products' },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'promotions' },
      () => onChange()
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export async function validateCouponCodePreview(
  code: string,
  subtotal: number
): Promise<AppliedCouponPreview> {
  const res = await fetch('/api/store/public', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'validate_coupon', code, subtotal }),
  });
  return parseApiJson<AppliedCouponPreview>(res);
}

export async function trackCustomerOrder(
  orderNumber: string,
  customerPhone: string
): Promise<{
  configured: boolean;
  found: boolean;
  order?: TrackedOrderView;
  errorCode?: string;
}> {
  const res = await fetch('/api/orders/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderNumber, customerPhone }),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    configured?: boolean;
    found?: boolean;
    order?: TrackedOrderView;
    error?: string;
  };
  if (!res.ok) {
    return {
      configured: payload.configured !== false,
      found: false,
      errorCode: payload.error || `HTTP_${res.status}`,
    };
  }
  return {
    configured: Boolean(payload.configured),
    found: Boolean(payload.found),
    order: payload.order,
  };
}

// ============================================================================
// Server-Authoritative Order Submission
// ============================================================================

export interface SubmitOrderInputPayload {
  idempotencyKey: string;
  input: CheckoutFormInput;
  normalizedPhone: string;
  items: { productId: string; quantity: number }[];
  couponCode?: string;
  lang: 'ar' | 'en';
}

export interface SubmitOrderOutput {
  orderId: string;
  orderNumber: string;
  originalSubtotal?: number;
  couponCode?: string;
  couponDiscount?: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  items: OrderItemSnapshot[];
}

export async function submitOrderToServer(
  payload: SubmitOrderInputPayload
): Promise<SubmitOrderOutput> {
  if (
    !payload ||
    typeof payload.idempotencyKey !== 'string' ||
    payload.idempotencyKey.trim().length < 8 ||
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.length > 50 ||
    !payload.normalizedPhone ||
    !payload.input?.deliveryArea?.trim() ||
    payload.input.deliveryAddress.trim().length < 5
  ) {
    throw new Error('INCOMPLETE_ORDER_PAYLOAD');
  }

  const res = await fetch('/api/orders/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseApiJson<SubmitOrderOutput>(res);
}

// ============================================================================
// Admin Session & Workspace Hydration
// ============================================================================

export interface AuthenticatedAdminProfile {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermissions;
  isPrimaryOwner: boolean;
}

export interface AdminWorkspaceData {
  admin: AuthenticatedAdminProfile;
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  promotions: Promotion[];
  coupons: Coupon[];
  orders: Order[];
  adminUsers: AdminUserRecord[];
  adminInvitations: AdminInvitationRecord[];
  auditLogs: AuditLogEntry[];
}

export async function fetchAdminWorkspace(): Promise<AdminWorkspaceData> {
  return adminFetch<AdminWorkspaceData>('/api/admin/session?include=data', {
    method: 'GET',
    cache: 'no-store',
  });
}

// ============================================================================
// Store Settings, Categories, Products, Promotions, Demo Seed
// ============================================================================

export async function saveStoreSettings(settings: StoreSettings): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({ resource: 'settings', payload: settings }),
    },
    true
  );
}

export async function createCategory(input: {
  name: string;
  nameAr?: string;
  nameEn?: string;
  imageUrl: string;
  imagePath?: string;
  isActive: boolean;
  sortOrder: number;
}): Promise<string> {
  const res = await adminFetch<{ id: string }>(
    '/api/admin/catalog',
    {
      method: 'POST',
      body: JSON.stringify({ resource: 'categories', payload: input }),
    },
    true
  );
  return res.id;
}

export async function updateCategory(
  id: string,
  input: {
    name: string;
    nameAr?: string;
    nameEn?: string;
    imageUrl: string;
    imagePath?: string;
    isActive: boolean;
    sortOrder: number;
  }
): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({ resource: 'categories', id, payload: input }),
    },
    true
  );
}

export async function deleteCategory(id: string): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'DELETE',
      body: JSON.stringify({ resource: 'categories', id }),
    },
    true
  );
}

export async function createProduct(
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const res = await adminFetch<{ id: string }>(
    '/api/admin/catalog',
    {
      method: 'POST',
      body: JSON.stringify({ resource: 'products', payload: input }),
    },
    true
  );
  return res.id;
}

export async function updateProduct(
  id: string,
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({ resource: 'products', id, payload: input }),
    },
    true
  );
}

export async function updateProductPriceInline(
  id: string,
  rawPrice: number,
  rawSalePrice: number | null
): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({
        resource: 'products',
        action: 'inline_price',
        id,
        payload: { price: rawPrice, salePrice: rawSalePrice },
      }),
    },
    true
  );
}

export async function updateProductFlagsInline(
  id: string,
  patch: Partial<Pick<Product, 'isActive' | 'isAvailable' | 'isFeatured' | 'isPopular' | 'isNew'>>
): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({
        resource: 'products',
        action: 'inline_flags',
        id,
        payload: patch,
      }),
    },
    true
  );
}

export async function bulkUpdateProducts(
  ids: string[],
  action:
    | { type: 'visibility'; isActive: boolean }
    | { type: 'availability'; isAvailable: boolean }
    | { type: 'discount_percent'; percent: number; productsMap?: Map<string, Product> }
): Promise<void> {
  if (ids.length === 0) return;
  const payload =
    action.type === 'visibility'
      ? { type: 'visibility', isActive: action.isActive }
      : action.type === 'availability'
        ? { type: 'availability', isAvailable: action.isAvailable }
        : { type: 'discount_percent', percent: action.percent };

  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({
        resource: 'products',
        action: 'bulk',
        ids,
        payload,
      }),
    },
    true
  );
}

export interface BulkDeleteProductsResult {
  ok: boolean;
  partial?: boolean;
  deletedIds: string[];
  failed: Array<{ id: string; code: string; message: string }>;
}

export async function bulkDeleteProducts(ids: string[]): Promise<BulkDeleteProductsResult> {
  if (ids.length === 0) {
    return { ok: true, deletedIds: [], failed: [] };
  }
  return adminFetch<BulkDeleteProductsResult>(
    '/api/admin/catalog',
    {
      method: 'DELETE',
      body: JSON.stringify({
        resource: 'products',
        action: 'bulk_delete',
        ids,
      }),
    },
    true
  );
}

export async function deleteProduct(id: string): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'DELETE',
      body: JSON.stringify({ resource: 'products', id }),
    },
    true
  );
}

export async function createPromotion(
  input: Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const res = await adminFetch<{ id: string }>(
    '/api/admin/catalog',
    {
      method: 'POST',
      body: JSON.stringify({ resource: 'promotions', payload: input }),
    },
    true
  );
  return res.id;
}

export async function updatePromotion(
  id: string,
  input: Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({ resource: 'promotions', id, payload: input }),
    },
    true
  );
}

export async function deletePromotion(id: string): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'DELETE',
      body: JSON.stringify({ resource: 'promotions', id }),
    },
    true
  );
}

export async function createCoupon(
  input: Omit<Coupon, 'id' | 'usedCount' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const res = await adminFetch<{ id: string }>(
    '/api/admin/catalog',
    {
      method: 'POST',
      body: JSON.stringify({ resource: 'coupons', payload: input }),
    },
    false
  );
  return res.id;
}

export async function updateCoupon(
  id: string,
  input: Omit<Coupon, 'id' | 'usedCount' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'PATCH',
      body: JSON.stringify({ resource: 'coupons', id, payload: input }),
    },
    false
  );
}

export async function deleteCoupon(id: string): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'DELETE',
      body: JSON.stringify({ resource: 'coupons', id }),
    },
    false
  );
}

export async function seedDemoCatalogAndSettings(seedSettingsAlso: boolean): Promise<void> {
  await adminFetch(
    '/api/admin/catalog',
    {
      method: 'POST',
      body: JSON.stringify({ resource: 'demo', seedSettingsAlso }),
    },
    true
  );
}

export async function removeDemoCatalog(): Promise<number> {
  const res = await adminFetch<{ removedCount?: number }>(
    '/api/admin/catalog',
    {
      method: 'DELETE',
      body: JSON.stringify({ resource: 'demo' }),
    },
    true
  );
  return res.removedCount ?? 0;
}

// ============================================================================
// Orders & Team RBAC
// ============================================================================

export async function updateOrderStatus(
  orderId: string,
  nextStatus: OrderStatus,
  _lang: Language = 'ar',
  note?: string
): Promise<void> {
  await adminFetch('/api/admin/orders', {
    method: 'PATCH',
    body: JSON.stringify({ orderId, nextStatus, note }),
  });
}

export async function inviteAdmin(payload: {
  email: string;
  displayName?: string;
  driverPhone?: string;
  driverVehicleInfo?: string;
  role: AdminRole;
  permissions: AdminPermissions;
}): Promise<{ invitationId: string }> {
  return adminFetch<{ invitationId: string }>('/api/admin/team', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminRole(payload: {
  targetUid: string;
  role: AdminRole;
  permissions: AdminPermissions;
  status?: 'active' | 'disabled';
  displayName?: string;
  driverPhone?: string;
  driverVehicleInfo?: string;
}): Promise<void> {
  await adminFetch('/api/admin/team', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function revokeAdminAccess(payload: {
  targetUid?: string;
  invitationId?: string;
}): Promise<void> {
  await adminFetch('/api/admin/team', {
    method: 'DELETE',
    body: JSON.stringify(payload),
  });
}

export async function sendAdminTestEmail(): Promise<{
  sent: boolean;
  configured?: boolean;
  reason?: string;
}> {
  return adminFetch('/api/email/test', {
    method: 'POST',
  });
}
