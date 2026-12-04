import React, { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { GENERATED_IMAGES } from '../../constants/defaults';
import { usePreferences } from '../../contexts/PreferencesContext';
import { interpolate } from '../../i18n/translations';
import type { Category, Product } from '../../types/market';
import {
  getLocalizedCategoryName,
  hasMissingEnglishTranslation,
} from '../../utils/marketLogic';
import { createCategory, deleteCategory, updateCategory } from '../../services/storeService';
import { deleteStorageObjectByPath } from '../../services/storageService';
import { SmartImage } from '../SmartImage';
import { ImageUploadField } from './ImageUploadField';

interface AdminCategoriesTabProps {
  categories: Category[];
  products: Product[];
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

export const AdminCategoriesTab: React.FC<AdminCategoriesTabProps> = ({
  categories,
  products,
  onNotify,
}) => {
  const { lang, t } = usePreferences();
  const [editing, setEditing] = useState<Category | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ cat: Category; count: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    nameAr: '',
    nameEn: '',
    imageUrl: GENERATED_IMAGES.produce as string,
    imagePath: '',
    isActive: true,
    sortOrder: '1',
  });

  const presets = [
    { label: lang === 'en' ? 'Produce' : 'خضروات وفواكه', url: GENERATED_IMAGES.produce },
    { label: lang === 'en' ? 'Dairy & Bakery' : 'ألبان ومخبوزات', url: GENERATED_IMAGES.dairyBakery },
    { label: lang === 'en' ? 'Pantry' : 'بقالة وزيوت', url: GENERATED_IMAGES.pantry },
    { label: lang === 'en' ? 'Beverages' : 'مشروبات وعصائر', url: GENERATED_IMAGES.beverages },
    { label: lang === 'en' ? 'Meat & Poultry' : 'لحوم ودواجن', url: GENERATED_IMAGES.meat },
  ];

  const openCreate = () => {
    setError(null);
    setEditing(null);
    setCreating(true);
    setForm({
      nameAr: '',
      nameEn: '',
      imageUrl: GENERATED_IMAGES.produce,
      imagePath: '',
      isActive: true,
      sortOrder: String(categories.length + 1),
    });
  };

  const openEdit = (cat: Category) => {
    setError(null);
    setCreating(false);
    setEditing(cat);
    setForm({
      nameAr: cat.nameAr ?? cat.name,
      nameEn: cat.nameEn ?? '',
      imageUrl: cat.imageUrl,
      imagePath: cat.imagePath ?? '',
      isActive: cat.isActive,
      sortOrder: String(cat.sortOrder),
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nameAr.trim()) {
      setError(t.admin.categories.nameArLabel);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.nameAr.trim(),
        nameAr: form.nameAr.trim(),
        nameEn: form.nameEn.trim(),
        imageUrl: form.imageUrl.trim() || GENERATED_IMAGES.produce,
        imagePath: form.imagePath.trim(),
        isActive: form.isActive,
        sortOrder: Number(form.sortOrder) || 0,
      };
      if (editing) {
        const prevPath = editing.imagePath?.trim() || '';
        const nextPath = form.imagePath.trim();
        await updateCategory(editing.id, payload);
        if (prevPath && prevPath !== nextPath) {
          void deleteStorageObjectByPath(prevPath);
        }
      } else {
        await createCategory(payload);
      }
      onNotify('ok', t.admin.categories.savedMsg);
      setCreating(false);
      setEditing(null);
    } catch {
      setError(t.errors.generic);
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleAttemptDelete = (cat: Category) => {
    const count = products.filter((p) => p.categoryId === cat.id).length;
    setConfirmDelete({ cat, count });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete || confirmDelete.count > 0) return;
    setSaving(true);
    try {
      await deleteCategory(confirmDelete.cat.id);
      if (confirmDelete.cat.imagePath) {
        void deleteStorageObjectByPath(confirmDelete.cat.imagePath);
      }
      onNotify('ok', t.admin.categories.deletedMsg);
      setConfirmDelete(null);
    } catch (err) {
      const msg = err instanceof Error && err.message.includes('CATEGORY_HAS_PRODUCTS')
        ? t.admin.categories.blockedDeleteTitle
        : t.admin.actionErrorGeneric;
      onNotify('err', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="font-display font-bold text-base">
              {t.admin.categories.heading} ({categories.length})
            </h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
              {t.admin.categories.subheading}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.admin.categories.addBtn}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat) => {
            const count = products.filter((p) => p.categoryId === cat.id).length;
            const displayName = getLocalizedCategoryName(cat, lang);
            const missingEn = hasMissingEnglishTranslation(cat);

            return (
              <div
                key={cat.id}
                className="border border-[#E2E5E0] dark:border-white/10 bg-[#F6F7F4]/60 dark:bg-[#1C222B]/80 rounded-xl p-3.5 flex items-center gap-3.5"
              >
                <div className="w-16 h-16 rounded-full overflow-hidden bg-white dark:bg-[#14181E] border-2 border-[#F97316]/30 shrink-0">
                  <SmartImage
                    src={cat.imageUrl}
                    alt={displayName}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h4 className="font-display font-bold text-sm truncate">{displayName}</h4>
                    {missingEn && (
                      <span className="text-[10px] font-semibold text-orange-800 dark:text-orange-200 bg-orange-500/15 px-1.5 py-0.5 rounded shrink-0">
                        !EN
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#687078] dark:text-[#9CA3AF] font-tabular mt-0.5">
                    {interpolate(t.admin.categories.productsCount, { count })} ·{' '}
                    {t.admin.categories.sortLabel} {cat.sortOrder} ·{' '}
                    {cat.isActive ? t.common.visible : t.common.hidden}
                  </p>
                  <div className="flex items-center gap-1.5 mt-2">
                    <button
                      type="button"
                      onClick={() => openEdit(cat)}
                      aria-label={`${t.common.edit} ${displayName}`}
                      className="px-2.5 py-1 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] text-xs font-semibold flex items-center gap-1 hover:opacity-85 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{t.common.edit}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAttemptDelete(cat)}
                      aria-label={`${t.common.delete} ${displayName}`}
                      className="px-2.5 py-1 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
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
      </div>

      {(creating || editing) && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 max-w-lg w-full max-h-[94vh] overflow-y-auto rounded-2xl p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E5E0] dark:border-white/10 mb-4">
              <h3 className="font-display font-bold text-lg">
                {editing ? t.admin.categories.editTitle : t.admin.categories.createTitle}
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
              {error && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-700 dark:text-red-200 text-xs">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">
                  {t.admin.categories.nameArLabel}
                </label>
                <input
                  type="text"
                  required
                  dir="rtl"
                  value={form.nameAr}
                  onChange={(e) => setForm((s) => ({ ...s, nameAr: e.target.value }))}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {t.admin.categories.nameEnLabel}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.nameEn}
                  onChange={(e) => setForm((s) => ({ ...s, nameEn: e.target.value }))}
                  className={`${INPUT_CLASS} text-left`}
                />
              </div>

              <ImageUploadField
                label={t.admin.categories.imageLabel}
                value={form.imageUrl}
                storagePath={form.imagePath}
                folder="categories"
                entityId={editing?.id || 'category'}
                previewShape="circle"
                presets={presets}
                onChange={(url, path) =>
                  setForm((s) => ({ ...s, imageUrl: url, imagePath: path ?? '' }))
                }
              />

              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold mb-1">
                    {t.admin.categories.sortLabel}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.sortOrder}
                    onChange={(e) => setForm((s) => ({ ...s, sortOrder: e.target.value }))}
                    className={`${INPUT_CLASS} font-tabular`}
                  />
                </div>
                <label className="h-10 flex items-center gap-2 px-3 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((s) => ({ ...s, isActive: e.target.checked }))}
                    className="w-4 h-4 accent-[#F97316]"
                  />
                  <span>{t.admin.categories.activeLabel}</span>
                </label>
              </div>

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
                  className="px-5 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold cursor-pointer"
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
              {confirmDelete.count > 0
                ? t.admin.categories.blockedDeleteTitle
                : t.admin.categories.confirmDeleteTitle}
            </h3>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
              {confirmDelete.count > 0
                ? interpolate(t.admin.categories.blockedDeleteBody, {
                    name: getLocalizedCategoryName(confirmDelete.cat, lang),
                    count: confirmDelete.count,
                  })
                : interpolate(t.admin.categories.confirmDeleteBody, {
                    name: getLocalizedCategoryName(confirmDelete.cat, lang),
                  })}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
              >
                {t.common.close}
              </button>
              {confirmDelete.count === 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer"
                >
                  {t.common.confirmDelete}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
