import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from '../constants/defaults';
import { TRANSLATIONS, type Language } from '../i18n/translations';
import type {
  AdminInvitationRecord,
  AdminUserRecord,
  AuditLogEntry,
  Category,
  Order,
  OrderStatus,
  Product,
  Promotion,
  StatusHistoryEntry,
  StoreSettings,
} from '../types/market';
import { db, handleFirestoreError, OperationType } from './config';
import { EXTENDED_FIRESTORE_SCHEMA_ENABLED } from './functionsService';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function subscribeStoreSettings(
  onData: (settings: StoreSettings | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'storeSettings/main';
  return onSnapshot(
    doc(db, 'storeSettings', 'main'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<StoreSettings>;
      const isPreRedesignLegacyTheme =
        !data.banners &&
        !data.homepageSections &&
        data.productsPerRow === undefined;

      onData({
        ...DEFAULT_STORE_SETTINGS,
        ...data,
        ...(isPreRedesignLegacyTheme
          ? {
              primaryColor: DEFAULT_STORE_SETTINGS.primaryColor,
              secondaryColor: DEFAULT_STORE_SETTINGS.secondaryColor,
              accentColor: DEFAULT_STORE_SETTINGS.accentColor,
              backgroundColor: DEFAULT_STORE_SETTINGS.backgroundColor,
              surfaceColor: DEFAULT_STORE_SETTINGS.surfaceColor,
              textColor: DEFAULT_STORE_SETTINGS.textColor,
            }
          : {}),
        deliveryAreas:
          Array.isArray(data.deliveryAreas) && data.deliveryAreas.length > 0
            ? data.deliveryAreas
            : DEFAULT_STORE_SETTINGS.deliveryAreas,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribePublicCategories(
  onData: (categories: Category[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'categories';
  const q = query(collection(db, 'categories'), where('isActive', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<Category, 'id'>), id: d.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribePublicProducts(
  onData: (products: Product[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'products';
  const q = query(
    collection(db, 'products'),
    where('isActive', '==', true),
    where('isAvailable', '==', true)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<Product, 'id'>), id: d.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribePublicPromotions(
  onData: (promotions: Promotion[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
    onData(DEMO_PROMOTIONS);
    return () => {};
  }
  const path = 'promotions';
  const q = query(collection(db, 'promotions'), where('isActive', '==', true));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<Promotion, 'id'>), id: d.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAdminCategories(
  onData: (categories: Category[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'categories';
  return onSnapshot(
    collection(db, 'categories'),
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<Category, 'id'>), id: d.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAdminProducts(
  onData: (products: Product[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'products';
  return onSnapshot(
    collection(db, 'products'),
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<Product, 'id'>), id: d.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAdminOrders(
  onData: (orders: Order[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'orders';
  const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({ ...(d.data() as Omit<Order, 'id'>), id: d.id }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAdminPromotions(
  onData: (promotions: Promotion[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
    onData([]);
    return () => {};
  }
  const path = 'promotions';
  return onSnapshot(
    collection(db, 'promotions'),
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<Promotion, 'id'>), id: d.id }))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeOwnAdminRecord(
  uid: string,
  onData: (admin: AdminUserRecord | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED || !uid) {
    onData(null);
    return () => {};
  }
  const path = `adminUsers/${uid}`;
  return onSnapshot(
    doc(db, 'adminUsers', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({
        ...(snap.data() as Omit<AdminUserRecord, 'uid'>),
        uid: snap.id,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAdminUsers(
  onData: (admins: AdminUserRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
    onData([]);
    return () => {};
  }
  const path = 'adminUsers';
  return onSnapshot(
    collection(db, 'adminUsers'),
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Omit<AdminUserRecord, 'uid'>),
        uid: d.id,
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAdminInvitations(
  onData: (invites: AdminInvitationRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
    onData([]);
    return () => {};
  }
  const path = 'adminInvitations';
  return onSnapshot(
    collection(db, 'adminInvitations'),
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Omit<AdminInvitationRecord, 'id'>),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAuditLogs(
  onData: (logs: AuditLogEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
    onData([]);
    return () => {};
  }
  const path = 'auditLogs';
  const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Omit<AuditLogEntry, 'id'>),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export async function saveStoreSettings(settings: StoreSettings): Promise<void> {
  const path = 'storeSettings/main';
  try {
    const cleanAreas = settings.deliveryAreas
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, 50);

    const legacyCompatiblePayload: StoreSettings = {
      storeNameAr: settings.storeNameAr.trim().slice(0, 100) || DEFAULT_STORE_SETTINGS.storeNameAr,
      storeNameEn: settings.storeNameEn.trim().slice(0, 100) || DEFAULT_STORE_SETTINGS.storeNameEn,
      logoUrl: settings.logoUrl.trim().slice(0, 1000),
      whatsappNumber: settings.whatsappNumber.trim().slice(0, 30) || '20XXXXXXXXXX',
      phoneNumber: settings.phoneNumber.trim().slice(0, 30),
      contactEmail: settings.contactEmail.trim().slice(0, 160),
      address: settings.address.trim().slice(0, 300),
      addressEn: (settings.addressEn ?? '').trim().slice(0, 300),
      openingHours: settings.openingHours.trim().slice(0, 200),
      openingHoursEn: (settings.openingHoursEn ?? '').trim().slice(0, 200),
      deliveryInfo: settings.deliveryInfo.trim().slice(0, 400),
      deliveryInfoEn: (settings.deliveryInfoEn ?? '').trim().slice(0, 400),
      isOpen: Boolean(settings.isOpen),
      deliveryFee: Math.max(0, Math.min(10000, Number(settings.deliveryFee) || 0)),
      minimumOrder: Math.max(0, Math.min(100000, Number(settings.minimumOrder) || 0)),
      deliveryAreas: cleanAreas.length > 0 ? cleanAreas : DEFAULT_STORE_SETTINGS.deliveryAreas,
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(settings.primaryColor)
        ? settings.primaryColor
        : DEFAULT_STORE_SETTINGS.primaryColor,
      secondaryColor: /^#[0-9a-fA-F]{6}$/.test(settings.secondaryColor)
        ? settings.secondaryColor
        : DEFAULT_STORE_SETTINGS.secondaryColor,
      accentColor: /^#[0-9a-fA-F]{6}$/.test(settings.accentColor)
        ? settings.accentColor
        : DEFAULT_STORE_SETTINGS.accentColor,
      heroTitle: settings.heroTitle.trim().slice(0, 160) || DEFAULT_STORE_SETTINGS.heroTitle,
      heroTitleEn: (settings.heroTitleEn ?? '').trim().slice(0, 160),
      heroSubtitle: settings.heroSubtitle.trim().slice(0, 400),
      heroSubtitleEn: (settings.heroSubtitleEn ?? '').trim().slice(0, 400),
      heroImageUrl: settings.heroImageUrl.trim().slice(0, 1000),
      promoBannerText: settings.promoBannerText.trim().slice(0, 240),
      promoBannerTextEn: (settings.promoBannerTextEn ?? '').trim().slice(0, 240),
      showPromoBanner: Boolean(settings.showPromoBanner),
      showCategoriesSection: Boolean(settings.showCategoriesSection),
      showFeaturedSection: Boolean(settings.showFeaturedSection),
      showOffersSection: Boolean(settings.showOffersSection),
      showPopularSection: Boolean(settings.showPopularSection),
      showNewSection: Boolean(settings.showNewSection),
      updatedAt: serverTimestamp(),
    };

    const fullPayload: StoreSettings = EXTENDED_FIRESTORE_SCHEMA_ENABLED
      ? {
          ...legacyCompatiblePayload,
          storeSubtitleAr: (settings.storeSubtitleAr ?? '').trim().slice(0, 160),
          storeSubtitleEn: (settings.storeSubtitleEn ?? '').trim().slice(0, 160),
          logoPath: (settings.logoPath ?? '').trim().slice(0, 500),
          heroImagePath: (settings.heroImagePath ?? '').trim().slice(0, 500),
          estimatedDeliveryTimeAr: (settings.estimatedDeliveryTimeAr ?? '').trim().slice(0, 80),
          estimatedDeliveryTimeEn: (settings.estimatedDeliveryTimeEn ?? '').trim().slice(0, 80),
          onlineOrderingEnabled: settings.onlineOrderingEnabled !== false,
          freeDeliveryThreshold: Math.max(
            0,
            Math.min(100000, Number(settings.freeDeliveryThreshold) || 0)
          ),
          backgroundColor: settings.backgroundColor || DEFAULT_STORE_SETTINGS.backgroundColor,
          surfaceColor: settings.surfaceColor || DEFAULT_STORE_SETTINGS.surfaceColor,
          textColor: settings.textColor || DEFAULT_STORE_SETTINGS.textColor,
          announcementAr: (settings.announcementAr ?? '').trim().slice(0, 240),
          announcementEn: (settings.announcementEn ?? '').trim().slice(0, 240),
          showAnnouncementBar: Boolean(settings.showAnnouncementBar),
          banners: settings.banners ?? DEFAULT_STORE_SETTINGS.banners,
          homepageSections: settings.homepageSections ?? DEFAULT_STORE_SETTINGS.homepageSections,
          productsPerRow: settings.productsPerRow ?? 4,
          defaultSort: settings.defaultSort ?? 'default',
          showUnavailableProducts: Boolean(settings.showUnavailableProducts),
        }
      : legacyCompatiblePayload;

    await setDoc(doc(db, 'storeSettings', 'main'), fullPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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
  const id = makeSafeId('cat');
  const path = `categories/${id}`;
  const nameAr = (input.nameAr ?? input.name).trim().slice(0, 120);
  const nameEn = (input.nameEn ?? '').trim().slice(0, 120);
  const canonicalName = nameAr || nameEn;

  try {
    const basePayload = {
      name: canonicalName,
      nameAr,
      nameEn,
      imageUrl: input.imageUrl.trim().slice(0, 1000),
      isActive: Boolean(input.isActive),
      sortOrder: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const payload = EXTENDED_FIRESTORE_SCHEMA_ENABLED
      ? { ...basePayload, imagePath: (input.imagePath ?? '').trim().slice(0, 500) }
      : basePayload;

    await setDoc(doc(db, 'categories', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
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
  const path = `categories/${id}`;
  const nameAr = (input.nameAr ?? input.name).trim().slice(0, 120);
  const nameEn = (input.nameEn ?? '').trim().slice(0, 120);
  const canonicalName = nameAr || nameEn;

  try {
    const basePayload = {
      name: canonicalName,
      nameAr,
      nameEn,
      imageUrl: input.imageUrl.trim().slice(0, 1000),
      isActive: Boolean(input.isActive),
      sortOrder: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))),
      updatedAt: serverTimestamp(),
    };
    const payload = EXTENDED_FIRESTORE_SCHEMA_ENABLED
      ? { ...basePayload, imagePath: (input.imagePath ?? '').trim().slice(0, 500) }
      : basePayload;

    await updateDoc(doc(db, 'categories', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCategory(id: string): Promise<void> {
  const path = `categories/${id}`;
  try {
    await deleteDoc(doc(db, 'categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function buildProductWritePayload(
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
  isCreate: boolean
) {
  const price = Math.max(0.01, Math.min(1000000, Number(input.price)));
  let computedSalePrice =
    input.salePrice && Number(input.salePrice) > 0 && Number(input.salePrice) < price
      ? Number(input.salePrice)
      : null;

  if (
    !computedSalePrice &&
    input.discountType === 'percentage' &&
    input.discountValue &&
    input.discountValue > 0 &&
    input.discountValue <= 95
  ) {
    computedSalePrice = Math.round(price * (1 - input.discountValue / 100) * 100) / 100;
  } else if (
    !computedSalePrice &&
    input.discountType === 'fixed' &&
    input.discountValue &&
    input.discountValue > 0 &&
    input.discountValue < price
  ) {
    computedSalePrice = Math.round((price - input.discountValue) * 100) / 100;
  }

  const nameAr = (input.nameAr ?? input.name).trim().slice(0, 160);
  const nameEn = (input.nameEn ?? '').trim().slice(0, 160);
  const descriptionAr = (input.descriptionAr ?? input.description).trim().slice(0, 1000);
  const descriptionEn = (input.descriptionEn ?? '').trim().slice(0, 1000);

  const basePayload: Record<string, unknown> = {
    name: nameAr || nameEn,
    nameAr,
    nameEn,
    description: descriptionAr,
    descriptionAr,
    descriptionEn,
    imageUrl: input.imageUrl.trim().slice(0, 1000),
    categoryId: input.categoryId,
    price,
    salePrice: computedSalePrice,
    unit: input.unit.trim().slice(0, 40),
    isActive: Boolean(input.isActive),
    isAvailable: Boolean(input.isAvailable),
    isFeatured: Boolean(input.isFeatured),
    isPopular: Boolean(input.isPopular),
    isNew: Boolean(input.isNew),
    sortOrder: Math.max(0, Math.min(10000, Math.round(Number(input.sortOrder) || 0))),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    basePayload.createdAt = serverTimestamp();
  }

  if (EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
    basePayload.sku = (input.sku ?? '').trim().slice(0, 64);
    basePayload.packageSize = (input.packageSize ?? '').trim().slice(0, 64);
    basePayload.imagePath = (input.imagePath ?? '').trim().slice(0, 500);
    basePayload.galleryImages = Array.isArray(input.galleryImages)
      ? input.galleryImages.slice(0, 8)
      : [];
    basePayload.trackStock = Boolean(input.trackStock);
    basePayload.stockQuantity =
      typeof input.stockQuantity === 'number' && Number.isFinite(input.stockQuantity)
        ? Math.max(0, Math.floor(input.stockQuantity))
        : null;
    basePayload.discountType = input.discountType ?? 'none';
    basePayload.discountValue =
      typeof input.discountValue === 'number' && Number.isFinite(input.discountValue)
        ? Math.max(0, input.discountValue)
        : null;
    basePayload.discountStartAt = input.discountStartAt ?? null;
    basePayload.discountEndAt = input.discountEndAt ?? null;
  }

  return basePayload;
}

export async function createProduct(
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('prod');
  const path = `products/${id}`;
  try {
    await setDoc(doc(db, 'products', id), buildProductWritePayload(input, true));
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProduct(
  id: string,
  input: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `products/${id}`;
  try {
    await updateDoc(doc(db, 'products', id), buildProductWritePayload(input, false));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateProductPriceInline(
  id: string,
  rawPrice: number,
  rawSalePrice: number | null
): Promise<void> {
  const path = `products/${id}`;
  const price = Math.max(0.01, Math.min(1000000, Number(rawPrice)));
  const salePrice =
    rawSalePrice !== null && Number.isFinite(rawSalePrice) && rawSalePrice > 0 && rawSalePrice < price
      ? Number(rawSalePrice)
      : null;

  try {
    await updateDoc(doc(db, 'products', id), {
      price,
      salePrice,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateProductFlagsInline(
  id: string,
  patch: Partial<Pick<Product, 'isActive' | 'isAvailable' | 'isFeatured' | 'isPopular' | 'isNew'>>
): Promise<void> {
  const path = `products/${id}`;
  try {
    await updateDoc(doc(db, 'products', id), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function bulkUpdateProducts(
  ids: string[],
  action:
    | { type: 'visibility'; isActive: boolean }
    | { type: 'availability'; isAvailable: boolean }
    | { type: 'discount_percent'; percent: number; productsMap: Map<string, Product> }
): Promise<void> {
  if (ids.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of ids) {
      const ref = doc(db, 'products', id);
      if (action.type === 'visibility') {
        batch.update(ref, { isActive: action.isActive, updatedAt: serverTimestamp() });
      } else if (action.type === 'availability') {
        batch.update(ref, { isAvailable: action.isAvailable, updatedAt: serverTimestamp() });
      } else if (action.type === 'discount_percent') {
        const prod = action.productsMap.get(id);
        if (!prod) continue;
        const pct = Math.max(0, Math.min(95, action.percent));
        const salePrice =
          pct === 0
            ? null
            : Math.max(0.01, Math.round(prod.price * (1 - pct / 100) * 100) / 100);
        batch.update(ref, { salePrice, updatedAt: serverTimestamp() });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'products-bulk');
  }
}

export async function bulkDeleteProducts(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of ids) {
      batch.delete(doc(db, 'products', id));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'products-bulk-delete');
  }
}

export async function deleteProduct(id: string): Promise<void> {
  const path = `products/${id}`;
  try {
    await deleteDoc(doc(db, 'products', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createPromotion(
  input: Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('promo');
  const path = `promotions/${id}`;
  try {
    await setDoc(doc(db, 'promotions', id), {
      ...input,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePromotion(
  id: string,
  input: Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `promotions/${id}`;
  try {
    await updateDoc(doc(db, 'promotions', id), {
      ...input,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePromotion(id: string): Promise<void> {
  const path = `promotions/${id}`;
  try {
    await deleteDoc(doc(db, 'promotions', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createPublicOrder(
  payload: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('order');
  const path = `orders/${id}`;
  try {
    await setDoc(doc(db, 'orders', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOrderStatus(
  order: Order,
  nextStatus: OrderStatus,
  lang: Language = 'ar',
  note?: string
): Promise<void> {
  const path = `orders/${order.id}`;
  const statusText = TRANSLATIONS[lang].orderStatus[nextStatus];
  const defaultNote =
    lang === 'en' ? `Status updated to: ${statusText}` : `تغيير الحالة إلى: ${statusText}`;

  const nextEntry: StatusHistoryEntry = {
    status: nextStatus,
    updatedAt: new Date().toISOString(),
    note: note?.trim() ? note.trim().slice(0, 240) : defaultNote,
  };
  const nextHistory = [...(order.statusHistory || []), nextEntry].slice(-20);

  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: nextStatus,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function seedDemoCatalogAndSettings(seedSettingsAlso: boolean): Promise<void> {
  try {
    const batch = writeBatch(db);
    if (seedSettingsAlso) {
      await saveStoreSettings(DEFAULT_STORE_SETTINGS);
    }
    for (const cat of DEMO_CATEGORIES) {
      batch.set(doc(db, 'categories', cat.id), {
        name: cat.name,
        nameAr: cat.nameAr ?? cat.name,
        nameEn: cat.nameEn ?? '',
        imageUrl: cat.imageUrl,
        isActive: cat.isActive,
        sortOrder: cat.sortOrder,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const prod of DEMO_PRODUCTS) {
      batch.set(doc(db, 'products', prod.id), {
        name: prod.name,
        nameAr: prod.nameAr ?? prod.name,
        nameEn: prod.nameEn ?? '',
        description: prod.description,
        descriptionAr: prod.descriptionAr ?? prod.description,
        descriptionEn: prod.descriptionEn ?? '',
        imageUrl: prod.imageUrl,
        categoryId: prod.categoryId,
        price: prod.price,
        salePrice: prod.salePrice ?? null,
        unit: prod.unit,
        isActive: prod.isActive,
        isAvailable: prod.isAvailable,
        isFeatured: prod.isFeatured,
        isPopular: prod.isPopular,
        isNew: prod.isNew,
        sortOrder: prod.sortOrder,
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'demo-seed');
  }
}

export async function removeDemoCatalog(categories: Category[], products: Product[]): Promise<number> {
  try {
    const batch = writeBatch(db);
    let count = 0;
    for (const prod of products) {
      if (prod.isDemo) {
        batch.delete(doc(db, 'products', prod.id));
        count += 1;
      }
    }
    for (const cat of categories) {
      if (cat.isDemo) {
        const hasRealProducts = products.some((p) => !p.isDemo && p.categoryId === cat.id);
        if (!hasRealProducts) {
          batch.delete(doc(db, 'categories', cat.id));
          count += 1;
        }
      }
    }
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'demo-cleanup');
  }
}
