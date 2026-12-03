import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Mail, Palette, Save, Send } from 'lucide-react';
import { GENERATED_IMAGES } from '../../constants/defaults';
import { usePreferences } from '../../contexts/PreferencesContext';
import { interpolate } from '../../i18n/translations';
import type {
  Category,
  EmailServiceStatus,
  Order,
  Product,
  ProductSortOption,
  Promotion,
  StoreSettings,
} from '../../types/market';
import { saveStoreSettings } from '../../firebase/firestoreService';
import { auth } from '../../firebase/config';
import { isPlaceholderWhatsApp } from '../../utils/marketLogic';
import { ImageUploadField } from './ImageUploadField';

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

interface AdminAppearanceTabProps {
  settings: StoreSettings;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export const AdminAppearanceTab: React.FC<AdminAppearanceTabProps> = ({
  settings,
  onNotify,
}) => {
  const { t } = usePreferences();
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const applyCharcoalOrangePreset = () => {
    setForm((s) => ({
      ...s,
      primaryColor: '#F97316',
      secondaryColor: '#FB923C',
      accentColor: '#F4A340',
      backgroundColor: '#0B0D10',
      surfaceColor: '#14181E',
      textColor: '#F4F5F7',
    }));
  };

  const applyFreshGreenPreset = () => {
    setForm((s) => ({
      ...s,
      primaryColor: '#176B45',
      secondaryColor: '#43A875',
      accentColor: '#F4A340',
      backgroundColor: '#F6F7F4',
      surfaceColor: '#FFFFFF',
      textColor: '#14171A',
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await saveStoreSettings(form);
      setSavedNotice(true);
      onNotify('ok', t.admin.appearance.savedMsg);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E5E0] dark:border-white/10">
          <div>
            <h3 className="font-display font-bold text-lg">{t.admin.appearance.title}</h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
              {t.admin.appearance.subtitle}
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t.common.saved}</span>
            </span>
          )}
        </div>

        {/* Theme Presets */}
        <div className="space-y-2">
          <span className="text-xs font-bold flex items-center gap-1.5">
            <Palette className="w-4 h-4 text-[#F97316]" />
            <span>{t.admin.appearance.presetsHeading}</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={applyCharcoalOrangePreset}
              className="px-3.5 py-2 rounded-xl border border-[#F97316]/50 bg-[#0B0D10] text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <span className="w-3 h-3 rounded-full bg-[#F97316]" />
              <span>{t.admin.appearance.presetCharcoalOrange}</span>
            </button>
            <button
              type="button"
              onClick={applyFreshGreenPreset}
              className="px-3.5 py-2 rounded-xl border border-[#176B45]/40 bg-[#F6F7F4] text-[#176B45] text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <span className="w-3 h-3 rounded-full bg-[#176B45]" />
              <span>{t.admin.appearance.presetFreshGreen}</span>
            </button>
          </div>
        </div>

        {/* 6 Color Pickers */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              {
                key: 'primaryColor',
                label: t.admin.appearance.primaryColor,
                fallback: '#F97316',
              },
              {
                key: 'secondaryColor',
                label: t.admin.appearance.secondaryColor,
                fallback: '#FB923C',
              },
              {
                key: 'accentColor',
                label: t.admin.appearance.accentColor,
                fallback: '#F4A340',
              },
              {
                key: 'backgroundColor',
                label: t.admin.appearance.backgroundColor,
                fallback: '#0B0D10',
              },
              {
                key: 'surfaceColor',
                label: t.admin.appearance.surfaceColor,
                fallback: '#14181E',
              },
              {
                key: 'textColor',
                label: t.admin.appearance.textColor,
                fallback: '#F4F5F7',
              },
            ] as const
          ).map((c) => {
            const val = form[c.key] || c.fallback;
            return (
              <div key={c.key}>
                <label className="block text-xs font-bold mb-1">{c.label}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={val}
                    onChange={(e) => setForm((s) => ({ ...s, [c.key]: e.target.value }))}
                    className="w-11 h-10 rounded-lg border border-[#D5D9D2] dark:border-white/15 cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={val}
                    onChange={(e) => setForm((s) => ({ ...s, [c.key]: e.target.value }))}
                    className={`flex-1 text-xs font-mono-num text-left ${INPUT_CLASS}`}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <ImageUploadField
            label={t.admin.appearance.logoUrl}
            value={form.logoUrl}
            storagePath={form.logoPath}
            folder="logo"
            entityId="store-logo"
            previewShape="circle"
            onChange={(url, path) =>
              setForm((s) => ({ ...s, logoUrl: url, logoPath: path ?? '' }))
            }
          />
          <ImageUploadField
            label={t.admin.appearance.heroImageUrl}
            value={form.heroImageUrl}
            storagePath={form.heroImagePath}
            folder="hero"
            entityId="store-hero"
            previewShape="wide"
            defaultUrl={GENERATED_IMAGES.hero}
            onChange={(url, path) =>
              setForm((s) => ({ ...s, heroImageUrl: url, heroImagePath: path ?? '' }))
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.appearance.heroTitleAr}
            </label>
            <input
              type="text"
              dir="rtl"
              value={form.heroTitle}
              onChange={(e) => setForm((s) => ({ ...s, heroTitle: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.appearance.heroTitleEn}
            </label>
            <input
              type="text"
              dir="ltr"
              value={form.heroTitleEn ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, heroTitleEn: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.appearance.heroSubtitleAr}
            </label>
            <textarea
              rows={2}
              dir="rtl"
              value={form.heroSubtitle}
              onChange={(e) => setForm((s) => ({ ...s, heroSubtitle: e.target.value }))}
              className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.appearance.heroSubtitleEn}
            </label>
            <textarea
              rows={2}
              dir="ltr"
              value={form.heroSubtitleEn ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, heroSubtitleEn: e.target.value }))}
              className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-left"
            />
          </div>
        </div>

        {/* Storefront Grid Layout */}
        <div className="p-4 rounded-2xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 space-y-3">
          <h4 className="font-display font-bold text-sm">{t.admin.appearance.layoutHeading}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.appearance.productsPerRowLabel}
              </label>
              <select
                value={form.productsPerRow ?? 4}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    productsPerRow: Number(e.target.value) as 2 | 3 | 4,
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={4}>4</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.appearance.defaultSortLabel}
              </label>
              <select
                value={form.defaultSort ?? 'default'}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    defaultSort: e.target.value as ProductSortOption,
                  }))
                }
                className={INPUT_CLASS}
              >
                <option value="default">{t.storefront.sortDefault}</option>
                <option value="price_asc">{t.storefront.sortPriceAsc}</option>
                <option value="price_desc">{t.storefront.sortPriceDesc}</option>
                <option value="discount">{t.storefront.sortDiscount}</option>
                <option value="newest">{t.storefront.sortNewest}</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.showUnavailableProducts)}
              onChange={(e) =>
                setForm((s) => ({ ...s, showUnavailableProducts: e.target.checked }))
              }
              className="w-4 h-4 accent-[#F97316]"
            />
            <span>{t.admin.appearance.showUnavailableLabel}</span>
          </label>
        </div>

        <div className="flex justify-end pt-3 border-t border-[#E2E5E0] dark:border-white/10">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? t.common.saving : t.admin.appearance.saveBtn}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

interface AdminStoreSettingsTabProps {
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  orders: Order[];
  promotions: Promotion[];
  emailStatus: EmailServiceStatus | null;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export const AdminStoreSettingsTab: React.FC<AdminStoreSettingsTabProps> = ({
  settings,
  categories,
  products,
  orders,
  promotions,
  emailStatus,
  onNotify,
}) => {
  const { t } = usePreferences();
  const [form, setForm] = useState<StoreSettings>(settings);
  const [areasText, setAreasText] = useState(settings.deliveryAreas.join('\n'));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
    setAreasText(settings.deliveryAreas.join('\n'));
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const areas = areasText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      await saveStoreSettings({
        ...form,
        deliveryAreas: areas.length > 0 ? areas : settings.deliveryAreas,
      });
      setSavedNotice(true);
      onNotify('ok', t.admin.settings.savedMsg);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    setTestEmailResult(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/email/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const data = (await res.json()) as { sent?: boolean };
      if (data.sent) {
        setTestEmailResult(t.common.saved);
        onNotify('ok', t.common.saved);
      } else {
        setTestEmailResult(t.errors.generic);
        onNotify('err', t.errors.generic);
      }
    } catch {
      setTestEmailResult(t.errors.generic);
      onNotify('err', t.errors.generic);
    } finally {
      setTestingEmail(false);
    }
  };

  const handleDownloadBackupJson = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      store: settings,
      categories,
      products,
      promotions,
      orders,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateSlug = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `alsafa-market-backup-${dateSlug}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('ok', t.admin.actionSavedSuccess);
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E5E0] dark:border-white/10">
          <div>
            <h3 className="font-display font-bold text-lg">{t.admin.settings.title}</h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
              {t.admin.settings.subtitle}
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t.common.saved}</span>
            </span>
          )}
        </div>

        {isPlaceholderWhatsApp(form.whatsappNumber) && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs leading-relaxed">
            {interpolate(t.admin.settings.whatsappWarning, { number: form.whatsappNumber })}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.storeNameAr}</label>
            <input
              type="text"
              dir="rtl"
              value={form.storeNameAr}
              onChange={(e) => setForm((s) => ({ ...s, storeNameAr: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.storeNameEn}</label>
            <input
              type="text"
              dir="ltr"
              value={form.storeNameEn}
              onChange={(e) => setForm((s) => ({ ...s, storeNameEn: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.settings.storeSubtitleAr}
            </label>
            <input
              type="text"
              dir="rtl"
              value={form.storeSubtitleAr ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, storeSubtitleAr: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.settings.storeSubtitleEn}
            </label>
            <input
              type="text"
              dir="ltr"
              value={form.storeSubtitleEn ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, storeSubtitleEn: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.settings.whatsappNumber}
            </label>
            <input
              type="text"
              dir="ltr"
              value={form.whatsappNumber}
              onChange={(e) => setForm((s) => ({ ...s, whatsappNumber: e.target.value }))}
              placeholder="2010XXXXXXXX"
              className={`${INPUT_CLASS} font-mono-num text-left`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.phoneNumber}</label>
            <input
              type="text"
              dir="ltr"
              value={form.phoneNumber}
              onChange={(e) => setForm((s) => ({ ...s, phoneNumber: e.target.value }))}
              placeholder="01XXXXXXXXX"
              className={`${INPUT_CLASS} font-mono-num text-left`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.contactEmail}</label>
            <input
              type="email"
              dir="ltr"
              value={form.contactEmail}
              onChange={(e) => setForm((s) => ({ ...s, contactEmail: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.settings.storeStatusLabel}
              </label>
              <label className="h-10 px-3 rounded-xl border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#1C222B] flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isOpen}
                  onChange={(e) => setForm((s) => ({ ...s, isOpen: e.target.checked }))}
                  className="w-4 h-4 accent-[#F97316]"
                />
                <span>{form.isOpen ? t.common.open : t.common.closed}</span>
              </label>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.settings.onlineOrderingLabel}
              </label>
              <label className="h-10 px-3 rounded-xl border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#1C222B] flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.onlineOrderingEnabled !== false}
                  onChange={(e) =>
                    setForm((s) => ({ ...s, onlineOrderingEnabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-[#F97316]"
                />
                <span>{form.onlineOrderingEnabled !== false ? t.common.active : t.common.inactive}</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.deliveryFee}</label>
            <input
              type="number"
              min="0"
              value={form.deliveryFee}
              onChange={(e) => setForm((s) => ({ ...s, deliveryFee: Number(e.target.value) || 0 }))}
              className={`${INPUT_CLASS} font-tabular`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.settings.freeDeliveryThreshold}
            </label>
            <input
              type="number"
              min="0"
              value={form.freeDeliveryThreshold ?? 0}
              onChange={(e) =>
                setForm((s) => ({ ...s, freeDeliveryThreshold: Number(e.target.value) || 0 }))
              }
              className={`${INPUT_CLASS} font-tabular`}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.minimumOrder}</label>
            <input
              type="number"
              min="0"
              value={form.minimumOrder}
              onChange={(e) =>
                setForm((s) => ({ ...s, minimumOrder: Number(e.target.value) || 0 }))
              }
              className={`${INPUT_CLASS} font-tabular`}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.settings.estimatedDeliveryAr}
              </label>
              <input
                type="text"
                dir="rtl"
                value={form.estimatedDeliveryTimeAr ?? ''}
                onChange={(e) =>
                  setForm((s) => ({ ...s, estimatedDeliveryTimeAr: e.target.value }))
                }
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.settings.estimatedDeliveryEn}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.estimatedDeliveryTimeEn ?? ''}
                onChange={(e) =>
                  setForm((s) => ({ ...s, estimatedDeliveryTimeEn: e.target.value }))
                }
                className={`${INPUT_CLASS} text-left`}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.addressAr}</label>
            <input
              type="text"
              dir="rtl"
              value={form.address}
              onChange={(e) => setForm((s) => ({ ...s, address: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.addressEn}</label>
            <input
              type="text"
              dir="ltr"
              value={form.addressEn ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, addressEn: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.hoursAr}</label>
            <input
              type="text"
              dir="rtl"
              value={form.openingHours}
              onChange={(e) => setForm((s) => ({ ...s, openingHours: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t.admin.settings.hoursEn}</label>
            <input
              type="text"
              dir="ltr"
              value={form.openingHoursEn ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, openingHoursEn: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.settings.deliveryInfoAr}
            </label>
            <input
              type="text"
              dir="rtl"
              value={form.deliveryInfo}
              onChange={(e) => setForm((s) => ({ ...s, deliveryInfo: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {t.admin.settings.deliveryInfoEn}
            </label>
            <input
              type="text"
              dir="ltr"
              value={form.deliveryInfoEn ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, deliveryInfoEn: e.target.value }))}
              className={`${INPUT_CLASS} text-left`}
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold mb-1">
            {t.admin.settings.deliveryAreasLabel}
          </label>
          <textarea
            rows={4}
            value={areasText}
            onChange={(e) => setAreasText(e.target.value)}
            className="w-full p-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm"
          />
        </div>

        <div className="flex justify-end pt-3 border-t border-[#E2E5E0] dark:border-white/10">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? t.common.saving : t.admin.settings.saveBtn}</span>
          </button>
        </div>
      </form>

      {/* Email Integration Status Card */}
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-[#F97316]" />
            <h3 className="font-display font-bold text-base">{t.admin.settings.emailTitle}</h3>
          </div>
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-md ${
              emailStatus?.configured
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30'
            }`}
          >
            {emailStatus?.configured ? t.admin.settings.emailActive : t.admin.settings.emailInactive}
          </span>
        </div>

        {emailStatus?.configured ? (
          <div className="space-y-3 text-sm text-[#687078] dark:text-[#9CA3AF]">
            <p>
              {interpolate(t.admin.settings.emailActiveHint, {
                hint: emailStatus.recipientHint || '',
              })}
            </p>
            <button
              type="button"
              disabled={testingEmail}
              onClick={handleTestEmail}
              className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-xs font-bold flex items-center gap-2 hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {testingEmail ? t.admin.settings.emailTestingBtn : t.admin.settings.emailTestBtn}
              </span>
            </button>
            {testEmailResult && (
              <p className="text-xs font-semibold text-[#F97316]">{testEmailResult}</p>
            )}
          </div>
        ) : (
          <div className="text-xs sm:text-sm text-[#687078] dark:text-[#9CA3AF] space-y-2 leading-relaxed">
            <p>{t.admin.settings.emailInactiveHint}</p>
            <p
              className="font-mono-num text-xs bg-[#F6F7F4] dark:bg-[#1C222B] p-3 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-left"
              dir="ltr"
            >
              SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, ADMIN_NOTIFICATION_EMAIL
            </p>
          </div>
        )}
      </div>

      {/* JSON Backup Export */}
      <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="font-display font-bold text-base">{t.admin.settings.backupTitle}</h3>
          <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
            {t.admin.settings.backupHint}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadBackupJson}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 bg-[#F6F7F4] dark:bg-[#1C222B] hover:border-[#F97316] text-xs font-bold flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Download className="w-4 h-4 text-[#F97316]" />
          <span>{t.admin.settings.backupExportJsonBtn}</span>
        </button>
      </div>
    </div>
  );
};
