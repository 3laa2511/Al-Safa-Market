import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_COUPONS,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from '../../src/constants/defaults';
import type { Category, Coupon, Product, Promotion, StoreSettings } from '../../src/types/market';
import { verifyAdminRequest, type AuthenticatedAdmin } from '../authMiddleware';
import { assertNoForgedIdentityInputs } from '../erpTrustedActor';
import { ApiError, getHeader, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import { normalizeCouponCode } from '../pricing';
import { isValidDocId } from '../rbacLogic';
import {
  getSupabaseAdmin,
  makeSafeId,
  mapStoreSettingsRow,
  toStoreSettingsDbRow,
  writeAuditLog,
} from '../supabaseAdmin';

export interface AdminCatalogHandlerDeps {
  verifyAdmin: (req: ApiRequest) => Promise<AuthenticatedAdmin>;
  getSupabase: () => ReturnType<typeof getSupabaseAdmin>;
}

const APPEARANCE_KEYS = [
  'primary_color',
  'secondary_color',
  'accent_color',
  'background_color',
  'surface_color',
  'text_color',
  'logo_url',
  'logo_path',
  'hero_image_url',
  'hero_image_path',
] as const;

const HOMEPAGE_KEYS = [
  'hero_title',
  'hero_title_en',
  'hero_subtitle',
  'hero_subtitle_en',
  'promo_banner_text',
  'promo_banner_text_en',
  'show_promo_banner',
  'announcement_ar',
  'announcement_en',
  'show_announcement_bar',
  'show_categories_section',
  'show_featured_section',
  'show_offers_section',
  'show_popular_section',
  'show_new_section',
  'banners',
  'homepage_sections',
  'products_per_row',
  'default_sort',
  'show_unavailable_products',
] as const;

const STORE_SETTINGS_KEYS = [
  'store_name_ar',
  'store_name_en',
  'store_subtitle_ar',
  'store_subtitle_en',
  'whatsapp_number',
  'phone_number',
  'contact_email',
  'address',
  'address_en',
  'opening_hours',
  'opening_hours_en',
  'delivery_info',
  'delivery_info_en',
  'estimated_delivery_time_ar',
  'estimated_delivery_time_en',
  'is_open',
  'online_ordering_enabled',
  'delivery_fee',
  'free_delivery_threshold',
  'minimum_order',
  'delivery_areas',
] as const;

function requireAnyPermission(admin: AuthenticatedAdmin, keys: Array<keyof AuthenticatedAdmin['permissions']>) {
  if (admin.role === 'OWNER') return;
  if (keys.some((k) => admin.permissions[k])) return;
  throw new ApiError(403, 'PERMISSION_DENIED', `Requires one of: ${keys.join(', ')}`);
}

function roundCurrency2(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function buildProductDbRow(
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
  id: string,
  isCreate: boolean,
  canEditPrices: boolean,
  existingProduct?: Record<string, unknown> | null
) {
  const numericPrice =
    canEditPrices || isCreate
      ? Number(input.price)
      : Number(existingProduct?.price ?? input.price);
  const rawPrice = Math.max(0.01, Math.min(1000000, roundCurrency2(Number.isFinite(numericPrice) ? numericPrice : 0.01)));

  let candidateSalePrice: number | null = null;
  if (
    input.discountType === 'percentage' &&
    input.discountValue &&
    Number(input.discountValue) > 0 &&
    Number(input.discountValue) <= 95
  ) {
    candidateSalePrice = roundCurrency2(rawPrice * (1 - Number(input.discountValue) / 100));
  } else if (
    input.discountType === 'fixed' &&
    input.discountValue &&
    Number(input.discountValue) > 0 &&
    Number(input.discountValue) < rawPrice
  ) {
    candidateSalePrice = roundCurrency2(rawPrice - Number(input.discountValue));
  } else if (input.salePrice && Number.isFinite(Number(input.salePrice))) {
    candidateSalePrice = roundCurrency2(Number(input.salePrice));
  }

  const computedSalePrice =
    candidateSalePrice !== null && candidateSalePrice > 0 && candidateSalePrice < rawPrice
      ? candidateSalePrice
      : null;

  const nameAr = String(input.nameAr ?? input.name ?? '').trim().slice(0, 160);
  const nameEn = String(input.nameEn ?? '').trim().slice(0, 160);
  const descriptionAr = String(input.descriptionAr ?? input.description ?? '').trim().slice(0, 1000);
  const descriptionEn = String(input.descriptionEn ?? '').trim().slice(0, 1000);

  const row: Record<string, unknown> = {
    name: nameAr || nameEn || 'منتج',
    name_ar: nameAr,
    name_en: nameEn,
    description: descriptionAr,
    description_ar: descriptionAr,
    description_en: descriptionEn,
    sku: String(input.sku ?? '').trim().slice(0, 64),
    package_size: String(input.packageSize ?? '').trim().slice(0, 64),
    image_url: String(input.imageUrl ?? '').trim().slice(0, 1000),
    image_path: String(input.imagePath ?? '').trim().slice(0, 500),
    gallery_images: Array.isArray(input.galleryImages) ? input.galleryImages.slice(0, 8) : [],
    category_id: String(input.categoryId || ''),
    price: rawPrice,
    sale_price:
      canEditPrices || isCreate
        ? computedSalePrice
        : existingProduct?.sale_price ?? null,
    discount_type:
      canEditPrices || isCreate
        ? input.discountType ?? 'none'
        : existingProduct?.discount_type ?? 'none',
    discount_value:
      canEditPrices || isCreate
        ? typeof input.discountValue === 'number' && Number.isFinite(input.discountValue)
          ? Math.max(0, input.discountValue)
          : null
        : existingProduct?.discount_value ?? null,
    discount_start_at:
      canEditPrices || isCreate
        ? input.discountStartAt ?? null
        : existingProduct?.discount_start_at ?? null,
    discount_end_at:
      canEditPrices || isCreate
        ? input.discountEndAt ?? null
        : existingProduct?.discount_end_at ?? null,
    unit: String(input.unit || 'قطعة').trim().slice(0, 40),
    track_stock: Boolean(input.trackStock),
    stock_quantity:
      typeof input.stockQuantity === 'number' && Number.isFinite(input.stockQuantity)
        ? Math.max(0, Math.floor(input.stockQuantity))
        : null,
    is_active: Boolean(input.isActive),
    is_available: Boolean(input.isAvailable),
    is_featured: Boolean(input.isFeatured),
    is_popular: Boolean(input.isPopular),
    is_new: Boolean(input.isNew),
    badges: Array.isArray(input.badges) ? input.badges.slice(0, 10) : [],
    sort_order: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))),
    updated_at: new Date().toISOString(),
  };

  if (isCreate) {
    row.id = id;
    row.is_demo = Boolean(input.isDemo);
  }
  return row;
}

export type InventoryWriteOwner = 'legacy_storefront' | 'cutover_frozen' | 'wholesale_erp';

export function resolveInventoryWriteOwner(settingsRow?: Record<string, unknown> | null): InventoryWriteOwner {
  const raw = settingsRow?.inventory_write_owner;
  if (raw === 'cutover_frozen' || raw === 'wholesale_erp') {
    return raw;
  }
  return 'legacy_storefront';
}

export function assertLegacyProductCreateAllowed(
  row: Record<string, unknown>,
  inventoryWriteOwner: InventoryWriteOwner
): void {
  if (inventoryWriteOwner === 'legacy_storefront') return;
  const trackStock = Boolean(row.track_stock);
  const stockQty = row.stock_quantity === null || row.stock_quantity === undefined ? 0 : Number(row.stock_quantity);
  if (trackStock && stockQty !== 0) {
    throw new ApiError(
      409,
      'LEGACY_STOCK_WRITE_RETIRED',
      'Direct legacy stock initialization is retired after wholesale cutover; create with 0 stock and receive inventory via wholesale ERP.'
    );
  }
}

export function prepareLegacyProductUpdatePayload(
  row: Record<string, unknown>,
  existingProduct: Record<string, unknown> | null | undefined,
  inventoryWriteOwner: InventoryWriteOwner
): Record<string, unknown> {
  if (inventoryWriteOwner === 'legacy_storefront') {
    return row;
  }

  const prevTrack = Boolean(existingProduct?.track_stock);
  const nextTrack = Boolean(row.track_stock);
  const prevQty =
    existingProduct?.stock_quantity === null || existingProduct?.stock_quantity === undefined
      ? null
      : Number(existingProduct.stock_quantity);
  const nextQty =
    row.stock_quantity === null || row.stock_quantity === undefined
      ? null
      : Number(row.stock_quantity);

  if (prevTrack !== nextTrack || prevQty !== nextQty) {
    throw new ApiError(
      409,
      'LEGACY_STOCK_WRITE_RETIRED',
      'Direct legacy stock edits are retired after wholesale cutover; use wholesale stock adjustment or purchase receiving.'
    );
  }

  const sanitized = { ...row };
  delete sanitized.stock_quantity;
  delete sanitized.track_stock;
  if (prevTrack) {
    delete sanitized.is_available;
  }
  return sanitized;
}

async function fetchCurrentInventoryWriteOwner(
  supabase: ReturnType<typeof getSupabaseAdmin>
): Promise<InventoryWriteOwner> {
  const { data } = await supabase
    .from('store_settings')
    .select('*')
    .eq('id', 'main')
    .maybeSingle();
  return resolveInventoryWriteOwner(data as Record<string, unknown> | null);
}

function isForeignKeyConflictError(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === '23503' || error?.code === '23001';
}

function mapCatalogStockDbError(error: { code?: string; message?: string }, fallbackCode: string): never {
  const msg = error.message || '';
  if (msg.includes('LEGACY_INVENTORY_WRITE_BLOCKED') || msg.includes('DIRECT_BASE_STOCK_MUTATION_FORBIDDEN')) {
    throw new ApiError(
      409,
      'LEGACY_STOCK_WRITE_RETIRED',
      'Direct legacy stock writes are blocked after wholesale inventory cutover.'
    );
  }
  if (error.code === '23503') {
    throw new ApiError(400, 'INVALID_CATEGORY_ID', 'Selected category does not exist.');
  }
  throw new ApiError(500, fallbackCode, msg);
}

function mapFlagsRpcError(error: { code?: string; message?: string }): never {
  const msg = String(error?.message || 'Product flags update failed.');
  if (msg.includes('PRODUCT_NOT_FOUND')) {
    throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found.');
  }
  if (msg.includes('LEGACY_STOCK_WRITE_RETIRED')) {
    throw new ApiError(
      409,
      'LEGACY_STOCK_WRITE_RETIRED',
      'Availability of stock-tracked products is managed by wholesale ERP inventory after cutover.'
    );
  }
  if (msg.includes('INVALID_FLAGS_PATCH')) {
    throw new ApiError(400, 'INVALID_FLAGS_PATCH', 'At least one boolean flag is required.');
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('FORBIDDEN_ROLE') || msg.includes('UNAUTHORIZED_ACTOR')) {
    throw new ApiError(403, 'PERMISSION_DENIED', 'Permission manageProducts required.');
  }
  mapCatalogStockDbError(error, 'PRODUCT_FLAGS_UPDATE_FAILED');
}

export function createAdminCatalogHandler(deps: AdminCatalogHandlerDeps) {
  return async function handleAdminCatalogRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
    if (!['POST', 'PATCH', 'DELETE'].includes(req.method || '')) {
      res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
      return;
    }

    try {
      assertNoForgedIdentityInputs(req, { allowTargetRoleField: false });
      const admin = await deps.verifyAdmin(req);
      const supabase = deps.getSupabase();
      const body = (req.body || {}) as Record<string, unknown>;
      const resource = String(body.resource || '');

    // ------------------------------------------------------------------------
    // 1. Store Settings / Appearance / Homepage Layout
    // ------------------------------------------------------------------------
    if (resource === 'settings') {
      requireAnyPermission(admin, ['manageStoreSettings', 'manageAppearance', 'manageHomepage']);
      const incoming = body.payload as StoreSettings;
      if (!incoming || typeof incoming !== 'object') {
        throw new ApiError(400, 'INVALID_PAYLOAD', 'Settings payload is required.');
      }

      const { data: existingRow } = await supabase
        .from('store_settings')
        .select('*')
        .eq('id', 'main')
        .maybeSingle();

      const currentRow = existingRow
        ? toStoreSettingsDbRow(mapStoreSettingsRow(existingRow as Record<string, unknown>))
        : toStoreSettingsDbRow(DEFAULT_STORE_SETTINGS);
      const nextCandidate = toStoreSettingsDbRow(incoming);
      const merged: Record<string, unknown> = { ...currentRow, updated_at: new Date().toISOString() };

      const isOwner = admin.role === 'OWNER';
      if (isOwner || admin.permissions.manageStoreSettings) {
        for (const k of STORE_SETTINGS_KEYS) merged[k] = nextCandidate[k];
      }
      if (isOwner || admin.permissions.manageAppearance) {
        for (const k of APPEARANCE_KEYS) merged[k] = nextCandidate[k];
      }
      if (isOwner || admin.permissions.manageHomepage) {
        for (const k of HOMEPAGE_KEYS) merged[k] = nextCandidate[k];
      }

      const { error } = await supabase.from('store_settings').upsert(merged, { onConflict: 'id' });
      if (error) throw new ApiError(500, 'SETTINGS_SAVE_FAILED', error.message);

      await writeAuditLog(supabase, {
        actorUid: admin.uid,
        actorEmail: admin.email,
        actorRole: admin.role,
        action: 'STORE_SETTINGS_UPDATED',
        targetType: 'store_settings',
        targetId: 'main',
        summary: `Updated store settings`,
      });

      res.status(200).json({ ok: true });
      return;
    }

    // ------------------------------------------------------------------------
    // 2. Categories
    // ------------------------------------------------------------------------
    if (resource === 'categories') {
      requireAnyPermission(admin, ['manageCategories']);

      if (req.method === 'POST') {
        const input = (body.payload || {}) as Partial<Category>;
        const id = makeSafeId('cat');
        const nameAr = String(input.nameAr ?? input.name ?? '').trim().slice(0, 120);
        const nameEn = String(input.nameEn ?? '').trim().slice(0, 120);
        const canonicalName = nameAr || nameEn;
        if (!canonicalName) {
          throw new ApiError(400, 'CATEGORY_NAME_REQUIRED', 'Category name required.');
        }

        const { error } = await supabase.from('categories').insert({
          id,
          name: canonicalName,
          name_ar: nameAr,
          name_en: nameEn,
          image_url: String(input.imageUrl ?? '').trim().slice(0, 1000),
          image_path: String(input.imagePath ?? '').trim().slice(0, 500),
          is_active: input.isActive !== false,
          sort_order: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))),
          is_demo: Boolean(input.isDemo),
        });
        if (error) throw new ApiError(500, 'CATEGORY_CREATE_FAILED', error.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'CATEGORY_CREATED',
          targetType: 'categories',
          targetId: id,
          summary: `Created category ${canonicalName}`,
        });

        res.status(200).json({ ok: true, id });
        return;
      }

      if (req.method === 'PATCH') {
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid category id required.');
        const input = (body.payload || {}) as Partial<Category>;
        const nameAr = String(input.nameAr ?? input.name ?? '').trim().slice(0, 120);
        const nameEn = String(input.nameEn ?? '').trim().slice(0, 120);
        const canonicalName = nameAr || nameEn;

        const { error } = await supabase
          .from('categories')
          .update({
            name: canonicalName,
            name_ar: nameAr,
            name_en: nameEn,
            image_url: String(input.imageUrl ?? '').trim().slice(0, 1000),
            image_path: String(input.imagePath ?? '').trim().slice(0, 500),
            is_active: input.isActive !== false,
            sort_order: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))),
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);

        if (error) throw new ApiError(500, 'CATEGORY_UPDATE_FAILED', error.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'CATEGORY_UPDATED',
          targetType: 'categories',
          targetId: id,
          summary: `Updated category ${canonicalName || id}`,
        });

        res.status(200).json({ ok: true });
        return;
      }

      if (req.method === 'DELETE') {
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid category id required.');
        const { error } = await supabase.from('categories').delete().eq('id', id);
        if (error) {
          if (isForeignKeyConflictError(error)) {
            throw new ApiError(
              409,
              'CATEGORY_HAS_PRODUCTS',
              'Cannot delete a category that still has linked products.'
            );
          }
          throw new ApiError(500, 'CATEGORY_DELETE_FAILED', error.message);
        }

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'CATEGORY_DELETED',
          targetType: 'categories',
          targetId: id,
          summary: `Deleted category ${id}`,
        });

        res.status(200).json({ ok: true });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 3. Products
    // ------------------------------------------------------------------------
    if (resource === 'products') {
      const action = String(body.action || '');
      const canEditPrices = admin.role === 'OWNER' || admin.permissions.managePrices;

      if (req.method === 'POST') {
        requireAnyPermission(admin, ['manageProducts']);
        const input = (body.payload || {}) as Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;
        const id = makeSafeId('prod');
        const row = buildProductDbRow(input, id, true, canEditPrices);
        const inventoryOwner = await fetchCurrentInventoryWriteOwner(supabase);
        assertLegacyProductCreateAllowed(row, inventoryOwner);

        const { error } = await supabase.from('products').insert(row);
        if (error) {
          mapCatalogStockDbError(error, 'PRODUCT_CREATE_FAILED');
        }

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'PRODUCT_CREATED',
          targetType: 'products',
          targetId: id,
          summary: `Created product ${row.name}`,
        });

        res.status(200).json({ ok: true, id });
        return;
      }

      if (req.method === 'PATCH') {
        if (action === 'inline_price') {
          requireAnyPermission(admin, ['managePrices', 'manageProducts']);
          const id = String(body.id || '').trim();
          if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid product id required.');
          const rawPrice = Number((body.payload as { price?: number })?.price);
          const rawSale = (body.payload as { salePrice?: number | null })?.salePrice ?? null;
          if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
            throw new ApiError(400, 'INVALID_PRICE', 'Valid positive price is required.');
          }
          const price = Math.max(0.01, Math.min(1000000, roundCurrency2(rawPrice)));
          const parsedSale = rawSale !== null ? roundCurrency2(Number(rawSale)) : null;
          const salePrice =
            parsedSale !== null && Number.isFinite(parsedSale) && parsedSale > 0 && parsedSale < price
              ? parsedSale
              : null;

          const { error } = await supabase
            .from('products')
            .update({
              price,
              sale_price: salePrice,
              discount_type: 'none',
              discount_value: null,
              discount_start_at: null,
              discount_end_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', id);
          if (error) throw new ApiError(500, 'PRODUCT_PRICE_UPDATE_FAILED', error.message);

          await writeAuditLog(supabase, {
            actorUid: admin.uid,
            actorEmail: admin.email,
            actorRole: admin.role,
            action: 'PRODUCT_PRICE_UPDATED',
            targetType: 'products',
            targetId: id,
            summary: `Updated price for ${id}: ${price} (sale: ${salePrice ?? 'none'})`,
          });

          res.status(200).json({ ok: true });
          return;
        }

        if (action === 'inline_flags') {
          requireAnyPermission(admin, ['manageProducts']);
          const id = String(body.id || '').trim();
          if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid product id required.');
          const patch = (body.payload || {}) as Partial<Product>;
          const pIsActive = typeof patch.isActive === 'boolean' ? patch.isActive : null;
          const pIsAvailable = typeof patch.isAvailable === 'boolean' ? patch.isAvailable : null;
          const pIsFeatured = typeof patch.isFeatured === 'boolean' ? patch.isFeatured : null;
          const pIsPopular = typeof patch.isPopular === 'boolean' ? patch.isPopular : null;
          const pIsNew = typeof patch.isNew === 'boolean' ? patch.isNew : null;

          if (
            pIsActive === null &&
            pIsAvailable === null &&
            pIsFeatured === null &&
            pIsPopular === null &&
            pIsNew === null
          ) {
            throw new ApiError(400, 'INVALID_FLAGS_PATCH', 'At least one boolean product flag is required.');
          }

          const fromBody = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
          const fromHeader = (getHeader(req, 'x-idempotency-key') || '').trim();
          const idempotencyKey = (fromBody || fromHeader).slice(0, 128);

          const { error } = await supabase.rpc('update_product_flags_atomic', {
            p_actor_uid: admin.uid,
            p_product_id: id,
            p_is_active: pIsActive,
            p_is_available: pIsAvailable,
            p_is_featured: pIsFeatured,
            p_is_popular: pIsPopular,
            p_is_new: pIsNew,
            p_idempotency_key: idempotencyKey,
          });
          if (error) {
            mapFlagsRpcError(error);
          }

          res.status(200).json({ ok: true });
          return;
        }

        if (action === 'bulk') {
          const ids = Array.isArray(body.ids)
            ? (body.ids as string[]).filter(isValidDocId).slice(0, 200)
            : [];
          if (ids.length === 0) {
            res.status(200).json({ ok: true });
            return;
          }
          const bulkAction = (body.payload || {}) as {
            type: 'visibility' | 'availability' | 'discount_percent';
            isActive?: boolean;
            isAvailable?: boolean;
            percent?: number;
          };

          if (bulkAction.type === 'visibility') {
            requireAnyPermission(admin, ['manageProducts']);
            const { error } = await supabase
              .from('products')
              .update({ is_active: Boolean(bulkAction.isActive), updated_at: new Date().toISOString() })
              .in('id', ids);
            if (error) throw new ApiError(500, 'BULK_UPDATE_FAILED', error.message);
          } else if (bulkAction.type === 'availability') {
            requireAnyPermission(admin, ['manageProducts']);
            const inventoryOwner = await fetchCurrentInventoryWriteOwner(supabase);
            if (inventoryOwner !== 'legacy_storefront') {
              throw new ApiError(
                409,
                'LEGACY_STOCK_WRITE_RETIRED',
                'Bulk availability overrides are retired after wholesale inventory cutover.'
              );
            }
            const { error } = await supabase
              .from('products')
              .update({ is_available: Boolean(bulkAction.isAvailable), updated_at: new Date().toISOString() })
              .in('id', ids);
            if (error) mapCatalogStockDbError(error, 'BULK_UPDATE_FAILED');
          } else if (bulkAction.type === 'discount_percent') {
            requireAnyPermission(admin, ['managePrices', 'manageProducts']);
            const pct = Math.max(0, Math.min(95, Number(bulkAction.percent) || 0));
            const { data: prods, error: fetchErr } = await supabase
              .from('products')
              .select('id, price')
              .in('id', ids);
            if (fetchErr) throw new ApiError(500, 'BULK_FETCH_FAILED', fetchErr.message);
            const nowIso = new Date().toISOString();
            for (const p of prods || []) {
              const price = Number(p.price);
              const rawComputed =
                pct === 0 ? null : roundCurrency2(price * (1 - pct / 100));
              const safeSale =
                rawComputed !== null && rawComputed > 0 && rawComputed < price
                  ? rawComputed
                  : null;
              const { error: updErr } = await supabase
                .from('products')
                .update({
                  sale_price: safeSale,
                  discount_type: safeSale ? 'percentage' : 'none',
                  discount_value: safeSale ? pct : null,
                  updated_at: nowIso,
                })
                .eq('id', p.id);
              if (updErr) {
                throw new ApiError(500, 'BULK_UPDATE_FAILED', updErr.message);
              }
            }
          }

          await writeAuditLog(supabase, {
            actorUid: admin.uid,
            actorEmail: admin.email,
            actorRole: admin.role,
            action: 'PRODUCTS_BULK_UPDATED',
            targetType: 'products',
            targetId: ids.slice(0, 5).join(','),
            summary: `Bulk ${bulkAction.type} on ${ids.length} products`,
          });

          res.status(200).json({ ok: true });
          return;
        }

        // Standard full product update
        requireAnyPermission(admin, ['manageProducts']);
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid product id required.');
        const input = (body.payload || {}) as Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;
        const [{ data: existingProd }, inventoryOwner] = await Promise.all([
          supabase
            .from('products')
            .select('price, sale_price, discount_type, discount_value, discount_start_at, discount_end_at, stock_quantity, track_stock, is_available')
            .eq('id', id)
            .maybeSingle(),
          fetchCurrentInventoryWriteOwner(supabase),
        ]);

        const rawRow = buildProductDbRow(
          input,
          id,
          false,
          canEditPrices,
          existingProd as Record<string, unknown> | null
        );
        const row = prepareLegacyProductUpdatePayload(
          rawRow,
          existingProd as Record<string, unknown> | null,
          inventoryOwner
        );
        const { error } = await supabase.from('products').update(row).eq('id', id);
        if (error) {
          mapCatalogStockDbError(error, 'PRODUCT_UPDATE_FAILED');
        }

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'PRODUCT_UPDATED',
          targetType: 'products',
          targetId: id,
          summary: `Updated product ${row.name}`,
        });

        res.status(200).json({ ok: true });
        return;
      }

      if (req.method === 'DELETE') {
        requireAnyPermission(admin, ['manageProducts']);
        if (action === 'bulk_delete') {
          const ids = Array.isArray(body.ids)
            ? Array.from(new Set((body.ids as unknown[]).filter(isValidDocId))).slice(0, 200)
            : [];
          if (ids.length === 0) {
            res.status(200).json({ ok: true, deletedIds: [], failed: [] });
            return;
          }

          const deletedIds: string[] = [];
          const failed: Array<{ id: string; code: string; message: string }> = [];

          for (const id of ids) {
            const { error } = await supabase.from('products').delete().eq('id', id);
            if (!error) {
              deletedIds.push(id);
            } else if (isForeignKeyConflictError(error)) {
              failed.push({
                id,
                code: 'PRODUCT_REFERENCED',
                message: 'Cannot delete product because it is referenced by existing records.',
              });
            } else {
              failed.push({
                id,
                code: 'PRODUCT_DELETE_FAILED',
                message: error.message || 'Product deletion failed.',
              });
            }
          }

          if (deletedIds.length > 0) {
            await writeAuditLog(supabase, {
              actorUid: admin.uid,
              actorEmail: admin.email,
              actorRole: admin.role,
              action: 'PRODUCTS_BULK_DELETED',
              targetType: 'products',
              targetId: deletedIds.slice(0, 5).join(','),
              summary: `Deleted ${deletedIds.length} product(s)${failed.length > 0 ? ` (${failed.length} failed)` : ''}`,
              metadata: {
                deletedIds,
                failedCount: failed.length,
                failedIds: failed.map((item) => item.id),
              },
            });
          }

          if (failed.length === 0) {
            res.status(200).json({ ok: true, deletedIds, failed: [] });
            return;
          }

          if (deletedIds.length === 0) {
            const allReferenced = failed.every((item) => item.code === 'PRODUCT_REFERENCED');
            if (allReferenced) {
              res.status(409).json({
                error: 'PRODUCT_REFERENCED',
                message: 'Selected products cannot be deleted because they are referenced by existing orders, invoices, stock movements, or purchases.',
                deletedIds: [],
                failed,
              });
              return;
            }
            res.status(500).json({
              error: 'BULK_DELETE_FAILED',
              message: failed[0]?.message || 'Bulk product deletion failed.',
              deletedIds: [],
              failed,
            });
            return;
          }

          res.status(207).json({
            ok: false,
            partial: true,
            deletedIds,
            failed,
          });
          return;
        }

        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid product id required.');
        const { error } = await supabase.from('products').delete().eq('id', id);
        if (error) {
          if (isForeignKeyConflictError(error)) {
            throw new ApiError(
              409,
              'PRODUCT_REFERENCED',
              'Cannot delete a product referenced by orders, invoices, stock movements, or purchases.'
            );
          }
          throw new ApiError(500, 'PRODUCT_DELETE_FAILED', error.message);
        }

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'PRODUCT_DELETED',
          targetType: 'products',
          targetId: id,
          summary: `Deleted product ${id}`,
        });

        res.status(200).json({ ok: true });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 4. Promotions
    // ------------------------------------------------------------------------
    if (resource === 'promotions') {
      requireAnyPermission(admin, ['managePromotions']);

      if (req.method === 'POST') {
        const input = (body.payload || {}) as Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>;
        const id = makeSafeId('promo');
        const discountType = input.discountType === 'fixed' ? 'fixed' : 'percentage';
        const discountValue =
          discountType === 'percentage'
            ? Math.max(0.01, Math.min(95, Number(input.discountValue) || 0))
            : Math.max(0.01, Number(input.discountValue) || 0);

        const { error } = await supabase.from('promotions').insert({
          id,
          title_ar: String(input.titleAr || '').trim().slice(0, 160),
          title_en: String(input.titleEn || '').trim().slice(0, 160),
          description_ar: String(input.descriptionAr || '').trim().slice(0, 400),
          description_en: String(input.descriptionEn || '').trim().slice(0, 400),
          badge_ar: String(input.badgeAr || '').trim().slice(0, 80),
          badge_en: String(input.badgeEn || '').trim().slice(0, 80),
          image_url: String(input.imageUrl || '').trim().slice(0, 1000),
          image_path: String(input.imagePath || '').trim().slice(0, 500),
          discount_type: discountType,
          discount_value: discountValue,
          product_ids: Array.isArray(input.productIds) ? input.productIds : [],
          category_id: String(input.categoryId || ''),
          start_at: input.startAt || new Date().toISOString(),
          end_at: input.endAt || new Date(Date.now() + 30 * 86400_000).toISOString(),
          is_active: input.isActive !== false,
          sort_order: Math.max(0, Math.round(Number(input.sortOrder) || 0)),
          is_demo: Boolean(input.isDemo),
        });
        if (error) throw new ApiError(500, 'PROMOTION_CREATE_FAILED', error.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'PROMOTION_CREATED',
          targetType: 'promotions',
          targetId: id,
          summary: `Created promotion ${input.titleAr || id}`,
        });

        res.status(200).json({ ok: true, id });
        return;
      }

      if (req.method === 'PATCH') {
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid promotion id required.');
        const input = (body.payload || {}) as Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>;
        const discountType = input.discountType === 'fixed' ? 'fixed' : 'percentage';
        const discountValue =
          discountType === 'percentage'
            ? Math.max(0.01, Math.min(95, Number(input.discountValue) || 0))
            : Math.max(0.01, Number(input.discountValue) || 0);

        const { error } = await supabase
          .from('promotions')
          .update({
            title_ar: String(input.titleAr || '').trim().slice(0, 160),
            title_en: String(input.titleEn || '').trim().slice(0, 160),
            description_ar: String(input.descriptionAr || '').trim().slice(0, 400),
            description_en: String(input.descriptionEn || '').trim().slice(0, 400),
            badge_ar: String(input.badgeAr || '').trim().slice(0, 80),
            badge_en: String(input.badgeEn || '').trim().slice(0, 80),
            image_url: String(input.imageUrl || '').trim().slice(0, 1000),
            image_path: String(input.imagePath || '').trim().slice(0, 500),
            discount_type: discountType,
            discount_value: discountValue,
            product_ids: Array.isArray(input.productIds) ? input.productIds : [],
            category_id: String(input.categoryId || ''),
            start_at: input.startAt || new Date().toISOString(),
            end_at: input.endAt || new Date(Date.now() + 30 * 86400_000).toISOString(),
            is_active: input.isActive !== false,
            sort_order: Math.max(0, Math.round(Number(input.sortOrder) || 0)),
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);

        if (error) throw new ApiError(500, 'PROMOTION_UPDATE_FAILED', error.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'PROMOTION_UPDATED',
          targetType: 'promotions',
          targetId: id,
          summary: `Updated promotion ${input.titleAr || id}`,
        });

        res.status(200).json({ ok: true });
        return;
      }

      if (req.method === 'DELETE') {
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid promotion id required.');
        const { error } = await supabase.from('promotions').delete().eq('id', id);
        if (error) throw new ApiError(500, 'PROMOTION_DELETE_FAILED', error.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'PROMOTION_DELETED',
          targetType: 'promotions',
          targetId: id,
          summary: `Deleted promotion ${id}`,
        });

        res.status(200).json({ ok: true });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 4b. Coupons
    // ------------------------------------------------------------------------
    if (resource === 'coupons') {
      requireAnyPermission(admin, ['managePromotions']);

      const buildCouponDbRow = (
        input: Omit<Coupon, 'id' | 'usedCount' | 'createdAt' | 'updatedAt'>
      ) => {
        const code = normalizeCouponCode(String(input.code || ''));
        if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
          throw new ApiError(400, 'INVALID_COUPON_CODE', 'Valid coupon code (3-32 chars) required.');
        }
        const discountType = input.discountType === 'fixed' ? 'fixed' : 'percentage';
        const rawValue = Number(input.discountValue);
        if (!Number.isFinite(rawValue) || rawValue <= 0) {
          throw new ApiError(400, 'INVALID_DISCOUNT_VALUE', 'Discount value must be positive.');
        }
        const discountValue =
          discountType === 'percentage' ? Math.max(1, Math.min(95, rawValue)) : rawValue;
        const minOrderAmount = Math.max(0, Number(input.minOrderAmount) || 0);
        const maxDiscountAmount =
          input.maxDiscountAmount !== null &&
          input.maxDiscountAmount !== undefined &&
          Number.isFinite(Number(input.maxDiscountAmount)) &&
          Number(input.maxDiscountAmount) > 0
            ? Number(input.maxDiscountAmount)
            : null;
        const maxUses =
          input.maxUses !== null &&
          input.maxUses !== undefined &&
          Number.isFinite(Number(input.maxUses)) &&
          Number(input.maxUses) >= 1
            ? Math.floor(Number(input.maxUses))
            : null;
        const startAt = input.startAt || new Date().toISOString();
        const endAt = input.endAt || new Date(Date.now() + 30 * 86400_000).toISOString();
        if (Date.parse(endAt) <= Date.parse(startAt)) {
          throw new ApiError(400, 'INVALID_COUPON_DATES', 'End date must be after start date.');
        }

        return {
          code,
          description_ar: String(input.descriptionAr || '').trim().slice(0, 300),
          description_en: String(input.descriptionEn || '').trim().slice(0, 300),
          discount_type: discountType,
          discount_value: discountValue,
          min_order_amount: minOrderAmount,
          max_discount_amount: maxDiscountAmount,
          max_uses: maxUses,
          start_at: startAt,
          end_at: endAt,
          is_active: input.isActive !== false,
        };
      };

      if (req.method === 'POST') {
        const input = (body.payload || {}) as Omit<Coupon, 'id' | 'usedCount' | 'createdAt' | 'updatedAt'>;
        const id = makeSafeId('coupon');
        const dbRow = buildCouponDbRow(input);

        const { error } = await supabase.from('coupons').insert({
          id,
          ...dbRow,
          used_count: 0,
          is_demo: Boolean((input as Partial<Coupon>).isDemo),
        });
        if (error) {
          if (error.code === '23505') {
            throw new ApiError(409, 'COUPON_CODE_EXISTS', 'Coupon code already exists.');
          }
          throw new ApiError(500, 'COUPON_CREATE_FAILED', error.message);
        }

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'COUPON_CREATED',
          targetType: 'coupons',
          targetId: id,
          summary: `Created coupon ${dbRow.code}`,
        });

        res.status(200).json({ ok: true, id });
        return;
      }

      if (req.method === 'PATCH') {
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid coupon id required.');
        const input = (body.payload || {}) as Omit<Coupon, 'id' | 'usedCount' | 'createdAt' | 'updatedAt'>;
        const dbRow = buildCouponDbRow(input);

        const { error } = await supabase
          .from('coupons')
          .update({
            ...dbRow,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);
        if (error) {
          if (error.code === '23505') {
            throw new ApiError(409, 'COUPON_CODE_EXISTS', 'Coupon code already exists.');
          }
          throw new ApiError(500, 'COUPON_UPDATE_FAILED', error.message);
        }

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'COUPON_UPDATED',
          targetType: 'coupons',
          targetId: id,
          summary: `Updated coupon ${dbRow.code}`,
        });

        res.status(200).json({ ok: true });
        return;
      }

      if (req.method === 'DELETE') {
        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid coupon id required.');
        const { error } = await supabase.from('coupons').delete().eq('id', id);
        if (error) throw new ApiError(500, 'COUPON_DELETE_FAILED', error.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'COUPON_DELETED',
          targetType: 'coupons',
          targetId: id,
          summary: `Deleted coupon ${id}`,
        });

        res.status(200).json({ ok: true });
        return;
      }
    }

    // ------------------------------------------------------------------------
    // 5. Demo Catalog Seed / Cleanup
    // ------------------------------------------------------------------------
    if (resource === 'demo') {
      requireAnyPermission(admin, ['manageProducts']);
      requireAnyPermission(admin, ['manageCategories']);

      if (req.method === 'POST') {
        const inventoryOwner = await fetchCurrentInventoryWriteOwner(supabase);
        if (inventoryOwner !== 'legacy_storefront') {
          throw new ApiError(
            409,
            'LEGACY_STOCK_WRITE_RETIRED',
            'Demo catalog seeding is disabled once wholesale inventory cutover is frozen or active.'
          );
        }

        const seedSettingsAlso = Boolean(body.seedSettingsAlso);
        if (seedSettingsAlso) {
          const { data: existingSettings } = await supabase
            .from('store_settings')
            .select('id')
            .eq('id', 'main')
            .maybeSingle();
          if (!existingSettings) {
            await supabase.from('store_settings').upsert(toStoreSettingsDbRow(DEFAULT_STORE_SETTINGS));
          }
        }

        const catRows = DEMO_CATEGORIES.map((c) => ({
          id: c.id,
          name: c.name,
          name_ar: c.nameAr ?? c.name,
          name_en: c.nameEn ?? '',
          image_url: c.imageUrl,
          is_active: c.isActive,
          sort_order: c.sortOrder,
          is_demo: true,
        }));
        const { error: catErr } = await supabase.from('categories').upsert(catRows, { onConflict: 'id' });
        if (catErr) throw new ApiError(500, 'DEMO_SEED_FAILED', catErr.message);

        const prodRows = DEMO_PRODUCTS.map((p) =>
          buildProductDbRow(p, p.id, true, true)
        );
        const { error: prodErr } = await supabase.from('products').upsert(prodRows, { onConflict: 'id' });
        if (prodErr) mapCatalogStockDbError(prodErr, 'DEMO_SEED_FAILED');

        const promoRows = DEMO_PROMOTIONS.map((pr) => ({
          id: pr.id,
          title_ar: pr.titleAr,
          title_en: pr.titleEn,
          description_ar: pr.descriptionAr,
          description_en: pr.descriptionEn,
          badge_ar: pr.badgeAr,
          badge_en: pr.badgeEn,
          image_url: pr.imageUrl,
          discount_type: pr.discountType,
          discount_value: pr.discountValue,
          product_ids: pr.productIds,
          category_id: pr.categoryId ?? '',
          start_at: pr.startAt,
          end_at: pr.endAt,
          is_active: pr.isActive,
          sort_order: pr.sortOrder,
          is_demo: true,
        }));
        const { error: promoErr } = await supabase
          .from('promotions')
          .upsert(promoRows, { onConflict: 'id' });
        if (promoErr) throw new ApiError(500, 'DEMO_SEED_FAILED', promoErr.message);

        const couponRows = DEMO_COUPONS.map((cp) => ({
          id: cp.id,
          code: cp.code,
          description_ar: cp.descriptionAr,
          description_en: cp.descriptionEn,
          discount_type: cp.discountType,
          discount_value: cp.discountValue,
          min_order_amount: cp.minOrderAmount,
          max_discount_amount: cp.maxDiscountAmount ?? null,
          max_uses: cp.maxUses ?? null,
          used_count: 0,
          start_at: cp.startAt,
          end_at: cp.endAt,
          is_active: cp.isActive,
          is_demo: true,
        }));
        const { error: couponErr } = await supabase
          .from('coupons')
          .upsert(couponRows, { onConflict: 'id' });
        if (couponErr) throw new ApiError(500, 'DEMO_SEED_FAILED', couponErr.message);

        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'DEMO_CATALOG_SEEDED',
          targetType: 'demo',
          targetId: 'demo',
          summary: `Seeded demo catalog (${prodRows.length} products, ${catRows.length} categories)`,
        });

        res.status(200).json({ ok: true });
        return;
      }

      if (req.method === 'DELETE') {
        const { data: deletedProds, error: delProdErr } = await supabase
          .from('products')
          .delete()
          .eq('is_demo', true)
          .select('id');
        if (delProdErr) throw new ApiError(500, 'DEMO_CLEANUP_FAILED', delProdErr.message);

        const { data: nonDemoProds } = await supabase
          .from('products')
          .select('category_id')
          .eq('is_demo', false);
        const usedCatIds = new Set((nonDemoProds || []).map((r) => String(r.category_id)));

        const { data: demoCats } = await supabase
          .from('categories')
          .select('id')
          .eq('is_demo', true);
        const removableCatIds = (demoCats || [])
          .map((c) => String(c.id))
          .filter((id) => !usedCatIds.has(id));

        let removedCatCount = 0;
        if (removableCatIds.length > 0) {
          const { data: delCats } = await supabase
            .from('categories')
            .delete()
            .in('id', removableCatIds)
            .select('id');
          removedCatCount = delCats?.length ?? 0;
        }

        const { error: delPromoErr } = await supabase.from('promotions').delete().eq('is_demo', true);
        if (delPromoErr) throw new ApiError(500, 'DEMO_CLEANUP_FAILED', delPromoErr.message);
        const { error: delCouponErr } = await supabase.from('coupons').delete().eq('is_demo', true);
        if (delCouponErr) throw new ApiError(500, 'DEMO_CLEANUP_FAILED', delCouponErr.message);

        const removedCount = (deletedProds?.length ?? 0) + removedCatCount;
        await writeAuditLog(supabase, {
          actorUid: admin.uid,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'DEMO_CATALOG_REMOVED',
          targetType: 'demo',
          targetId: 'demo',
          summary: `Removed demo catalog items (${removedCount} items)`,
        });

        res.status(200).json({
          ok: true,
          removedCount,
        });
        return;
      }
    }

      throw new ApiError(400, 'UNKNOWN_CATALOG_RESOURCE', 'Unsupported catalog operation.');
    } catch (err) {
      sendApiError(res, err);
    }
  };
}

export const handleAdminCatalog = createAdminCatalogHandler({
  verifyAdmin: (req) => verifyAdminRequest(req),
  getSupabase: getSupabaseAdmin,
});
