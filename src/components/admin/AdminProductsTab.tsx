import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { GENERATED_IMAGES, PRODUCT_UNITS } from '../../constants/defaults';
import { usePreferences } from '../../contexts/PreferencesContext';
import { interpolate, translateUnit } from '../../i18n/translations';
import type {
  Category,
  DiscountType,
  Product,
  ProductImageItem,
  ProductSortOption,
} from '../../types/market';
import {
  filterAndSortProducts,
  formatCurrency,
  getEffectivePrice,
  getLocalizedCategoryName,
  getLocalizedProductName,
  hasMissingEnglishTranslation,
} from '../../utils/marketLogic';
import { downloadCsvFile, exportProductsCsv } from '../../utils/csvExport';
import {
  bulkDeleteProducts,
  bulkUpdateProducts,
  createProduct,
  deleteProduct,
  updateProduct,
  updateProductFlagsInline,
  updateProductPriceInline,
} from '../../services/storeService';
import {
  deleteStorageObjectByPath,
  uploadImageToSupabaseStorage,
} from '../../services/storageService';
import { SmartImage } from '../SmartImage';
import { ImageUploadField } from './ImageUploadField';

interface AdminProductsTabProps {
  products: Product[];
  categories: Category[];
  onNotify: (type: 'ok' | 'err', text: string) => void;
  openCreateSignal?: number;
}

type AvailabilityFilter = 'all' | 'available' | 'unavailable' | 'hidden' | 'missing_en';

const PAGE_SIZE = 12;

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

function toLocalDateTimeOrEmpty(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export const AdminProductsTab: React.FC<AdminProductsTabProps> = ({
  products,
  categories,
  onNotify,
  openCreateSignal = 0,
}) => {
  const { lang, dir, t } = usePreferences();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [sortBy, setSortBy] = useState<ProductSortOption>('default');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDiscountInput, setBulkDiscountInput] = useState('10');
  const [bulkWorking, setBulkWorking] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [priceDrafts, setPriceDrafts] = useState<
    Record<string, { price: string; salePrice: string }>
  >({});
  const [inlineSavingId, setInlineSavingId] = useState<string | null>(null);
  const [inlineFeedback, setInlineFeedback] = useState<
    Record<string, { type: 'ok' | 'err'; text: string }>
  >({});

  useEffect(() => {
    const next: Record<string, { price: string; salePrice: string }> = {};
    products.forEach((p) => {
      next[p.id] = {
        price: String(p.price),
        salePrice: p.salePrice ? String(p.salePrice) : '',
      };
    });
    setPriceDrafts(next);
  }, [products]);

  const [formState, setFormState] = useState({
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    descriptionEn: '',
    sku: '',
    packageSize: '',
    imageUrl: GENERATED_IMAGES.pantry as string,
    imagePath: '',
    galleryImages: [] as ProductImageItem[],
    categoryId: categories[0]?.id || '',
    price: '50',
    salePrice: '',
    discountType: 'none' as DiscountType,
    discountValue: '',
    discountStartAt: '',
    discountEndAt: '',
    unit: 'قطعة',
    trackStock: false,
    stockQuantity: '',
    isActive: true,
    isAvailable: true,
    isFeatured: false,
    isPopular: false,
    isNew: true,
    sortOrder: '10',
  });

  const openCreateModal = () => {
    setFormError(null);
    setEditingProduct(null);
    setIsCreating(true);
    setGalleryUrlInput('');
    setFormState({
      nameAr: '',
      nameEn: '',
      descriptionAr: '',
      descriptionEn: '',
      sku: '',
      packageSize: '',
      imageUrl: GENERATED_IMAGES.pantry,
      imagePath: '',
      galleryImages: [],
      categoryId: categories[0]?.id || '',
      price: '',
      salePrice: '',
      discountType: 'none',
      discountValue: '',
      discountStartAt: '',
      discountEndAt: '',
      unit: 'قطعة',
      trackStock: false,
      stockQuantity: '',
      isActive: true,
      isAvailable: true,
      isFeatured: false,
      isPopular: false,
      isNew: true,
      sortOrder: String(products.length + 1),
    });
  };

  useEffect(() => {
    if (openCreateSignal > 0) {
      openCreateModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateSignal]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, getLocalizedCategoryName(c, lang)));
    return map;
  }, [categories, lang]);

  const productsMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const preFiltered = products.filter((p) => {
      if (availabilityFilter === 'available' && (!p.isActive || !p.isAvailable)) return false;
      if (availabilityFilter === 'unavailable' && p.isAvailable) return false;
      if (availabilityFilter === 'hidden' && p.isActive) return false;
      if (availabilityFilter === 'missing_en' && !hasMissingEnglishTranslation(p)) return false;
      return true;
    });
    return filterAndSortProducts(preFiltered, {
      searchQuery: search,
      categoryId: categoryFilter === 'all' ? null : categoryFilter,
      sortBy,
    });
  }, [products, search, categoryFilter, availabilityFilter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, availabilityFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  const openEditModal = (product: Product) => {
    setFormError(null);
    setIsCreating(false);
    setEditingProduct(product);
    setGalleryUrlInput('');
    setFormState({
      nameAr: product.nameAr ?? product.name,
      nameEn: product.nameEn ?? '',
      descriptionAr: product.descriptionAr ?? product.description,
      descriptionEn: product.descriptionEn ?? '',
      sku: product.sku ?? '',
      packageSize: product.packageSize ?? '',
      imageUrl: product.imageUrl,
      imagePath: product.imagePath ?? '',
      galleryImages: Array.isArray(product.galleryImages) ? product.galleryImages : [],
      categoryId: product.categoryId,
      price: String(product.price),
      salePrice: product.salePrice ? String(product.salePrice) : '',
      discountType: product.discountType ?? 'none',
      discountValue:
        typeof product.discountValue === 'number' ? String(product.discountValue) : '',
      discountStartAt: toLocalDateTimeOrEmpty(product.discountStartAt),
      discountEndAt: toLocalDateTimeOrEmpty(product.discountEndAt),
      unit: product.unit,
      trackStock: Boolean(product.trackStock),
      stockQuantity:
        typeof product.stockQuantity === 'number' ? String(product.stockQuantity) : '',
      isActive: product.isActive,
      isAvailable: product.isAvailable,
      isFeatured: product.isFeatured,
      isPopular: product.isPopular,
      isNew: product.isNew,
      sortOrder: String(product.sortOrder),
    });
  };

  const closeModal = () => {
    setIsCreating(false);
    setEditingProduct(null);
    setFormError(null);
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (formState.galleryImages.length >= 8) return;

    setUploadingGallery(true);
    setFormError(null);
    try {
      const uploaded = await uploadImageToSupabaseStorage({
        file,
        folder: 'products',
        entityId: editingProduct?.id || 'gallery',
        lang,
      });
      setFormState((s) => ({
        ...s,
        galleryImages: [...s.galleryImages, { url: uploaded.url, path: uploaded.path }].slice(0, 8),
      }));
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : t.storage.uploadFailed);
    } finally {
      setUploadingGallery(false);
    }
  };

  const handleAddGalleryUrl = () => {
    const url = galleryUrlInput.trim();
    if (!url || formState.galleryImages.length >= 8) return;
    setFormState((s) => ({
      ...s,
      galleryImages: [...s.galleryImages, { url }].slice(0, 8),
    }));
    setGalleryUrlInput('');
  };

  const handleRemoveGalleryItem = (index: number) => {
    const target = formState.galleryImages[index];
    setFormState((s) => ({
      ...s,
      galleryImages: s.galleryImages.filter((_, i) => i !== index),
    }));
    if (target?.path) {
      void deleteStorageObjectByPath(target.path);
    }
  };

  const handleMoveGalleryItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= formState.galleryImages.length) return;
    setFormState((s) => {
      const next = [...s.galleryImages];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...s, galleryImages: next };
    });
  };

  const handleInlinePriceSave = async (product: Product) => {
    const draft = priceDrafts[product.id];
    if (!draft) return;
    const priceNum = Number(draft.price);
    const saleNum = draft.salePrice.trim() ? Number(draft.salePrice) : null;

    if (
      !Number.isFinite(priceNum) ||
      priceNum <= 0 ||
      (saleNum !== null && (!Number.isFinite(saleNum) || saleNum <= 0 || saleNum >= priceNum))
    ) {
      setInlineFeedback((prev) => ({
        ...prev,
        [product.id]: { type: 'err', text: t.admin.products.priceErrorMsg },
      }));
      onNotify('err', t.admin.products.priceErrorMsg);
      return;
    }

    setInlineSavingId(product.id);
    try {
      await updateProductPriceInline(product.id, priceNum, saleNum);
      setInlineFeedback((prev) => ({
        ...prev,
        [product.id]: { type: 'ok', text: t.admin.products.priceSavedMsg },
      }));
      onNotify('ok', t.admin.products.priceSavedMsg);
      setTimeout(() => {
        setInlineFeedback((prev) => {
          const copy = { ...prev };
          delete copy[product.id];
          return copy;
        });
      }, 2500);
    } catch {
      setInlineFeedback((prev) => ({
        ...prev,
        [product.id]: { type: 'err', text: t.admin.products.priceErrorMsg },
      }));
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setInlineSavingId(null);
    }
  };

  const handleInlineFlagToggle = async (
    product: Product,
    patch: Partial<Pick<Product, 'isActive' | 'isAvailable' | 'isFeatured'>>
  ) => {
    try {
      await updateProductFlagsInline(product.id, patch);
      onNotify('ok', t.admin.actionSavedSuccess);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const priceNum = Number(formState.price);
    const saleNum = formState.salePrice.trim() ? Number(formState.salePrice) : null;
    const discountValNum = formState.discountValue.trim() ? Number(formState.discountValue) : null;

    if (!formState.nameAr.trim()) {
      setFormError(t.admin.products.nameArLabel);
      return;
    }
    if (!formState.categoryId) {
      setFormError(t.admin.products.categoryLabel);
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setFormError(t.admin.products.priceErrorMsg);
      return;
    }
    if (saleNum !== null && (!Number.isFinite(saleNum) || saleNum <= 0 || saleNum >= priceNum)) {
      setFormError(t.admin.products.priceErrorMsg);
      return;
    }
    if (formState.discountType === 'percentage') {
      if (!discountValNum || discountValNum <= 0 || discountValNum > 95) {
        setFormError(t.admin.products.priceErrorMsg);
        return;
      }
    } else if (formState.discountType === 'fixed') {
      if (!discountValNum || discountValNum <= 0 || discountValNum >= priceNum) {
        setFormError(t.admin.products.priceErrorMsg);
        return;
      }
    }

    setSaving(true);
    try {
      const payload: Omit<Product, 'id' | 'createdAt' | 'updatedAt'> = {
        name: formState.nameAr.trim(),
        nameAr: formState.nameAr.trim(),
        nameEn: formState.nameEn.trim(),
        description: formState.descriptionAr.trim(),
        descriptionAr: formState.descriptionAr.trim(),
        descriptionEn: formState.descriptionEn.trim(),
        sku: formState.sku.trim(),
        packageSize: formState.packageSize.trim(),
        imageUrl: formState.imageUrl.trim() || GENERATED_IMAGES.pantry,
        imagePath: formState.imagePath.trim(),
        galleryImages: formState.galleryImages,
        categoryId: formState.categoryId,
        price: priceNum,
        salePrice: saleNum,
        discountType: formState.discountType,
        discountValue: formState.discountType === 'none' ? null : discountValNum,
        discountStartAt: formState.discountStartAt
          ? new Date(formState.discountStartAt).toISOString()
          : null,
        discountEndAt: formState.discountEndAt
          ? new Date(formState.discountEndAt).toISOString()
          : null,
        unit: formState.unit,
        trackStock: formState.trackStock,
        stockQuantity: formState.stockQuantity.trim()
          ? Math.max(0, Math.floor(Number(formState.stockQuantity) || 0))
          : null,
        isActive: formState.isActive,
        isAvailable: formState.isAvailable,
        isFeatured: formState.isFeatured,
        isPopular: formState.isPopular,
        isNew: formState.isNew,
        sortOrder: Number(formState.sortOrder) || 0,
      };
      if (editingProduct) {
        const prevPath = editingProduct.imagePath?.trim() || '';
        const nextPath = formState.imagePath.trim();
        await updateProduct(editingProduct.id, payload);
        if (prevPath && prevPath !== nextPath) {
          void deleteStorageObjectByPath(prevPath);
        }
      } else {
        await createProduct(payload);
      }
      onNotify('ok', t.admin.products.productSavedMsg);
      closeModal();
    } catch (err) {
      console.error(err);
      setFormError(t.errors.generic);
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setSaving(true);
    try {
      const pathsToClean: string[] = [];
      if (confirmDelete.imagePath) {
        pathsToClean.push(confirmDelete.imagePath);
      }
      if (Array.isArray(confirmDelete.galleryImages)) {
        for (const item of confirmDelete.galleryImages) {
          if (item?.path) pathsToClean.push(item.path);
        }
      }
      await deleteProduct(confirmDelete.id);
      for (const storagePath of pathsToClean) {
        void deleteStorageObjectByPath(storagePath);
      }
      onNotify('ok', t.admin.products.productDeletedMsg);
      setConfirmDelete(null);
    } catch (err) {
      if (err instanceof Error && err.message === 'PRODUCT_REFERENCED') {
        onNotify('err', t.admin.products.productReferencedError);
        setConfirmDelete(null);
      } else {
        onNotify('err', t.admin.actionErrorGeneric);
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    const allSelected =
      paginatedProducts.length > 0 && paginatedProducts.every((p) => selectedIds.has(p.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      paginatedProducts.forEach((p) => {
        if (allSelected) next.delete(p.id);
        else next.add(p.id);
      });
      return next;
    });
  };

  const handleBulkAction = async (
    action:
      | { type: 'visibility'; isActive: boolean }
      | { type: 'availability'; isAvailable: boolean }
      | { type: 'discount_percent'; percent: number }
  ) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkWorking) return;
    setBulkWorking(true);
    try {
      if (action.type === 'discount_percent') {
        await bulkUpdateProducts(ids, {
          type: 'discount_percent',
          percent: action.percent,
          productsMap,
        });
      } else {
        await bulkUpdateProducts(ids, action);
      }
      onNotify('ok', interpolate(t.admin.products.bulkUpdatedMsg, { count: ids.length }));
      setSelectedIds(new Set());
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setBulkWorking(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkWorking) return;
    setBulkWorking(true);
    try {
      const result = await bulkDeleteProducts(ids);
      const deletedSet = new Set(result.deletedIds || []);
      for (const id of deletedSet) {
        const prod = productsMap.get(id);
        if (!prod) continue;
        if (prod.imagePath) void deleteStorageObjectByPath(prod.imagePath);
        if (Array.isArray(prod.galleryImages)) {
          for (const item of prod.galleryImages) {
            if (item?.path) void deleteStorageObjectByPath(item.path);
          }
        }
      }
      const failedIds = (result.failed || []).map((f) => f.id);
      setSelectedIds(new Set(failedIds));
      setConfirmBulkDelete(false);
      if (failedIds.length > 0) {
        onNotify(
          'err',
          interpolate(t.admin.products.bulkDeletePartialError, {
            deleted: deletedSet.size,
            failed: failedIds.length,
          })
        );
      } else {
        onNotify('ok', t.admin.products.productDeletedMsg);
      }
    } catch (err) {
      setConfirmBulkDelete(false);
      if (err instanceof Error && err.message === 'PRODUCT_REFERENCED') {
        onNotify('err', t.admin.products.productReferencedError);
      } else {
        onNotify('err', t.admin.actionErrorGeneric);
      }
    } finally {
      setBulkWorking(false);
    }
  };

  const imagePresets = [
    { label: lang === 'en' ? 'Produce' : 'خضروات وفواكه', url: GENERATED_IMAGES.produce },
    { label: lang === 'en' ? 'Dairy & Bakery' : 'ألبان ومخبوزات', url: GENERATED_IMAGES.dairyBakery },
    { label: lang === 'en' ? 'Pantry' : 'بقالة وزيوت', url: GENERATED_IMAGES.pantry },
    { label: lang === 'en' ? 'Beverages' : 'مشروبات وعصائر', url: GENERATED_IMAGES.beverages },
    { label: lang === 'en' ? 'Meat & Poultry' : 'لحوم ودواجن', url: GENERATED_IMAGES.meat },
  ];

  const PrevIcon = dir === 'rtl' ? ArrowRight : ArrowLeft;
  const NextIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-[#687078] dark:text-[#9CA3AF] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.admin.products.searchPlaceholder}
                className="w-full h-10 ps-9 pe-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7]"
            >
              <option value="all">
                {t.admin.products.allCategories} ({products.length})
              </option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {getLocalizedCategoryName(cat, lang)}
                </option>
              ))}
            </select>

            <select
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value as AvailabilityFilter)}
              className="h-10 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7]"
            >
              <option value="all">{t.admin.products.allAvailability}</option>
              <option value="available">{t.admin.products.onlyAvailable}</option>
              <option value="unavailable">{t.admin.products.onlyUnavailable}</option>
              <option value="hidden">{t.admin.products.onlyHidden}</option>
              <option value="missing_en">{t.admin.products.missingEnglishFilter}</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ProductSortOption)}
              className="h-10 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7]"
            >
              <option value="default">{t.admin.products.sortDefault}</option>
              <option value="price_asc">{t.admin.products.sortPriceAsc}</option>
              <option value="price_desc">{t.admin.products.sortPriceDesc}</option>
              <option value="discount">{t.storefront.sortDiscount}</option>
              <option value="newest">{t.admin.products.sortNewest}</option>
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="export-products-csv-btn"
              disabled={filteredProducts.length === 0}
              onClick={() => {
                const csv = exportProductsCsv(filteredProducts, categories, lang);
                const stamp = new Date().toISOString().slice(0, 10);
                downloadCsvFile(`alsafa-products-${stamp}.csv`, csv);
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#1C222B] text-xs font-bold flex items-center justify-center gap-1.5 hover:border-[#F97316] disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
            >
              <Download className="w-4 h-4 text-[#F97316]" />
              <span>{t.admin.products.exportCsvBtn}</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t.admin.products.addNewBtn}</span>
            </button>
          </div>
        </div>

        {/* Bulk Actions Bar */}
        {selectedIds.size > 0 && (
          <div className="p-3 rounded-xl bg-[#F97316]/10 border border-[#F97316]/30 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#F97316]">
              <span>{interpolate(t.common.selectedCount, { count: selectedIds.size })}</span>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="underline text-[#687078] dark:text-[#9CA3AF] cursor-pointer"
              >
                {t.common.clearSelection}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={bulkWorking}
                onClick={() => handleBulkAction({ type: 'visibility', isActive: true })}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 text-xs font-semibold cursor-pointer"
              >
                {t.admin.products.bulkSetVisible}
              </button>
              <button
                type="button"
                disabled={bulkWorking}
                onClick={() => handleBulkAction({ type: 'visibility', isActive: false })}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 text-xs font-semibold cursor-pointer"
              >
                {t.admin.products.bulkSetHidden}
              </button>
              <button
                type="button"
                disabled={bulkWorking}
                onClick={() => handleBulkAction({ type: 'availability', isAvailable: true })}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 text-xs font-semibold cursor-pointer"
              >
                {t.admin.products.bulkSetAvailable}
              </button>
              <button
                type="button"
                disabled={bulkWorking}
                onClick={() => handleBulkAction({ type: 'availability', isAvailable: false })}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 text-xs font-semibold cursor-pointer"
              >
                {t.admin.products.bulkSetUnavailable}
              </button>

              <div className="flex items-center gap-1 bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 rounded-lg px-2 py-1">
                <input
                  type="number"
                  min="0"
                  max="95"
                  value={bulkDiscountInput}
                  onChange={(e) => setBulkDiscountInput(e.target.value)}
                  className="w-12 text-xs font-tabular bg-transparent focus:outline-none text-center"
                />
                <button
                  type="button"
                  disabled={bulkWorking}
                  onClick={() =>
                    handleBulkAction({
                      type: 'discount_percent',
                      percent: Number(bulkDiscountInput) || 0,
                    })
                  }
                  className="text-xs font-bold text-[#F97316] cursor-pointer"
                >
                  {t.admin.products.bulkApplyDiscountBtn}
                </button>
              </div>

              <button
                type="button"
                disabled={bulkWorking}
                onClick={() => setConfirmBulkDelete(true)}
                className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
              >
                {t.admin.products.bulkDeleteBtn}
              </button>
            </div>
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#687078] dark:text-[#9CA3AF]">
            {t.admin.products.emptyList}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs text-[#687078] dark:text-[#9CA3AF]">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={
                    paginatedProducts.length > 0 &&
                    paginatedProducts.every((p) => selectedIds.has(p.id))
                  }
                  onChange={toggleSelectAllOnPage}
                  className="w-4 h-4 accent-[#F97316]"
                />
                <span>{t.common.all}</span>
              </label>
              <span className="font-tabular">
                {interpolate(t.storefront.showingCount, { count: filteredProducts.length })}
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {paginatedProducts.map((product) => {
                const displayName = getLocalizedProductName(product, lang);
                const missingEn = hasMissingEnglishTranslation(product);
                const draft = priceDrafts[product.id] ?? {
                  price: String(product.price),
                  salePrice: product.salePrice ? String(product.salePrice) : '',
                };
                const isDirty =
                  draft.price !== String(product.price) ||
                  draft.salePrice !== (product.salePrice ? String(product.salePrice) : '');
                const feedback = inlineFeedback[product.id];
                const isSelected = selectedIds.has(product.id);

                return (
                  <div
                    key={product.id}
                    className={`border rounded-2xl p-3.5 sm:p-4 space-y-3 transition-colors ${
                      isSelected
                        ? 'border-[#F97316] bg-[#F97316]/5'
                        : 'border-[#E2E5E0] dark:border-white/10 bg-[#F6F7F4]/60 dark:bg-[#1C222B]/70'
                    }`}
                  >
                    <div className="flex gap-3 items-start">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(product.id)}
                        aria-label={displayName}
                        className="mt-1 w-4 h-4 accent-[#F97316] shrink-0 cursor-pointer"
                      />
                      <div className="w-20 h-20 rounded-xl overflow-hidden bg-white dark:bg-[#14181E] shrink-0">
                        <SmartImage
                          src={product.imageUrl}
                          alt={displayName}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="font-display font-bold text-sm truncate">{displayName}</h4>
                            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5 truncate">
                              {categoryMap.get(product.categoryId) || '—'} ·{' '}
                              {translateUnit(product.unit, lang)}
                              {product.sku ? ` · ${product.sku}` : ''}
                              {product.packageSize ? ` · ${product.packageSize}` : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {product.isDemo && (
                              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200 bg-amber-500/15 px-1.5 py-0.5 rounded">
                                {t.common.demoBadge}
                              </span>
                            )}
                            {missingEn && (
                              <span className="text-[11px] font-semibold text-orange-800 dark:text-orange-200 bg-orange-500/15 px-1.5 py-0.5 rounded">
                                {t.common.missingEnBadge}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-1.5 flex items-baseline gap-2">
                          <span className="font-bold text-sm font-tabular text-[#F97316]">
                            {formatCurrency(getEffectivePrice(product), lang)}
                          </span>
                          {product.salePrice && product.salePrice < product.price && (
                            <span className="text-xs text-[#687078] dark:text-[#9CA3AF] line-through font-tabular">
                              {formatCurrency(product.price, lang)}
                            </span>
                          )}
                          {product.trackStock && typeof product.stockQuantity === 'number' && (
                            <span className="text-[11px] font-tabular text-[#687078] dark:text-[#9CA3AF]">
                              · {interpolate(t.productModal.stockRemaining, { count: product.stockQuantity })}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Inline Quick Price Editor */}
                    <div className="pt-2.5 border-t border-[#E2E5E0] dark:border-white/10 flex flex-wrap items-end gap-2">
                      <div className="w-24">
                        <label className="block text-[11px] font-semibold text-[#687078] dark:text-[#9CA3AF] mb-1">
                          {t.admin.products.priceLabel}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          aria-label={`${t.admin.products.priceLabel} - ${displayName}`}
                          value={draft.price}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [product.id]: { ...draft, price: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 text-xs font-tabular"
                        />
                      </div>

                      <div className="w-24">
                        <label className="block text-[11px] font-semibold text-[#687078] dark:text-[#9CA3AF] mb-1">
                          {t.admin.products.salePriceLabel}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          placeholder="—"
                          aria-label={`${t.admin.products.salePriceLabel} - ${displayName}`}
                          value={draft.salePrice}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [product.id]: { ...draft, salePrice: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#14181E] border border-[#D5D9D2] dark:border-white/15 text-xs font-tabular"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={!isDirty || inlineSavingId === product.id}
                        onClick={() => handleInlinePriceSave(product)}
                        className="h-9 px-3 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer transition-opacity"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t.admin.products.quickSaveBtn}</span>
                      </button>

                      {feedback && (
                        <span
                          className={`text-xs font-semibold ${
                            feedback.type === 'ok'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {feedback.text}
                        </span>
                      )}
                    </div>

                    {/* Quick Flag Toggles + Edit/Delete */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E5E0] dark:border-white/10">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleInlineFlagToggle(product, { isActive: !product.isActive })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                            product.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-neutral-500/10 text-[#687078] dark:text-[#9CA3AF] border-neutral-500/20'
                          }`}
                        >
                          {product.isActive ? (
                            <Eye className="w-3 h-3" />
                          ) : (
                            <EyeOff className="w-3 h-3" />
                          )}
                          <span>{product.isActive ? t.common.visible : t.common.hidden}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleInlineFlagToggle(product, { isAvailable: !product.isAvailable })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                            product.isAvailable
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                          }`}
                        >
                          {product.isAvailable ? t.common.available : t.common.unavailable}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleInlineFlagToggle(product, { isFeatured: !product.isFeatured })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                            product.isFeatured
                              ? 'bg-[#F97316]/15 text-[#F97316] border-[#F97316]/40'
                              : 'bg-white dark:bg-[#14181E] text-[#687078] dark:text-[#9CA3AF] border-[#D5D9D2] dark:border-white/10'
                          }`}
                        >
                          <Star className="w-3 h-3" />
                          <span>{t.common.featured}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          aria-label={`${t.common.edit} ${displayName}`}
                          className="p-2 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] hover:opacity-85 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(product)}
                          aria-label={`${t.common.delete} ${displayName}`}
                          className="p-2 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-3 border-t border-[#E2E5E0] dark:border-white/10 text-xs">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <PrevIcon className="w-3.5 h-3.5" />
                  <span>{t.common.previous}</span>
                </button>
                <span className="font-tabular text-[#687078] dark:text-[#9CA3AF]">
                  {interpolate(t.common.pageOf, { page: safePage, total: totalPages })}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>{t.common.next}</span>
                  <NextIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Create / Edit Full Product Modal */}
      {(isCreating || editingProduct) && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 w-full sm:max-w-3xl sm:rounded-2xl max-h-[94vh] overflow-y-auto p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E5E0] dark:border-white/10 mb-4">
              <h3 className="font-display font-bold text-lg">
                {editingProduct ? t.admin.products.editModalTitle : t.admin.products.createModalTitle}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-700 dark:text-red-200 text-xs">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.nameArLabel}
                  </label>
                  <input
                    type="text"
                    required
                    dir="rtl"
                    value={formState.nameAr}
                    onChange={(e) => setFormState((s) => ({ ...s, nameAr: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.nameEnLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formState.nameEn}
                    onChange={(e) => setFormState((s) => ({ ...s, nameEn: e.target.value }))}
                    className={`${INPUT_CLASS} text-left`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.skuLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formState.sku}
                    onChange={(e) => setFormState((s) => ({ ...s, sku: e.target.value }))}
                    placeholder="VEG-101"
                    className={`${INPUT_CLASS} font-mono-num text-left`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.packageSizeLabel}
                  </label>
                  <input
                    type="text"
                    value={formState.packageSize}
                    onChange={(e) => setFormState((s) => ({ ...s, packageSize: e.target.value }))}
                    placeholder="1 kg / 500g / 1L"
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.descArLabel}
                  </label>
                  <textarea
                    rows={2}
                    dir="rtl"
                    value={formState.descriptionAr}
                    onChange={(e) => setFormState((s) => ({ ...s, descriptionAr: e.target.value }))}
                    className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.descEnLabel}
                  </label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={formState.descriptionEn}
                    onChange={(e) => setFormState((s) => ({ ...s, descriptionEn: e.target.value }))}
                    className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-left"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.categoryLabel}
                  </label>
                  <select
                    value={formState.categoryId}
                    onChange={(e) => setFormState((s) => ({ ...s, categoryId: e.target.value }))}
                    className={INPUT_CLASS}
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {getLocalizedCategoryName(cat, lang)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.unitLabel}
                  </label>
                  <select
                    value={formState.unit}
                    onChange={(e) => setFormState((s) => ({ ...s, unit: e.target.value }))}
                    className={INPUT_CLASS}
                  >
                    {PRODUCT_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {translateUnit(u, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.priceLabel} *
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={formState.price}
                    onChange={(e) => {
                      const nextPrice = e.target.value;
                      setFormState((s) => {
                        const pNum = Number(nextPrice);
                        const dVal = Number(s.discountValue);
                        let nextSale = s.salePrice;
                        if (s.discountType === 'percentage' && pNum > 0 && dVal > 0 && dVal <= 95) {
                          const calc = Math.round(pNum * (1 - dVal / 100) * 100) / 100;
                          nextSale = calc > 0 && calc < pNum ? String(calc) : '';
                        } else if (s.discountType === 'fixed' && pNum > 0 && dVal > 0 && dVal < pNum) {
                          const calc = Math.round((pNum - dVal) * 100) / 100;
                          nextSale = calc > 0 && calc < pNum ? String(calc) : '';
                        }
                        return { ...s, price: nextPrice, salePrice: nextSale };
                      });
                    }}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.salePriceLabel}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={formState.salePrice}
                    onChange={(e) =>
                      setFormState((s) => ({
                        ...s,
                        salePrice: e.target.value,
                        discountType: 'none',
                        discountValue: '',
                      }))
                    }
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.stockQtyLabel}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formState.stockQuantity}
                    onChange={(e) => setFormState((s) => ({ ...s, stockQuantity: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.products.sortOrderLabel}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formState.sortOrder}
                    onChange={(e) => setFormState((s) => ({ ...s, sortOrder: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10">
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {t.admin.products.discountTypeLabel}
                  </label>
                  <select
                    value={formState.discountType}
                    onChange={(e) => {
                      const nextType = e.target.value as DiscountType;
                      setFormState((s) => {
                        if (nextType === 'none') {
                          return { ...s, discountType: 'none', discountValue: '', salePrice: '' };
                        }
                        const pNum = Number(s.price);
                        const dVal = Number(s.discountValue);
                        let nextSale = '';
                        if (nextType === 'percentage' && pNum > 0 && dVal > 0 && dVal <= 95) {
                          const calc = Math.round(pNum * (1 - dVal / 100) * 100) / 100;
                          nextSale = calc > 0 && calc < pNum ? String(calc) : '';
                        } else if (nextType === 'fixed' && pNum > 0 && dVal > 0 && dVal < pNum) {
                          const calc = Math.round((pNum - dVal) * 100) / 100;
                          nextSale = calc > 0 && calc < pNum ? String(calc) : '';
                        }
                        return { ...s, discountType: nextType, salePrice: nextSale };
                      });
                    }}
                    className={INPUT_CLASS}
                  >
                    <option value="none">{t.admin.products.discountTypeNone}</option>
                    <option value="percentage">{t.admin.products.discountTypePercent}</option>
                    <option value="fixed">{t.admin.products.discountTypeFixed}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {t.admin.products.discountValueLabel}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    disabled={formState.discountType === 'none'}
                    value={formState.discountValue}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setFormState((s) => {
                        const pNum = Number(s.price);
                        const dVal = Number(nextVal);
                        let nextSale = '';
                        if (s.discountType === 'percentage' && pNum > 0 && dVal > 0 && dVal <= 95) {
                          const calc = Math.round(pNum * (1 - dVal / 100) * 100) / 100;
                          nextSale = calc > 0 && calc < pNum ? String(calc) : '';
                        } else if (s.discountType === 'fixed' && pNum > 0 && dVal > 0 && dVal < pNum) {
                          const calc = Math.round((pNum - dVal) * 100) / 100;
                          nextSale = calc > 0 && calc < pNum ? String(calc) : '';
                        }
                        return { ...s, discountValue: nextVal, salePrice: nextSale };
                      });
                    }}
                    className={`${INPUT_CLASS} font-tabular disabled:opacity-50`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {t.admin.products.discountStartLabel}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={formState.discountStartAt}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, discountStartAt: e.target.value }))
                    }
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">
                    {t.admin.products.discountEndLabel}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={formState.discountEndAt}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, discountEndAt: e.target.value }))
                    }
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <ImageUploadField
                label={t.admin.products.imageLabel}
                value={formState.imageUrl}
                storagePath={formState.imagePath}
                folder="products"
                entityId={editingProduct?.id || 'product'}
                presets={imagePresets}
                onChange={(url, path) =>
                  setFormState((s) => ({ ...s, imageUrl: url, imagePath: path ?? '' }))
                }
              />

              {/* Additional Gallery Images Manager */}
              <div className="space-y-2.5 p-3.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">
                    {t.admin.products.galleryTitle} ({formState.galleryImages.length}/8)
                  </span>
                  <label
                    className={`h-8 px-3 rounded-lg bg-[#F97316] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                      uploadingGallery || formState.galleryImages.length >= 8
                        ? 'opacity-50 pointer-events-none'
                        : ''
                    }`}
                  >
                    {uploadingGallery ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{t.storage.uploadBtn}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/jpg,image/png,image/webp"
                      onChange={handleGalleryUpload}
                      disabled={uploadingGallery || formState.galleryImages.length >= 8}
                      className="hidden"
                    />
                  </label>
                </div>

                {formState.galleryImages.length > 0 && (
                  <div className="flex flex-wrap gap-2.5">
                    {formState.galleryImages.map((img, idx) => (
                      <div
                        key={`${img.url}-${idx}`}
                        className="w-20 rounded-xl overflow-hidden border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] p-1 space-y-1"
                      >
                        <div className="w-full h-14 rounded-lg overflow-hidden">
                          <SmartImage
                            src={img.url}
                            alt={`gallery-${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px]">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveGalleryItem(idx, -1)}
                            className="px-1 disabled:opacity-30 cursor-pointer"
                          >
                            ◀
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveGalleryItem(idx)}
                            className="text-red-500 font-bold px-1 cursor-pointer"
                          >
                            ✕
                          </button>
                          <button
                            type="button"
                            disabled={idx === formState.galleryImages.length - 1}
                            onClick={() => handleMoveGalleryItem(idx, 1)}
                            className="px-1 disabled:opacity-30 cursor-pointer"
                          >
                            ▶
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    dir={galleryUrlInput ? 'ltr' : dir}
                    value={galleryUrlInput}
                    onChange={(e) => setGalleryUrlInput(e.target.value)}
                    placeholder={t.admin.products.galleryAddPlaceholder}
                    className={`flex-1 text-xs ${galleryUrlInput ? 'text-left' : 'text-start'} ${INPUT_CLASS}`}
                  />
                  <button
                    type="button"
                    onClick={handleAddGalleryUrl}
                    disabled={!galleryUrlInput.trim() || formState.galleryImages.length >= 8}
                    className="h-10 px-3 rounded-xl border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] text-xs font-bold disabled:opacity-45 cursor-pointer"
                  >
                    {t.admin.products.galleryAddBtn}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
                {(
                  [
                    { key: 'isActive', label: t.admin.products.flags.isActive },
                    { key: 'isAvailable', label: t.admin.products.flags.isAvailable },
                    { key: 'isFeatured', label: t.admin.products.flags.isFeatured },
                    { key: 'isPopular', label: t.admin.products.flags.isPopular },
                    { key: 'isNew', label: t.admin.products.flags.isNew },
                    { key: 'trackStock', label: t.admin.products.trackStockLabel },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center gap-2 p-2.5 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-semibold cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(formState[opt.key])}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, [opt.key]: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#F97316]"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E2E5E0] dark:border-white/10">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2.5 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold disabled:opacity-60 cursor-pointer"
                >
                  {saving ? t.common.saving : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg">{t.admin.products.deleteTitle}</h3>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF]">
              {interpolate(t.admin.products.deleteBody, {
                name: getLocalizedProductName(confirmDelete, lang),
              })}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDelete}
                className="px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer"
              >
                {t.admin.products.confirmDeleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {confirmBulkDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg">{t.admin.products.bulkDeleteBtn}</h3>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF]">
              {interpolate(t.common.selectedCount, { count: selectedIds.size })}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(false)}
                className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={bulkWorking}
                onClick={handleBulkDelete}
                className="px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer"
              >
                {t.common.confirmDelete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
