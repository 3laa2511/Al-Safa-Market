import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Plus,
  Save,
  Star,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_HOMEPAGE_SECTIONS,
  DEFAULT_PROMO_BANNERS,
  GENERATED_IMAGES,
} from '../../constants/defaults';
import { usePreferences } from '../../contexts/PreferencesContext';
import { saveStoreSettings, updateProductFlagsInline } from '../../firebase/firestoreService';
import { EXTENDED_FIRESTORE_SCHEMA_ENABLED } from '../../firebase/functionsService';
import type {
  HomepageSectionConfig,
  Product,
  PromoBannerSlide,
  StoreSettings,
} from '../../types/market';
import {
  getLocalizedProductName,
  sortBanners,
  sortHomepageSections,
} from '../../utils/marketLogic';
import { ImageUploadField } from './ImageUploadField';

interface AdminHomepageTabProps {
  settings: StoreSettings;
  products: Product[];
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const INPUT_CLASS =
  'w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]';

export const AdminHomepageTab: React.FC<AdminHomepageTabProps> = ({
  settings,
  products,
  onNotify,
}) => {
  const { lang, t } = usePreferences();
  const [form, setForm] = useState<StoreSettings>(settings);
  const [banners, setBanners] = useState<PromoBannerSlide[]>(() =>
    sortBanners(settings.banners, false)
  );
  const [sections, setSections] = useState<HomepageSectionConfig[]>(() =>
    sortHomepageSections(settings.homepageSections, settings)
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(settings);
    setBanners(sortBanners(settings.banners, false));
    setSections(sortHomepageSections(settings.homepageSections, settings));
  }, [settings]);

  const moveBanner = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= banners.length) return;
    const copy = [...banners];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setBanners(copy.map((b, idx) => ({ ...b, sortOrder: idx + 1 })));
  };

  const addBanner = () => {
    const id = `banner-${Date.now()}`;
    setBanners((prev) => [
      ...prev,
      {
        id,
        titleAr: 'عرض جديد من الصفا ماركت',
        titleEn: 'New Al Safa Market Offer',
        descriptionAr: 'تخفيضات مميزة على المنتجات الطازجة اليوم',
        descriptionEn: 'Fresh daily savings on handpicked essentials',
        badgeAr: 'عرض محدود',
        badgeEn: 'Limited Offer',
        ctaLabelAr: 'تصفح الآن',
        ctaLabelEn: 'Shop Now',
        ctaTarget: 'offers',
        imageUrl: GENERATED_IMAGES.hero,
        isActive: true,
        sortOrder: prev.length + 1,
      },
    ]);
  };

  const removeBanner = (id: string) => {
    const next = banners.filter((b) => b.id !== id);
    setBanners(
      (next.length > 0 ? next : DEFAULT_PROMO_BANNERS).map((b, idx) => ({
        ...b,
        sortOrder: idx + 1,
      }))
    );
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    setSections(copy.map((sec, idx) => ({ ...sec, sortOrder: idx + 1 })));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      const sectionVisible = (id: HomepageSectionConfig['id'], fallback: boolean) =>
        sections.find((s) => s.id === id)?.visible ?? fallback;

      await saveStoreSettings({
        ...form,
        banners,
        homepageSections: sections.length > 0 ? sections : DEFAULT_HOMEPAGE_SECTIONS,
        showCategoriesSection: sectionVisible('categories', form.showCategoriesSection),
        showFeaturedSection: sectionVisible('featured', form.showFeaturedSection),
        showOffersSection: sectionVisible('offers', form.showOffersSection),
        showPopularSection: sectionVisible('popular', form.showPopularSection),
        showNewSection: sectionVisible('new', form.showNewSection),
      });
      setSavedNotice(true);
      onNotify('ok', t.admin.homepage.savedMsg);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFeatured = async (prod: Product) => {
    try {
      await updateProductFlagsInline(prod.id, { isFeatured: !prod.isFeatured });
      onNotify('ok', t.admin.actionSavedSuccess);
    } catch {
      onNotify('err', t.admin.actionErrorGeneric);
    }
  };

  return (
    <div className="space-y-6">
      {!EXTENDED_FIRESTORE_SCHEMA_ENABLED && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-3">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <div>
            <strong className="block font-bold mb-0.5">{t.admin.starterTierNoticeTitle}</strong>
            <p className="leading-relaxed opacity-90">{t.admin.starterTierNoticeBody}</p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Promo Banner Carousel Manager */}
        <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E5E0] dark:border-white/10">
            <div>
              <h3 className="font-display font-bold text-lg">{t.admin.homepage.heading}</h3>
              <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
                {t.admin.homepage.subheading}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {savedNotice && (
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t.common.saved}</span>
                </span>
              )}
              <button
                type="button"
                onClick={addBanner}
                className="h-9 px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.admin.homepage.addBannerBtn}</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <h4 className="font-display font-bold text-sm">{t.admin.homepage.bannersHeading}</h4>
            {banners.map((slide, idx) => (
              <div
                key={slide.id}
                className="p-4 rounded-2xl bg-[#F6F7F4]/70 dark:bg-[#1C222B]/80 border border-[#E2E5E0] dark:border-white/10 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#F97316]">
                    #{idx + 1} · {lang === 'en' ? slide.titleEn || slide.titleAr : slide.titleAr}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveBanner(idx, -1)}
                      aria-label={t.common.moveUp}
                      className="p-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === banners.length - 1}
                      onClick={() => moveBanner(idx, 1)}
                      aria-label={t.common.moveDown}
                      className="p-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBanners((prev) =>
                          prev.map((b) => (b.id === slide.id ? { ...b, isActive: !b.isActive } : b))
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 border cursor-pointer ${
                        slide.isActive
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-white dark:bg-[#14181E] text-[#687078] dark:text-[#9CA3AF] border-[#D5D9D2] dark:border-white/10'
                      }`}
                    >
                      {slide.isActive ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{slide.isActive ? t.common.active : t.common.inactive}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBanner(slide.id)}
                      aria-label={t.common.delete}
                      className="p-1.5 rounded-lg border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerTitleAr}
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      value={slide.titleAr}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, titleAr: e.target.value } : b
                          )
                        )
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerTitleEn}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={slide.titleEn}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, titleEn: e.target.value } : b
                          )
                        )
                      }
                      className={`${INPUT_CLASS} text-left`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerDescAr}
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      value={slide.descriptionAr}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, descriptionAr: e.target.value } : b
                          )
                        )
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerDescEn}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={slide.descriptionEn}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, descriptionEn: e.target.value } : b
                          )
                        )
                      }
                      className={`${INPUT_CLASS} text-left`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerBadgeAr}
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      value={slide.badgeAr}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, badgeAr: e.target.value } : b
                          )
                        )
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerBadgeEn}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={slide.badgeEn}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, badgeEn: e.target.value } : b
                          )
                        )
                      }
                      className={`${INPUT_CLASS} text-left`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerCtaAr}
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      value={slide.ctaLabelAr}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, ctaLabelAr: e.target.value } : b
                          )
                        )
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold mb-1">
                      {t.admin.homepage.bannerTargetLabel}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={slide.ctaTarget}
                      onChange={(e) =>
                        setBanners((prev) =>
                          prev.map((b) =>
                            b.id === slide.id ? { ...b, ctaTarget: e.target.value } : b
                          )
                        )
                      }
                      className={`${INPUT_CLASS} text-left font-mono-num`}
                    />
                  </div>
                </div>

                <ImageUploadField
                  label={t.admin.products.imageLabel}
                  value={slide.imageUrl}
                  storagePath={slide.imagePath}
                  folder="banners"
                  entityId={slide.id}
                  previewShape="wide"
                  onChange={(url, path) =>
                    setBanners((prev) =>
                      prev.map((b) =>
                        b.id === slide.id ? { ...b, imageUrl: url, imagePath: path ?? '' } : b
                      )
                    )
                  }
                />
              </div>
            ))}
          </div>
        </div>

        {/* Announcements & Top Promo Ticker */}
        <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-4">
          <h4 className="font-display font-bold text-sm">{t.admin.homepage.announcementsHeading}</h4>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.showAnnouncementBar)}
              onChange={(e) => setForm((s) => ({ ...s, showAnnouncementBar: e.target.checked }))}
              className="w-4 h-4 accent-[#F97316]"
            />
            <span>{t.admin.homepage.showAnnouncementBar}</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.homepage.announcementAr}
              </label>
              <input
                type="text"
                dir="rtl"
                value={form.announcementAr ?? ''}
                onChange={(e) => setForm((s) => ({ ...s, announcementAr: e.target.value }))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.homepage.announcementEn}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.announcementEn ?? ''}
                onChange={(e) => setForm((s) => ({ ...s, announcementEn: e.target.value }))}
                className={`${INPUT_CLASS} text-left`}
              />
            </div>
          </div>

          <hr className="border-[#E2E5E0] dark:border-white/10" />

          <h4 className="font-display font-bold text-sm">{t.admin.homepage.promoTickerHeading}</h4>
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.showPromoBanner)}
              onChange={(e) => setForm((s) => ({ ...s, showPromoBanner: e.target.checked }))}
              className="w-4 h-4 accent-[#F97316]"
            />
            <span>{t.admin.homepage.showPromoBanner}</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.homepage.promoTextAr}
              </label>
              <input
                type="text"
                dir="rtl"
                value={form.promoBannerText}
                onChange={(e) => setForm((s) => ({ ...s, promoBannerText: e.target.value }))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {t.admin.homepage.promoTextEn}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.promoBannerTextEn ?? ''}
                onChange={(e) => setForm((s) => ({ ...s, promoBannerTextEn: e.target.value }))}
                className={`${INPUT_CLASS} text-left`}
              />
            </div>
          </div>
        </div>

        {/* Homepage Sections Reorder & Visibility */}
        <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-4">
          <div>
            <h4 className="font-display font-bold text-sm">{t.admin.homepage.sectionsHeading}</h4>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
              {t.admin.homepage.sectionsHint}
            </p>
          </div>

          <div className="space-y-2.5">
            {sections.map((sec, idx) => (
              <div
                key={sec.id}
                className="p-3.5 rounded-xl bg-[#F6F7F4]/70 dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center"
              >
                <div className="md:col-span-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSection(idx, -1)}
                    aria-label={t.common.moveUp}
                    className="p-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sections.length - 1}
                    onClick={() => moveSection(idx, 1)}
                    aria-label={t.common.moveDown}
                    className="p-1.5 rounded-lg border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#14181E] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSections((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, visible: !s.visible } : s))
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 border cursor-pointer ${
                      sec.visible
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-white dark:bg-[#14181E] text-[#687078] dark:text-[#9CA3AF] border-[#D5D9D2] dark:border-white/10'
                    }`}
                  >
                    {sec.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    <span>{sec.visible ? t.common.visible : t.common.hidden}</span>
                  </button>
                </div>

                <div className="md:col-span-4">
                  <input
                    type="text"
                    dir="rtl"
                    aria-label={t.admin.homepage.sectionTitleAr}
                    value={sec.titleAr}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, titleAr: e.target.value } : s))
                      )
                    }
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="md:col-span-5">
                  <input
                    type="text"
                    dir="ltr"
                    aria-label={t.admin.homepage.sectionTitleEn}
                    value={sec.titleEn}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, titleEn: e.target.value } : s))
                      )
                    }
                    className={`${INPUT_CLASS} text-left`}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-3 border-t border-[#E2E5E0] dark:border-white/10">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? t.common.saving : t.admin.homepage.saveBtn}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Quick Featured Picks */}
      {products.length > 0 && (
        <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="font-display font-bold text-base">
              {t.admin.homepage.featuredPickerTitle}
            </h3>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5">
              {t.admin.homepage.featuredPickerHint}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {products.map((prod) => (
              <button
                key={prod.id}
                type="button"
                onClick={() => handleToggleFeatured(prod)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-colors ${
                  prod.isFeatured
                    ? 'bg-[#F97316]/15 text-[#F97316] border-[#F97316]/40'
                    : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF] border-[#E2E5E0] dark:border-white/10'
                }`}
              >
                <Star className="w-3.5 h-3.5" />
                <span>{getLocalizedProductName(prod, lang)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
