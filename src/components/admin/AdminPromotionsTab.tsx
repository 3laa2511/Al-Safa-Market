import React, { useMemo, useState } from 'react';
import { CalendarClock, Info, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import { DEMO_PROMOTIONS, GENERATED_IMAGES } from '../../constants/defaults';
import { usePreferences } from '../../contexts/PreferencesContext';
import { interpolate } from '../../i18n/translations';
import {
  createPromotion,
  deletePromotion,
  updatePromotion,
} from '../../firebase/firestoreService';
import { EXTENDED_FIRESTORE_SCHEMA_ENABLED } from '../../firebase/functionsService';
import { deleteStorageObjectByPath } from '../../firebase/storageService';
import type { Product, Promotion, PromotionStatus } from '../../types/market';
import {
  getLocalizedProductName,
  getLocalizedText,
  getPromotionStatus,
  validatePromotionInput,
} from '../../utils/marketLogic';
import { SmartImage } from '../SmartImage';
import { ImageUploadField } from './ImageUploadField';

interface AdminPromotionsTabProps {
  promotions: Promotion[];
  products: Product[];
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

function toLocalDateTimeInput(isoStr?: string): string {
  const dt = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function fromLocalDateTimeInput(val: string): string {
  if (!val) return new Date().toISOString();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

const STATUS_BADGE: Record<PromotionStatus, string> = {
  active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30',
  scheduled: 'bg-blue-500/15 text-blue-600 dark:text-blue-300 border border-blue-500/30',
  expired: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300 border border-neutral-500/30',
  draft: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
};

export const AdminPromotionsTab: React.FC<AdminPromotionsTabProps> = ({
  promotions,
  products,
  onNotify,
}) => {
  const { lang, t } = usePreferences();
  const [statusFilter, setStatusFilter] = useState<'all' | PromotionStatus>('all');
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Promotion | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const displayedList = useMemo(() => {
    const base = promotions.length > 0 ? promotions : DEMO_PROMOTIONS;
    return base.filter((promo) => {
      if (statusFilter === 'all') return true;
      return getPromotionStatus(promo) === statusFilter;
    });
  }, [promotions, statusFilter]);

  const [form, setForm] = useState({
    titleAr: '',
    titleEn: '',
    descriptionAr: '',
    descriptionEn: '',
    badgeAr: '',
    badgeEn: '',
    imageUrl: GENERATED_IMAGES.produce as string,
    imagePath: '',
    discountType: 'percentage' as 'percentage' | 'fixed',
    discountValue: '15',
    startAt: toLocalDateTimeInput(new Date().toISOString()),
    endAt: toLocalDateTimeInput(new Date(Date.now() + 7 * 86400000).toISOString()),
    productIds: [] as string[],
    isActive: true,
    sortOrder: '1',
  });

  const openCreate = () => {
    setFormError(null);
    setEditing(null);
    setCreating(true);
    setForm({
      titleAr: '',
      titleEn: '',
      descriptionAr: '',
      descriptionEn: '',
      badgeAr: 'عرض خاص',
      badgeEn: 'Special Offer',
      imageUrl: GENERATED_IMAGES.produce,
      imagePath: '',
      discountType: 'percentage',
      discountValue: '15',
      startAt: toLocalDateTimeInput(new Date().toISOString()),
      endAt: toLocalDateTimeInput(new Date(Date.now() + 7 * 86400000).toISOString()),
      productIds: [],
      isActive: true,
      sortOrder: String(promotions.length + 1),
    });
  };

  const openEdit = (promo: Promotion) => {
    setFormError(null);
    setCreating(false);
    setEditing(promo);
    setForm({
      titleAr: promo.titleAr,
      titleEn: promo.titleEn,
      descriptionAr: promo.descriptionAr,
      descriptionEn: promo.descriptionEn,
      badgeAr: promo.badgeAr,
      badgeEn: promo.badgeEn,
      imageUrl: promo.imageUrl,
      imagePath: promo.imagePath ?? '',
      discountType: promo.discountType,
      discountValue: String(promo.discountValue),
      startAt: toLocalDateTimeInput(promo.startAt),
      endAt: toLocalDateTimeInput(promo.endAt),
      productIds: Array.isArray(promo.productIds) ? promo.productIds : [],
      isActive: promo.isActive,
      sortOrder: String(promo.sortOrder),
    });
  };

  const toggleProductId = (id: string) => {
    setForm((prev) => ({
      ...prev,
      productIds: prev.productIds.includes(id)
        ? prev.productIds.filter((item) => item !== id)
        : [...prev.productIds, id],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
      setFormError(t.admin.starterTierNoticeBody);
      return;
    }

    const startIso = fromLocalDateTimeInput(form.startAt);
    const endIso = fromLocalDateTimeInput(form.endAt);
    const discountValue = Number(form.discountValue);

    const check = validatePromotionInput(
      {
        titleAr: form.titleAr,
        discountType: form.discountType,
        discountValue,
        startAt: startIso,
        endAt: endIso,
      },
      lang
    );

    if (!check.valid) {
      setFormError(check.error || t.admin.actionErrorGeneric);
      return;
    }

    setSaving(true);
    try {
      const payload: Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'> = {
        titleAr: form.titleAr.trim(),
        titleEn: form.titleEn.trim(),
        descriptionAr: form.descriptionAr.trim(),
        descriptionEn: form.descriptionEn.trim(),
        badgeAr: form.badgeAr.trim(),
        badgeEn: form.badgeEn.trim(),
        imageUrl: form.imageUrl.trim() || GENERATED_IMAGES.produce,
        imagePath: form.imagePath.trim(),
        discountType: form.discountType,
        discountValue,
        productIds: form.productIds,
        startAt: startIso,
        endAt: endIso,
        isActive: form.isActive,
        sortOrder: Number(form.sortOrder) || 1,
      };

      if (editing) {
        const prevPath = editing.imagePath?.trim() || '';
        const nextPath = form.imagePath.trim();
        await updatePromotion(editing.id, payload);
        if (prevPath && prevPath !== nextPath) {
          void deleteStorageObjectByPath(prevPath);
        }
      } else {
        await createPromotion(payload);
      }
      onNotify('ok', t.admin.promotions.savedMsg);
      setCreating(false);
      setEditing(null);
    } catch {
      setFormError(t.errors.generic);
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    if (!EXTENDED_FIRESTORE_SCHEMA_ENABLED) {
      onNotify('err', t.admin.starterTierNoticeBody);
      setConfirmDelete(null);
      return;
    }
    setSaving(true);
    try {
      const storagePath = confirmDelete.imagePath;
      await deletePromotion(confirmDelete.id);
      if (storagePath) {
        void deleteStorageObjectByPath(storagePath);
      }
      onNotify('ok', t.admin.promotions.deletedMsg);
      setConfirmDelete(null);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const presets = [
    { label: lang === 'en' ? 'Produce' : 'خضروات', url: GENERATED_IMAGES.produce },
    { label: lang === 'en' ? 'Pantry' : 'بقالة', url: GENERATED_IMAGES.pantry },
    { label: lang === 'en' ? 'Dairy' : 'ألبان', url: GENERATED_IMAGES.dairyBakery },
    { label: lang === 'en' ? 'Beverages' : 'مشروبات', url: GENERATED_IMAGES.beverages },
    { label: lang === 'en' ? 'Meat' : 'لحوم', url: GENERATED_IMAGES.meat },
  ];

  const statusLabels: Record<PromotionStatus, string> = {
    active: t.admin.promotions.statusActive,
    scheduled: t.admin.promotions.statusScheduled,
    expired: t.admin.promotions.statusExpired,
    draft: t.admin.promotions.statusDraft,
  };

  return (
    <div className="space-y-5">
      {!EXTENDED_FIRESTORE_SCHEMA_ENABLED && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-3">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <div>
            <strong className="block font-bold mb-0.5">{t.admin.starterTierNoticeTitle}</strong>
            <p className="leading-relaxed opacity-90">{t.admin.starterTierNoticeBody}</p>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base">
              {t.admin.promotions.heading} ({displayedList.length})
            </h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
              {t.admin.promotions.subheading}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t.admin.promotions.addBtn}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: t.admin.promotions.statusAll },
              { id: 'active', label: t.admin.promotions.statusActive },
              { id: 'scheduled', label: t.admin.promotions.statusScheduled },
              { id: 'expired', label: t.admin.promotions.statusExpired },
              { id: 'draft', label: t.admin.promotions.statusDraft },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? 'bg-[#F97316] text-white'
                  : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {displayedList.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#687078] dark:text-[#9CA3AF]">
            {t.admin.promotions.emptyList}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {displayedList.map((promo) => {
              const st = getPromotionStatus(promo);
              const title = getLocalizedText(lang, promo.titleAr, promo.titleEn);
              const badge = getLocalizedText(lang, promo.badgeAr, promo.badgeEn);

              return (
                <div
                  key={promo.id}
                  className="border border-[#E2E5E0] dark:border-white/10 bg-[#F6F7F4]/60 dark:bg-[#1C222B]/80 rounded-2xl p-4 flex gap-3.5 items-start"
                >
                  <div className="w-20 h-20 rounded-xl overflow-hidden bg-white dark:bg-[#14181E] shrink-0">
                    <SmartImage
                      src={promo.imageUrl}
                      alt={title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-display font-bold text-sm truncate">{title}</h4>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0 ${STATUS_BADGE[st]}`}
                      >
                        {statusLabels[st]}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#687078] dark:text-[#9CA3AF]">
                      <span className="inline-flex items-center gap-1 font-bold text-[#F97316]">
                        <Tag className="w-3 h-3" />
                        {promo.discountType === 'percentage'
                          ? `${promo.discountValue}%`
                          : `${promo.discountValue} ${t.common.currency}`}
                      </span>
                      {badge && <span>· {badge}</span>}
                      <span>
                        · {promo.productIds?.length ?? 0}{' '}
                        {lang === 'en' ? 'products' : 'منتج'}
                      </span>
                    </div>

                    <p className="text-[11px] text-[#687078] dark:text-[#9CA3AF] flex items-center gap-1 font-tabular">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {new Date(promo.startAt).toLocaleDateString(
                          lang === 'en' ? 'en-EG' : 'ar-EG'
                        )}{' '}
                        →{' '}
                        {new Date(promo.endAt).toLocaleDateString(
                          lang === 'en' ? 'en-EG' : 'ar-EG'
                        )}
                      </span>
                    </p>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEdit(promo)}
                        className="px-2.5 py-1 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{t.common.edit}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(promo)}
                        className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t.common.delete}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {(creating || editing) && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 w-full sm:max-w-2xl sm:rounded-2xl max-h-[94vh] overflow-y-auto p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E5E0] dark:border-white/10 mb-4">
              <h3 className="font-display font-bold text-lg">
                {editing ? t.admin.promotions.editTitle : t.admin.promotions.createTitle}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setEditing(null);
                }}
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
                    {t.admin.promotions.titleArLabel}
                  </label>
                  <input
                    type="text"
                    required
                    dir="rtl"
                    value={form.titleAr}
                    onChange={(e) => setForm((s) => ({ ...s, titleAr: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.titleEnLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.titleEn}
                    onChange={(e) => setForm((s) => ({ ...s, titleEn: e.target.value }))}
                    className={`${INPUT_CLASS} text-left`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.badgeArLabel}
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={form.badgeAr}
                    onChange={(e) => setForm((s) => ({ ...s, badgeAr: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.badgeEnLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.badgeEn}
                    onChange={(e) => setForm((s) => ({ ...s, badgeEn: e.target.value }))}
                    className={`${INPUT_CLASS} text-left`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.descArLabel}
                  </label>
                  <textarea
                    rows={2}
                    dir="rtl"
                    value={form.descriptionAr}
                    onChange={(e) => setForm((s) => ({ ...s, descriptionAr: e.target.value }))}
                    className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.descEnLabel}
                  </label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    value={form.descriptionEn}
                    onChange={(e) => setForm((s) => ({ ...s, descriptionEn: e.target.value }))}
                    className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-left"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.discountTypeLabel}
                  </label>
                  <select
                    value={form.discountType}
                    onChange={(e) =>
                      setForm((s) => ({
                        ...s,
                        discountType: e.target.value as 'percentage' | 'fixed',
                      }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="percentage">{t.admin.products.discountTypePercent}</option>
                    <option value="fixed">{t.admin.products.discountTypeFixed}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.discountValueLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    required
                    value={form.discountValue}
                    onChange={(e) => setForm((s) => ({ ...s, discountValue: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.startAtLabel}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    required
                    value={form.startAt}
                    onChange={(e) => setForm((s) => ({ ...s, startAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.promotions.endAtLabel}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    required
                    value={form.endAt}
                    onChange={(e) => setForm((s) => ({ ...s, endAt: e.target.value }))}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <ImageUploadField
                label={t.admin.products.imageLabel}
                value={form.imageUrl}
                storagePath={form.imagePath}
                folder="promotions"
                entityId={editing?.id || 'promo'}
                presets={presets}
                onChange={(url, path) =>
                  setForm((s) => ({ ...s, imageUrl: url, imagePath: path ?? '' }))
                }
              />

              <div className="space-y-2">
                <label className="block text-xs font-bold">
                  {t.admin.promotions.productsPickerLabel} ({form.productIds.length})
                </label>
                <div className="max-h-40 overflow-y-auto p-2.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 flex flex-wrap gap-1.5">
                  {products.map((prod) => {
                    const selected = form.productIds.includes(prod.id);
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => toggleProductId(prod.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#F97316] text-white border-[#F97316]'
                            : 'bg-white dark:bg-[#14181E] text-[#687078] dark:text-[#9CA3AF] border-[#D5D9D2] dark:border-white/10'
                        }`}
                      >
                        {getLocalizedProductName(prod, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))}
                  className="w-4 h-4 accent-[#F97316]"
                />
                <span>{t.admin.promotions.activeToggleLabel}</span>
              </label>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#E2E5E0] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setEditing(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
                >
                  {saving ? t.common.saving : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg">
              {t.admin.promotions.confirmDeleteTitle}
            </h3>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF]">
              {interpolate(t.admin.promotions.confirmDeleteBody, {
                name: getLocalizedText(lang, confirmDelete.titleAr, confirmDelete.titleEn),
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
                onClick={handleDelete}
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
