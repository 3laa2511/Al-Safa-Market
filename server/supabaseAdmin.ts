import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_STORE_SETTINGS } from '../src/constants/defaults';
import type {
  AdminInvitationRecord,
  AdminPermissions,
  AdminRole,
  AdminUserRecord,
  AuditLogEntry,
  Category,
  Coupon,
  Order,
  Product,
  Promotion,
  StoreSettings,
} from '../src/types/market';
import { ApiError } from './httpTypes';
import { isValidAdminRole, sanitizeAdminPermissions } from './rbacLogic';

let cachedAdminClient: SupabaseClient | null = null;
let cachedKeySignature = '';

function readSupabaseServerEnv(): { url: string; serviceRoleKey: string } {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceRoleKey };
}

export function isSupabaseServerConfigured(): boolean {
  const { url, serviceRoleKey } = readSupabaseServerEnv();
  return Boolean(
    url &&
      serviceRoleKey &&
      /^https?:\/\//i.test(url) &&
      !url.includes('YOUR_PROJECT') &&
      !serviceRoleKey.includes('YOUR_')
  );
}

export function getSupabaseAdmin(): SupabaseClient {
  const { url, serviceRoleKey } = readSupabaseServerEnv();
  if (!isSupabaseServerConfigured()) {
    throw new ApiError(
      503,
      'SUPABASE_NOT_CONFIGURED',
      'Supabase server credentials are not configured.'
    );
  }
  const sig = `${url}|${serviceRoleKey.slice(0, 12)}`;
  if (!cachedAdminClient || cachedKeySignature !== sig) {
    cachedAdminClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    cachedKeySignature = sig;
  }
  return cachedAdminClient;
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function mapStoreSettingsRow(row: Record<string, unknown> | null | undefined): StoreSettings {
  if (!row) return { ...DEFAULT_STORE_SETTINGS };
  const banners = Array.isArray(row.banners) && row.banners.length > 0
    ? (row.banners as StoreSettings['banners'])
    : DEFAULT_STORE_SETTINGS.banners;
  const homepageSections =
    Array.isArray(row.homepage_sections) && row.homepage_sections.length > 0
      ? (row.homepage_sections as StoreSettings['homepageSections'])
      : DEFAULT_STORE_SETTINGS.homepageSections;
  const deliveryAreas =
    Array.isArray(row.delivery_areas) && row.delivery_areas.length > 0
      ? (row.delivery_areas as string[])
      : DEFAULT_STORE_SETTINGS.deliveryAreas;

  return {
    storeNameAr: String(row.store_name_ar || DEFAULT_STORE_SETTINGS.storeNameAr),
    storeNameEn: String(row.store_name_en || DEFAULT_STORE_SETTINGS.storeNameEn),
    storeSubtitleAr: String(row.store_subtitle_ar ?? DEFAULT_STORE_SETTINGS.storeSubtitleAr ?? ''),
    storeSubtitleEn: String(row.store_subtitle_en ?? DEFAULT_STORE_SETTINGS.storeSubtitleEn ?? ''),
    logoUrl: String(row.logo_url ?? ''),
    logoPath: String(row.logo_path ?? ''),
    whatsappNumber: String(row.whatsapp_number || DEFAULT_STORE_SETTINGS.whatsappNumber),
    phoneNumber: String(row.phone_number || DEFAULT_STORE_SETTINGS.phoneNumber),
    contactEmail: String(row.contact_email ?? ''),
    address: String(row.address ?? DEFAULT_STORE_SETTINGS.address),
    addressEn: String(row.address_en ?? DEFAULT_STORE_SETTINGS.addressEn ?? ''),
    openingHours: String(row.opening_hours ?? DEFAULT_STORE_SETTINGS.openingHours),
    openingHoursEn: String(row.opening_hours_en ?? DEFAULT_STORE_SETTINGS.openingHoursEn ?? ''),
    deliveryInfo: String(row.delivery_info ?? DEFAULT_STORE_SETTINGS.deliveryInfo),
    deliveryInfoEn: String(row.delivery_info_en ?? DEFAULT_STORE_SETTINGS.deliveryInfoEn ?? ''),
    estimatedDeliveryTimeAr: String(
      row.estimated_delivery_time_ar ?? DEFAULT_STORE_SETTINGS.estimatedDeliveryTimeAr ?? ''
    ),
    estimatedDeliveryTimeEn: String(
      row.estimated_delivery_time_en ?? DEFAULT_STORE_SETTINGS.estimatedDeliveryTimeEn ?? ''
    ),
    isOpen: row.is_open !== false,
    onlineOrderingEnabled: row.online_ordering_enabled !== false,
    deliveryFee: Number(row.delivery_fee ?? DEFAULT_STORE_SETTINGS.deliveryFee),
    freeDeliveryThreshold: Number(
      row.free_delivery_threshold ?? DEFAULT_STORE_SETTINGS.freeDeliveryThreshold ?? 0
    ),
    minimumOrder: Number(row.minimum_order ?? DEFAULT_STORE_SETTINGS.minimumOrder),
    deliveryAreas,
    primaryColor: String(row.primary_color || DEFAULT_STORE_SETTINGS.primaryColor),
    secondaryColor: String(row.secondary_color || DEFAULT_STORE_SETTINGS.secondaryColor),
    accentColor: String(row.accent_color || DEFAULT_STORE_SETTINGS.accentColor),
    backgroundColor: String(row.background_color || DEFAULT_STORE_SETTINGS.backgroundColor),
    surfaceColor: String(row.surface_color || DEFAULT_STORE_SETTINGS.surfaceColor),
    textColor: String(row.text_color || DEFAULT_STORE_SETTINGS.textColor),
    heroTitle: String(row.hero_title || DEFAULT_STORE_SETTINGS.heroTitle),
    heroTitleEn: String(row.hero_title_en ?? DEFAULT_STORE_SETTINGS.heroTitleEn ?? ''),
    heroSubtitle: String(row.hero_subtitle ?? DEFAULT_STORE_SETTINGS.heroSubtitle),
    heroSubtitleEn: String(row.hero_subtitle_en ?? DEFAULT_STORE_SETTINGS.heroSubtitleEn ?? ''),
    heroImageUrl: String(row.hero_image_url || DEFAULT_STORE_SETTINGS.heroImageUrl),
    heroImagePath: String(row.hero_image_path ?? ''),
    promoBannerText: String(row.promo_banner_text ?? DEFAULT_STORE_SETTINGS.promoBannerText),
    promoBannerTextEn: String(
      row.promo_banner_text_en ?? DEFAULT_STORE_SETTINGS.promoBannerTextEn ?? ''
    ),
    showPromoBanner: row.show_promo_banner !== false,
    announcementAr: String(row.announcement_ar ?? DEFAULT_STORE_SETTINGS.announcementAr ?? ''),
    announcementEn: String(row.announcement_en ?? DEFAULT_STORE_SETTINGS.announcementEn ?? ''),
    showAnnouncementBar: Boolean(row.show_announcement_bar),
    showCategoriesSection: row.show_categories_section !== false,
    showFeaturedSection: row.show_featured_section !== false,
    showOffersSection: row.show_offers_section !== false,
    showPopularSection: row.show_popular_section !== false,
    showNewSection: row.show_new_section !== false,
    banners,
    homepageSections,
    productsPerRow: (row.products_per_row === 2 || row.products_per_row === 3 ? row.products_per_row : 4) as 2 | 3 | 4,
    defaultSort: (typeof row.default_sort === 'string'
      ? row.default_sort
      : 'default') as StoreSettings['defaultSort'],
    showUnavailableProducts: Boolean(row.show_unavailable_products),
    updatedAt: row.updated_at,
  };
}

export function toStoreSettingsDbRow(settings: StoreSettings): Record<string, unknown> {
  const cleanAreas = (Array.isArray(settings.deliveryAreas) ? settings.deliveryAreas : [])
    .map((a) => String(a).trim())
    .filter(Boolean)
    .slice(0, 50);

  return {
    id: 'main',
    store_name_ar:
      String(settings.storeNameAr || '').trim().slice(0, 100) || DEFAULT_STORE_SETTINGS.storeNameAr,
    store_name_en:
      String(settings.storeNameEn || '').trim().slice(0, 100) || DEFAULT_STORE_SETTINGS.storeNameEn,
    store_subtitle_ar: String(settings.storeSubtitleAr ?? '').trim().slice(0, 160),
    store_subtitle_en: String(settings.storeSubtitleEn ?? '').trim().slice(0, 160),
    logo_url: String(settings.logoUrl ?? '').trim().slice(0, 1000),
    logo_path: String(settings.logoPath ?? '').trim().slice(0, 500),
    whatsapp_number: String(settings.whatsappNumber ?? '').trim().slice(0, 30) || '20XXXXXXXXXX',
    phone_number: String(settings.phoneNumber ?? '').trim().slice(0, 30),
    contact_email: String(settings.contactEmail ?? '').trim().slice(0, 160),
    address: String(settings.address ?? '').trim().slice(0, 300),
    address_en: String(settings.addressEn ?? '').trim().slice(0, 300),
    opening_hours: String(settings.openingHours ?? '').trim().slice(0, 200),
    opening_hours_en: String(settings.openingHoursEn ?? '').trim().slice(0, 200),
    delivery_info: String(settings.deliveryInfo ?? '').trim().slice(0, 400),
    delivery_info_en: String(settings.deliveryInfoEn ?? '').trim().slice(0, 400),
    estimated_delivery_time_ar: String(settings.estimatedDeliveryTimeAr ?? '').trim().slice(0, 80),
    estimated_delivery_time_en: String(settings.estimatedDeliveryTimeEn ?? '').trim().slice(0, 80),
    is_open: Boolean(settings.isOpen),
    online_ordering_enabled: settings.onlineOrderingEnabled !== false,
    delivery_fee: Math.max(0, Math.min(10000, Number(settings.deliveryFee) || 0)),
    free_delivery_threshold: Math.max(
      0,
      Math.min(100000, Number(settings.freeDeliveryThreshold) || 0)
    ),
    minimum_order: Math.max(0, Math.min(100000, Number(settings.minimumOrder) || 0)),
    delivery_areas: cleanAreas.length > 0 ? cleanAreas : DEFAULT_STORE_SETTINGS.deliveryAreas,
    primary_color: /^#[0-9a-fA-F]{6}$/.test(String(settings.primaryColor || ''))
      ? settings.primaryColor
      : DEFAULT_STORE_SETTINGS.primaryColor,
    secondary_color: /^#[0-9a-fA-F]{6}$/.test(String(settings.secondaryColor || ''))
      ? settings.secondaryColor
      : DEFAULT_STORE_SETTINGS.secondaryColor,
    accent_color: /^#[0-9a-fA-F]{6}$/.test(String(settings.accentColor || ''))
      ? settings.accentColor
      : DEFAULT_STORE_SETTINGS.accentColor,
    background_color: settings.backgroundColor || DEFAULT_STORE_SETTINGS.backgroundColor,
    surface_color: settings.surfaceColor || DEFAULT_STORE_SETTINGS.surfaceColor,
    text_color: settings.textColor || DEFAULT_STORE_SETTINGS.textColor,
    hero_title:
      String(settings.heroTitle || '').trim().slice(0, 160) || DEFAULT_STORE_SETTINGS.heroTitle,
    hero_title_en: String(settings.heroTitleEn ?? '').trim().slice(0, 160),
    hero_subtitle: String(settings.heroSubtitle ?? '').trim().slice(0, 400),
    hero_subtitle_en: String(settings.heroSubtitleEn ?? '').trim().slice(0, 400),
    hero_image_url: String(settings.heroImageUrl ?? '').trim().slice(0, 1000),
    hero_image_path: String(settings.heroImagePath ?? '').trim().slice(0, 500),
    promo_banner_text: String(settings.promoBannerText ?? '').trim().slice(0, 240),
    promo_banner_text_en: String(settings.promoBannerTextEn ?? '').trim().slice(0, 240),
    show_promo_banner: Boolean(settings.showPromoBanner),
    announcement_ar: String(settings.announcementAr ?? '').trim().slice(0, 240),
    announcement_en: String(settings.announcementEn ?? '').trim().slice(0, 240),
    show_announcement_bar: Boolean(settings.showAnnouncementBar),
    show_categories_section: Boolean(settings.showCategoriesSection),
    show_featured_section: Boolean(settings.showFeaturedSection),
    show_offers_section: Boolean(settings.showOffersSection),
    show_popular_section: Boolean(settings.showPopularSection),
    show_new_section: Boolean(settings.showNewSection),
    banners: Array.isArray(settings.banners) ? settings.banners : DEFAULT_STORE_SETTINGS.banners,
    homepage_sections: Array.isArray(settings.homepageSections)
      ? settings.homepageSections
      : DEFAULT_STORE_SETTINGS.homepageSections,
    products_per_row: settings.productsPerRow === 2 || settings.productsPerRow === 3 ? settings.productsPerRow : 4,
    default_sort: settings.defaultSort ?? 'default',
    show_unavailable_products: Boolean(settings.showUnavailableProducts),
    updated_at: new Date().toISOString(),
  };
}

export function mapCategoryRow(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    name: String(row.name || row.name_ar || ''),
    nameAr: String(row.name_ar ?? row.name ?? ''),
    nameEn: String(row.name_en ?? ''),
    imageUrl: String(row.image_url ?? ''),
    imagePath: String(row.image_path ?? ''),
    isActive: row.is_active !== false,
    sortOrder: Number(row.sort_order ?? 0),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapProductRow(row: Record<string, unknown>): Product {
  return {
    id: String(row.id),
    name: String(row.name || row.name_ar || ''),
    nameAr: String(row.name_ar ?? row.name ?? ''),
    nameEn: String(row.name_en ?? ''),
    description: String(row.description ?? row.description_ar ?? ''),
    descriptionAr: String(row.description_ar ?? row.description ?? ''),
    descriptionEn: String(row.description_en ?? ''),
    sku: String(row.sku ?? ''),
    packageSize: String(row.package_size ?? ''),
    imageUrl: String(row.image_url ?? ''),
    imagePath: String(row.image_path ?? ''),
    galleryImages: Array.isArray(row.gallery_images)
      ? (row.gallery_images as Product['galleryImages'])
      : [],
    categoryId: String(row.category_id ?? ''),
    price: Number(row.price ?? 0),
    salePrice: row.sale_price !== null && row.sale_price !== undefined ? Number(row.sale_price) : null,
    discountType: (row.discount_type as Product['discountType']) || 'none',
    discountValue:
      row.discount_value !== null && row.discount_value !== undefined
        ? Number(row.discount_value)
        : null,
    discountStartAt: row.discount_start_at ? String(row.discount_start_at) : null,
    discountEndAt: row.discount_end_at ? String(row.discount_end_at) : null,
    unit: String(row.unit ?? 'قطعة'),
    stockQuantity:
      row.stock_quantity !== null && row.stock_quantity !== undefined
        ? Number(row.stock_quantity)
        : null,
    trackStock: Boolean(row.track_stock),
    isActive: row.is_active !== false,
    isAvailable: row.is_available !== false,
    isFeatured: Boolean(row.is_featured),
    isPopular: Boolean(row.is_popular),
    isNew: Boolean(row.is_new),
    badges: Array.isArray(row.badges) ? (row.badges as string[]) : [],
    sortOrder: Number(row.sort_order ?? 0),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPromotionRow(row: Record<string, unknown>): Promotion {
  return {
    id: String(row.id),
    titleAr: String(row.title_ar ?? ''),
    titleEn: String(row.title_en ?? ''),
    descriptionAr: String(row.description_ar ?? ''),
    descriptionEn: String(row.description_en ?? ''),
    badgeAr: String(row.badge_ar ?? ''),
    badgeEn: String(row.badge_en ?? ''),
    imageUrl: String(row.image_url ?? ''),
    imagePath: String(row.image_path ?? ''),
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percentage',
    discountValue: Number(row.discount_value ?? 0),
    productIds: Array.isArray(row.product_ids) ? (row.product_ids as string[]) : [],
    categoryId: row.category_id ? String(row.category_id) : '',
    startAt: String(row.start_at ?? ''),
    endAt: String(row.end_at ?? ''),
    isActive: row.is_active !== false,
    sortOrder: Number(row.sort_order ?? 0),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCouponRow(row: Record<string, unknown>): Coupon {
  return {
    id: String(row.id),
    code: String(row.code ?? '').trim().toUpperCase(),
    descriptionAr: String(row.description_ar ?? ''),
    descriptionEn: String(row.description_en ?? ''),
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percentage',
    discountValue: Number(row.discount_value ?? 0),
    minOrderAmount: Number(row.min_order_amount ?? 0),
    maxDiscountAmount:
      row.max_discount_amount !== null && row.max_discount_amount !== undefined
        ? Number(row.max_discount_amount)
        : null,
    maxUses:
      row.max_uses !== null && row.max_uses !== undefined ? Number(row.max_uses) : null,
    usedCount: Number(row.used_count ?? 0),
    startAt: String(row.start_at ?? ''),
    endAt: String(row.end_at ?? ''),
    isActive: row.is_active !== false,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapOrderRow(row: Record<string, unknown>): Order {
  return {
    id: String(row.id),
    orderNumber: String(row.order_number ?? ''),
    customerName: String(row.customer_name ?? ''),
    customerPhone: String(row.customer_phone ?? ''),
    deliveryArea: String(row.delivery_area ?? ''),
    deliveryAddress: String(row.delivery_address ?? ''),
    landmark: String(row.landmark ?? ''),
    preferredDeliveryTime: String(row.preferred_delivery_time ?? ''),
    notes: String(row.notes ?? ''),
    items: Array.isArray(row.items) ? (row.items as Order['items']) : [],
    subtotal: Number(row.subtotal ?? 0),
    originalSubtotal:
      row.original_subtotal !== null && row.original_subtotal !== undefined
        ? Number(row.original_subtotal)
        : Number(row.subtotal ?? 0),
    couponCode: row.coupon_code ? String(row.coupon_code) : undefined,
    couponDiscount:
      row.coupon_discount !== null && row.coupon_discount !== undefined
        ? Number(row.coupon_discount)
        : 0,
    deliveryFee: Number(row.delivery_fee ?? 0),
    total: Number(row.total ?? 0),
    pricingSource: row.pricing_source === 'client' ? 'client' : 'server',
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : undefined,
    paymentMethod: 'cash_on_delivery',
    status: (row.status as Order['status']) || 'new',
    statusHistory: Array.isArray(row.status_history)
      ? (row.status_history as Order['statusHistory'])
      : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapAdminUserRow(row: Record<string, unknown>): AdminUserRecord {
  const rawRole = String(row.role || '');
  const role: AdminRole = isValidAdminRole(rawRole) ? rawRole : 'SUPPORT_VIEWER';
  return {
    uid: String(row.uid),
    email: String(row.email || ''),
    displayName: String(row.display_name ?? ''),
    phone: row.phone ? String(row.phone) : '',
    role,
    status: (row.status as AdminUserRecord['status']) || 'active',
    permissions: sanitizeAdminPermissions(row.permissions as AdminPermissions, role),
    invitedBy: row.invited_by ? String(row.invited_by) : '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

export function mapAdminInvitationRow(row: Record<string, unknown>): AdminInvitationRecord {
  const rawRole = String(row.role || '');
  const role: AdminRole = isValidAdminRole(rawRole) ? rawRole : 'SUPPORT_VIEWER';
  const rawStatus = String(row.status || 'pending');
  const status: AdminInvitationRecord['status'] =
    rawStatus === 'accepted' || rawStatus === 'revoked' || rawStatus === 'expired'
      ? rawStatus
      : 'pending';
  return {
    id: String(row.id),
    email: String(row.email || ''),
    displayName: String(row.display_name ?? ''),
    driverPhone: row.driver_phone ? String(row.driver_phone) : '',
    driverVehicleInfo: row.driver_vehicle_info ? String(row.driver_vehicle_info) : '',
    role,
    permissions: sanitizeAdminPermissions(row.permissions, role),
    status,
    invitedByEmail: String(row.invited_by_email ?? ''),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export function mapAuditLogRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    actorUid: String(row.actor_uid ?? ''),
    actorEmail: String(row.actor_email ?? ''),
    actorRole: (row.actor_role as AdminRole) || 'OWNER',
    action: String(row.action ?? ''),
    targetType: String(row.target_type ?? ''),
    targetId: String(row.target_id ?? ''),
    summary: String(row.summary ?? ''),
    metadata:
      row.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  };
}

export interface WriteAuditLogInput {
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface WriteAuditLogOptions {
  critical?: boolean;
  allowLegacyPre005Fallback?: boolean;
}

export async function writeAuditLog(
  supabase: Pick<SupabaseClient, 'rpc' | 'from'>,
  input: WriteAuditLogInput,
  options?: WriteAuditLogOptions
): Promise<void> {
  const critical = options?.critical ?? true;
  const allowLegacyPre005Fallback =
    options?.allowLegacyPre005Fallback ?? process.env.ALLOW_LEGACY_PRE_005_AUDIT_FALLBACK === 'true';
  const summary = input.summary.slice(0, 300);
  const metadata = input.metadata ?? {};

  const { error } = await supabase.rpc('write_audit_log_atomic', {
    p_actor_uid: input.actorUid,
    p_actor_email: input.actorEmail,
    p_actor_role: input.actorRole,
    p_action: input.action,
    p_target_type: input.targetType,
    p_target_id: input.targetId,
    p_summary: summary,
    p_metadata: metadata,
  });

  if (!error) {
    return;
  }

  const errCode = String((error as { code?: string }).code || '');
  const errMsg = String((error as { message?: string }).message || 'Unknown audit log error');
  const isMissingRpcOrStaleCache = errCode === 'PGRST202' || errCode === '42883';

  if (allowLegacyPre005Fallback && isMissingRpcOrStaleCache) {
    const { error: fallbackError } = await supabase.from('audit_logs').insert({
      id: makeSafeId('audit'),
      actor_uid: input.actorUid,
      actor_email: input.actorEmail,
      actor_role: input.actorRole,
      action: input.action,
      target_type: input.targetType,
      target_id: input.targetId,
      summary,
      metadata,
    });
    if (!fallbackError) {
      return;
    }
    const fbCode = String((fallbackError as { code?: string }).code || '');
    const fbMsg = String((fallbackError as { message?: string }).message || 'Fallback insert failed');
    console.error('[writeAuditLog] Legacy audit_logs fallback failed:', {
      code: fbCode,
      message: fbMsg,
      action: input.action,
    });
    if (critical) {
      throw new ApiError(500, 'AUDIT_LOG_FAILED', `Audit log write failed: ${fbMsg}`);
    }
    return;
  }

  if (errCode === 'PGRST202') {
    console.error('[writeAuditLog] PostgREST schema cache stale for write_audit_log_atomic:', {
      code: errCode,
      message: errMsg,
      action: input.action,
    });
    if (critical) {
      throw new ApiError(
        503,
        'AUDIT_SCHEMA_CACHE_STALE',
        "Audit RPC is missing from schema cache (PGRST202). Run NOTIFY pgrst, 'reload schema'; after applying migrations."
      );
    }
    return;
  }

  console.error('[writeAuditLog] write_audit_log_atomic failed:', {
    code: errCode,
    message: errMsg,
    action: input.action,
  });
  if (critical) {
    throw new ApiError(500, 'AUDIT_LOG_FAILED', `Audit log write failed: ${errMsg}`);
  }
}
