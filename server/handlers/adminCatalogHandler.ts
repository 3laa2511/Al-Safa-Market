import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from '../../src/constants/defaults';
import type { Category, Product, Promotion, StoreSettings } from '../../src/types/market';
import { verifyAdminRequest, type AuthenticatedAdmin } from '../authMiddleware';
import { ApiError, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes';
import { isValidDocId } from '../rbacLogic';
import {
  getSupabaseAdmin,
  makeSafeId,
  mapStoreSettingsRow,
  toStoreSettingsDbRow,
  writeAuditLog,
} from '../supabaseAdmin';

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

function buildProductDbRow(
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
  id: string,
  isCreate: boolean,
  canEditPrices: boolean,
  existingProduct?: Record<string, unknown> | null
) {
  const rawPrice =
    canEditPrices || isCreate
      ? Math.max(0.01, Math.min(1000000, Number(input.price)))
      : Number(existingProduct?.price ?? input.price);

  let computedSalePrice =
    input.salePrice && Number(input.salePrice) > 0 && Number(input.salePrice) < rawPrice
      ? Number(input.salePrice)
      : null;

  if (
    !computedSalePrice &&
    input.discountType === 'percentage' &&
    input.discountValue &&
    input.discountValue > 0 &&
    input.discountValue <= 95
  ) {
    computedSalePrice = Math.round(rawPrice * (1 - input.discountValue / 100) * 100) / 100;
  } else if (
    !computedSalePrice &&
    input.discountType === 'fixed' &&
    input.discountValue &&
    input.discountValue > 0 &&
    input.discountValue < rawPrice
  ) {
    computedSalePrice = Math.round((rawPrice - input.discountValue) * 100) / 100;
  }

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

export async function handleAdminCatalog(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!['POST', 'PATCH', 'DELETE'].includes(req.method || '')) {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const admin = await verifyAdminRequest(req);
    const supabase = getSupabaseAdmin();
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
          if (error.code === '23503') {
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

        const { error } = await supabase.from('products').insert(row);
        if (error) {
          if (error.code === '23503') {
            throw new ApiError(400, 'INVALID_CATEGORY_ID', 'Selected category does not exist.');
          }
          throw new ApiError(500, 'PRODUCT_CREATE_FAILED', error.message);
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
          const price = Math.max(0.01, Math.min(1000000, rawPrice));
          const salePrice =
            rawSale !== null && Number.isFinite(Number(rawSale)) && Number(rawSale) > 0 && Number(rawSale) < price
              ? Number(rawSale)
              : null;

          const { error } = await supabase
            .from('products')
            .update({
              price,
              sale_price: salePrice,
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
          const updateRow: Record<string, unknown> = { updated_at: new Date().toISOString() };
          if (typeof patch.isActive === 'boolean') updateRow.is_active = patch.isActive;
          if (typeof patch.isAvailable === 'boolean') updateRow.is_available = patch.isAvailable;
          if (typeof patch.isFeatured === 'boolean') updateRow.is_featured = patch.isFeatured;
          if (typeof patch.isPopular === 'boolean') updateRow.is_popular = patch.isPopular;
          if (typeof patch.isNew === 'boolean') updateRow.is_new = patch.isNew;

          const { error } = await supabase.from('products').update(updateRow).eq('id', id);
          if (error) throw new ApiError(500, 'PRODUCT_FLAGS_UPDATE_FAILED', error.message);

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
            const { error } = await supabase
              .from('products')
              .update({ is_available: Boolean(bulkAction.isAvailable), updated_at: new Date().toISOString() })
              .in('id', ids);
            if (error) throw new ApiError(500, 'BULK_UPDATE_FAILED', error.message);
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
              const salePrice =
                pct === 0
                  ? null
                  : Math.max(0.01, Math.round(price * (1 - pct / 100) * 100) / 100);
              await supabase
                .from('products')
                .update({
                  sale_price: salePrice,
                  discount_type: pct === 0 ? 'none' : 'percentage',
                  discount_value: pct === 0 ? null : pct,
                  updated_at: nowIso,
                })
                .eq('id', p.id);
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
        const { data: existingProd } = await supabase
          .from('products')
          .select('price, sale_price, discount_type, discount_value, discount_start_at, discount_end_at')
          .eq('id', id)
          .maybeSingle();

        const row = buildProductDbRow(
          input,
          id,
          false,
          canEditPrices,
          existingProd as Record<string, unknown> | null
        );
        const { error } = await supabase.from('products').update(row).eq('id', id);
        if (error) {
          if (error.code === '23503') {
            throw new ApiError(400, 'INVALID_CATEGORY_ID', 'Selected category does not exist.');
          }
          throw new ApiError(500, 'PRODUCT_UPDATE_FAILED', error.message);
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
            ? (body.ids as string[]).filter(isValidDocId).slice(0, 200)
            : [];
          if (ids.length > 0) {
            const { error } = await supabase.from('products').delete().in('id', ids);
            if (error) throw new ApiError(500, 'BULK_DELETE_FAILED', error.message);
            await writeAuditLog(supabase, {
              actorUid: admin.uid,
              actorEmail: admin.email,
              actorRole: admin.role,
              action: 'PRODUCTS_BULK_DELETED',
              targetType: 'products',
              targetId: ids.slice(0, 5).join(','),
              summary: `Deleted ${ids.length} products`,
            });
          }
          res.status(200).json({ ok: true });
          return;
        }

        const id = String(body.id || '').trim();
        if (!isValidDocId(id)) throw new ApiError(400, 'INVALID_ID', 'Valid product id required.');
        const { error } = await supabase.from('products').delete().eq('id', id);
        if (error) throw new ApiError(500, 'PRODUCT_DELETE_FAILED', error.message);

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
    // 5. Demo Catalog Seed / Cleanup
    // ------------------------------------------------------------------------
    if (resource === 'demo') {
      requireAnyPermission(admin, ['manageProducts']);
      requireAnyPermission(admin, ['manageCategories']);

      if (req.method === 'POST') {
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
        if (prodErr) throw new ApiError(500, 'DEMO_SEED_FAILED', prodErr.message);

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

        await supabase.from('promotions').delete().eq('is_demo', true);

        res.status(200).json({
          ok: true,
          removedCount: (deletedProds?.length ?? 0) + removedCatCount,
        });
        return;
      }
    }

    throw new ApiError(400, 'UNKNOWN_CATALOG_RESOURCE', 'Unsupported catalog operation.');
  } catch (err) {
    sendApiError(res, err);
  }
}
