import React from 'react';
import { LayoutDashboard, PackageSearch, Search, ShoppingBag, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import type { StoreSettings } from '../types/market';
import { getLocalizedStoreSetting } from '../utils/marketLogic';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeLanguageControls } from './ThemeLanguageControls';

interface StoreHeaderProps {
  settings: StoreSettings;
  cartCount: number;
  cartSubtotal: number;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onOpenCart: () => void;
  onOpenTracking: () => void;
  onNavigateSection: (sectionId: string) => void;
  onGoToAdmin: () => void;
  promoDismissed: boolean;
  onDismissPromo: () => void;
}

export const StoreHeader: React.FC<StoreHeaderProps> = ({
  settings,
  cartCount,
  searchQuery,
  onSearchChange,
  onOpenCart,
  onOpenTracking,
  onNavigateSection,
  onGoToAdmin,
  promoDismissed,
  onDismissPromo,
}) => {
  const { lang, t } = usePreferences();
  const storeName = lang === 'en' ? settings.storeNameEn : settings.storeNameAr;
  const storeSubtitle = getLocalizedStoreSetting(settings, 'storeSubtitle', lang);
  const promoText = getLocalizedStoreSetting(settings, 'promoBannerText', lang);

  return (
    <div className="sticky top-0 z-40">
      {settings.showPromoBanner && promoText && !promoDismissed && (
        <div className="bg-[#1C222B] dark:bg-[#0B0D10] text-white border-b border-white/10 text-xs py-1.5 px-4 flex items-center justify-between gap-3">
          <span className="w-5 shrink-0" aria-hidden="true" />
          <p className="truncate text-center font-semibold flex items-center justify-center gap-2">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: settings.primaryColor }}
              aria-hidden="true"
            />
            <span className="truncate">{promoText}</span>
          </p>
          <button
            type="button"
            onClick={onDismissPromo}
            aria-label={t.nav.dismissPromo}
            className="w-5 h-5 flex items-center justify-center rounded hover:bg-white/15 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header className="bg-white/95 dark:bg-[#14181E]/95 backdrop-blur-md border-b border-black/10 dark:border-white/10 transition-colors">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 sm:h-[70px] flex items-center justify-between gap-2 sm:gap-4">
          {/* Logo, Store Name, Subtitle & Open/Closed Status */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onNavigateSection('top');
            }}
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 lg:flex-initial lg:shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {settings.logoUrl ? (
              <img
                src={settings.logoUrl}
                alt={storeName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border border-black/10 dark:border-white/15 shrink-0"
              />
            ) : (
              <span
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-white font-extrabold text-base sm:text-lg shrink-0 shadow-xs"
                style={{ backgroundColor: settings.primaryColor }}
                aria-hidden="true"
              >
                {t.brand.emblemChar}
              </span>
            )}
            <div className="flex flex-col leading-tight min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display font-extrabold text-sm sm:text-base text-[#14171A] dark:text-[#F4F5F7] tracking-tight truncate">
                  {storeName}
                </span>
                <span
                  className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md"
                  style={{
                    backgroundColor: settings.isOpen
                      ? 'rgba(34, 197, 94, 0.14)'
                      : 'rgba(239, 68, 68, 0.16)',
                    color: settings.isOpen ? '#22C55E' : '#EF4444',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: settings.isOpen ? '#22C55E' : '#EF4444' }}
                  />
                  {settings.isOpen ? t.common.open : t.common.closed}
                </span>
              </div>
              {storeSubtitle && (
                <span className="hidden xl:block text-[11px] text-[#687078] dark:text-[#9CA3AF] truncate max-w-[220px]">
                  {storeSubtitle}
                </span>
              )}
            </div>
          </a>

          {/* Primary Navigation */}
          <nav
            aria-label={t.nav.products}
            className="hidden lg:flex items-center gap-5 text-sm font-semibold text-[#687078] dark:text-[#9CA3AF]"
          >
            {[
              { id: 'categories', label: t.nav.categories },
              { id: 'offers', label: t.nav.offers },
              { id: 'catalog', label: t.nav.products },
              { id: 'contact', label: t.nav.contact },
            ].map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigateSection(item.id);
                }}
                className="hover:text-[#F97316] transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Search, Preferences, Store Management & Cart */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 justify-end">
            <div className="relative w-44 xl:w-52 hidden md:block">
              <Search className="w-4 h-4 text-[#687078] dark:text-[#9CA3AF] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  if (e.target.value.trim()) {
                    onNavigateSection('catalog');
                  }
                }}
                placeholder={t.storefront.searchPlaceholder}
                aria-label={t.storefront.searchPlaceholder}
                className="w-full h-10 ps-9 pe-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316] transition-colors"
              />
            </div>

            <ThemeLanguageControls compact />

            <PWAInstallButton />

            <button
              type="button"
              data-testid="header-track-order-btn"
              onClick={onOpenTracking}
              aria-label={t.nav.trackOrder}
              title={t.nav.trackOrder}
              className="h-9 sm:h-10 px-2 sm:px-3 rounded-xl border border-black/10 dark:border-white/15 bg-[#F6F7F4] dark:bg-[#1C222B] text-[#14171A] dark:text-[#F4F5F7] hover:border-[#F97316] text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PackageSearch className="w-4 h-4 shrink-0 text-[#F97316]" />
              <span className="hidden xl:inline">{t.nav.trackOrder}</span>
            </button>

            <button
              type="button"
              data-testid="header-admin-btn"
              onClick={onGoToAdmin}
              aria-label={t.nav.adminPortal}
              title={t.nav.adminPortal}
              className="h-9 sm:h-10 px-2 sm:px-3 rounded-xl border border-black/10 dark:border-white/15 bg-[#F6F7F4] dark:bg-[#1C222B] text-[#14171A] dark:text-[#F4F5F7] hover:border-[#F97316] text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutDashboard className="w-4 h-4 shrink-0 text-[#F97316]" />
              <span className="hidden sm:inline">{t.nav.adminPortal}</span>
            </button>

            <button
              type="button"
              data-testid="header-cart-btn"
              onClick={onOpenCart}
              aria-label={`${t.nav.cart} (${cartCount})`}
              className="h-9 sm:min-h-[40px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              style={{ backgroundColor: settings.primaryColor }}
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t.nav.cart}</span>
              <span className="font-tabular bg-black/20 px-1.5 py-0.5 rounded-md text-xs">
                {cartCount}
              </span>
            </button>
          </div>
        </div>
      </header>
    </div>
  );
};
