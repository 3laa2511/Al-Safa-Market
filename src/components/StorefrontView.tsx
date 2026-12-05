import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Tag,
  Truck,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { interpolate } from '../i18n/translations';
import type {
  AppliedCouponPreview,
  CartItem,
  Category,
  OrderItemSnapshot,
  Product,
  ProductSortOption,
  Promotion,
  StoreSettings,
} from '../types/market';
import {
  calculateCartTotals,
  filterAndSortProducts,
  formatCurrency,
  getDiscountPercent,
  getLocalizedCategoryName,
  getLocalizedStoreSetting,
  getLocalizedText,
  getPromotionStatus,
  isPlaceholderWhatsApp,
  sanitizeWhatsAppNumber,
  sortBanners,
  sortHomepageSections,
} from '../utils/marketLogic';
import { StoreHeader } from './StoreHeader';
import { PromoCarousel } from './PromoCarousel';
import { ProductCard } from './ProductCard';
import { ProductModal } from './ProductModal';
import { CartDrawer } from './CartDrawer';
import { CheckoutModal } from './CheckoutModal';
import { OfflineIndicator } from './OfflineIndicator';
import { OrderTrackingModal } from './OrderTrackingModal';
import { SmartImage } from './SmartImage';

interface StorefrontViewProps {
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  promotions: Promotion[];
  loading: boolean;
  isUsingDemoData: boolean;
  cart: CartItem[];
  appliedCoupon: AppliedCouponPreview | null;
  openCartSignal?: number;
  onApplyCoupon: (coupon: AppliedCouponPreview) => void;
  onRemoveCoupon: () => void;
  onReorderItems: (items: OrderItemSnapshot[]) => void;
  onAddToCart: (product: Product, quantity?: number) => void;
  onUpdateCartQuantity: (productId: string, nextQty: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onClearCart: () => void;
  onGoToAdmin: () => void;
}

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  settings,
  categories,
  products,
  promotions,
  loading,
  isUsingDemoData,
  cart,
  appliedCoupon,
  openCartSignal = 0,
  onApplyCoupon,
  onRemoveCoupon,
  onReorderItems,
  onAddToCart,
  onUpdateCartQuantity,
  onRemoveFromCart,
  onClearCart,
  onGoToAdmin,
}) => {
  const { lang, dir, t } = usePreferences();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [offersOnly, setOffersOnly] = useState(false);
  const [sortBy, setSortBy] = useState<ProductSortOption>(settings.defaultSort || 'default');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [promoDismissed, setPromoDismissed] = useState(false);

  useEffect(() => {
    if (openCartSignal > 0) {
      setCartOpen(true);
    }
  }, [openCartSignal]);

  const visibleProducts = useMemo(() => {
    if (settings.showUnavailableProducts) return products;
    return products.filter((p) => p.isAvailable);
  }, [products, settings.showUnavailableProducts]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((cat) => map.set(cat.id, cat));
    return map;
  }, [categories]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((item) => map.set(item.productId, item.quantity));
    return map;
  }, [cart]);

  const cartTotals = useMemo(
    () => calculateCartTotals(cart, settings, appliedCoupon),
    [cart, settings, appliedCoupon]
  );

  const activeBanners = useMemo(() => sortBanners(settings.banners, true), [settings.banners]);
  const orderedSections = useMemo(
    () => sortHomepageSections(settings.homepageSections, settings),
    [settings]
  );

  const activePromotions = useMemo(
    () => promotions.filter((p) => getPromotionStatus(p) === 'active'),
    [promotions]
  );

  const featuredProducts = useMemo(
    () => visibleProducts.filter((p) => p.isFeatured).slice(0, 8),
    [visibleProducts]
  );
  const offerProducts = useMemo(
    () => visibleProducts.filter((p) => getDiscountPercent(p, activePromotions) > 0).slice(0, 8),
    [visibleProducts, activePromotions]
  );
  const popularProducts = useMemo(
    () => visibleProducts.filter((p) => p.isPopular).slice(0, 8),
    [visibleProducts]
  );
  const newProducts = useMemo(
    () => visibleProducts.filter((p) => p.isNew).slice(0, 8),
    [visibleProducts]
  );

  const filteredCatalog = useMemo(
    () =>
      filterAndSortProducts(visibleProducts, {
        searchQuery,
        categoryId: selectedCategoryId,
        offersOnly,
        sortBy,
        promotions: activePromotions,
      }),
    [visibleProducts, searchQuery, selectedCategoryId, offersOnly, sortBy, activePromotions]
  );

  const navigateSection = (sectionId: string) => {
    if (sectionId === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleBannerAction = (target: string) => {
    if (!target || target === 'catalog') {
      navigateSection('catalog');
      return;
    }
    if (target === 'offers') {
      setOffersOnly(true);
      setSelectedCategoryId(null);
      navigateSection('catalog');
      return;
    }
    const matchedCat = categories.find((c) => c.id === target);
    if (matchedCat) {
      setSelectedCategoryId(matchedCat.id);
      setOffersOnly(false);
      navigateSection('catalog');
      return;
    }
    navigateSection(target);
  };

  const whatsappDirectDigits = sanitizeWhatsAppNumber(settings.whatsappNumber);
  const whatsappDirectHref = whatsappDirectDigits ? `https://wa.me/${whatsappDirectDigits}` : null;
  const isSearchingOrFiltering = Boolean(searchQuery.trim() || selectedCategoryId || offersOnly);

  const storeName = lang === 'en' ? settings.storeNameEn : settings.storeNameAr;
  const announcementText = getLocalizedStoreSetting(settings, 'announcement', lang);
  const openingHours = getLocalizedStoreSetting(settings, 'openingHours', lang);
  const deliveryInfo = getLocalizedStoreSetting(settings, 'deliveryInfo', lang);
  const address = getLocalizedStoreSetting(settings, 'address', lang);
  const estimatedDelivery = getLocalizedStoreSetting(settings, 'estimatedDeliveryTime', lang);
  const threshold = Math.max(0, Number(settings.freeDeliveryThreshold) || 0);

  const desktopColsClass =
    settings.productsPerRow === 2
      ? 'grid-cols-2'
      : settings.productsPerRow === 3
        ? 'grid-cols-2 md:grid-cols-3'
        : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

  const getCategoryTitle = (catId: string): string | undefined => {
    const cat = categoryMap.get(catId);
    return cat ? getLocalizedCategoryName(cat, lang) : undefined;
  };

  const renderSection = (sectionId: string, customTitle: string, customSubtitle?: string) => {
    switch (sectionId) {
      case 'categories':
        if (categories.length === 0) return null;
        return (
          <section
            key="categories"
            id="categories"
            className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-3"
          >
            <div className="flex items-center justify-between mb-3.5 gap-3">
              <div>
                <h2 className="font-display font-extrabold text-base sm:text-lg text-[#14171A] dark:text-[#F4F5F7]">
                  {customTitle || t.storefront.categoriesTitle}
                </h2>
              </div>
              {selectedCategoryId && (
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId(null)}
                  className="text-xs sm:text-sm font-bold hover:underline cursor-pointer shrink-0"
                  style={{ color: settings.primaryColor }}
                >
                  {t.storefront.showAllCategories}
                </button>
              )}
            </div>

            {/* Circular Category Navigation Strip */}
            <div className="flex items-start gap-3 sm:gap-5 overflow-x-auto no-scrollbar pb-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId(null);
                  setOffersOnly(false);
                }}
                className="group flex flex-col items-center gap-2 shrink-0 w-[74px] sm:w-[88px] cursor-pointer"
              >
                <div
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center border-2 transition-all bg-white dark:bg-[#14181E]"
                  style={{
                    borderColor:
                      !selectedCategoryId && !offersOnly
                        ? settings.primaryColor
                        : 'rgba(156,163,175,0.25)',
                    boxShadow:
                      !selectedCategoryId && !offersOnly
                        ? `0 0 0 3px ${settings.primaryColor}25`
                        : undefined,
                  }}
                >
                  <Sparkles
                    className="w-6 h-6"
                    style={{ color: settings.primaryColor }}
                  />
                </div>
                <span className="text-xs font-bold text-center text-[#14171A] dark:text-[#F4F5F7] line-clamp-1">
                  {t.storefront.showAllCategories}
                </span>
              </button>

              {categories.map((cat) => {
                const isSelected = selectedCategoryId === cat.id;
                const catTitle = getLocalizedCategoryName(cat, lang);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`circle-cat-${cat.id}`}
                    onClick={() => {
                      setSelectedCategoryId(isSelected ? null : cat.id);
                      setOffersOnly(false);
                      navigateSection('catalog');
                    }}
                    className="group flex flex-col items-center gap-2 shrink-0 w-[76px] sm:w-[92px] cursor-pointer"
                  >
                    <div
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden border-2 transition-all bg-[#EFF1EC] dark:bg-[#1C222B] p-0.5"
                      style={{
                        borderColor: isSelected
                          ? settings.primaryColor
                          : 'rgba(156,163,175,0.25)',
                        boxShadow: isSelected
                          ? `0 0 0 3px ${settings.primaryColor}30`
                          : undefined,
                      }}
                    >
                      <SmartImage
                        src={cat.imageUrl}
                        alt={catTitle}
                        fallbackLabel={catTitle}
                        className="w-full h-full object-cover rounded-full transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <span
                      className={`text-[11px] sm:text-xs font-bold text-center leading-tight line-clamp-2 transition-colors ${
                        isSelected
                          ? 'text-[#F97316]'
                          : 'text-[#14171A] dark:text-[#F4F5F7] group-hover:text-[#F97316]'
                      }`}
                    >
                      {catTitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'promotions':
        if (isSearchingOrFiltering || activePromotions.length === 0) return null;
        return (
          <section key="promotions" className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
            <div className="mb-4">
              <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[#14171A] dark:text-[#F4F5F7]">
                {customTitle || t.storefront.promotionsTitle}
              </h2>
              {customSubtitle && (
                <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mt-0.5">
                  {customSubtitle}
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activePromotions.map((promo) => {
                const title = getLocalizedText(lang, promo.titleAr, promo.titleEn);
                const desc = getLocalizedText(lang, promo.descriptionAr, promo.descriptionEn);
                const badge = getLocalizedText(lang, promo.badgeAr, promo.badgeEn);
                return (
                  <div
                    key={promo.id}
                    className="rounded-2xl bg-white dark:bg-[#14181E] border border-black/10 dark:border-white/10 overflow-hidden grid grid-cols-1 sm:grid-cols-12 items-stretch shadow-xs"
                  >
                    <div className="sm:col-span-5 min-h-[140px] bg-[#1C222B]">
                      <SmartImage
                        src={promo.imageUrl}
                        alt={title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="sm:col-span-7 p-4 sm:p-5 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        {badge && (
                          <span
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold text-white"
                            style={{ backgroundColor: settings.primaryColor }}
                          >
                            <Tag className="w-3 h-3" />
                            <span>{badge}</span>
                          </span>
                        )}
                        <h3 className="font-display font-extrabold text-base sm:text-lg text-[#14171A] dark:text-[#F4F5F7]">
                          {title}
                        </h3>
                        {desc && (
                          <p className="text-xs sm:text-sm text-[#687078] dark:text-[#9CA3AF] line-clamp-2">
                            {desc}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (promo.categoryId) {
                            setSelectedCategoryId(promo.categoryId);
                            setOffersOnly(false);
                          } else {
                            setOffersOnly(true);
                            setSelectedCategoryId(null);
                          }
                          navigateSection('catalog');
                        }}
                        className="self-start text-xs sm:text-sm font-bold hover:underline cursor-pointer"
                        style={{ color: settings.primaryColor }}
                      >
                        {t.storefront.browseProductsCta} →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );

      case 'offers':
        if (isSearchingOrFiltering || offerProducts.length === 0) return null;
        return (
          <section key="offers" id="offers" className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
            <div className="flex items-end justify-between mb-4 gap-4">
              <div>
                <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[#14171A] dark:text-[#F4F5F7]">
                  {customTitle || t.storefront.offersTitle}
                </h2>
                {customSubtitle && (
                  <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mt-0.5">
                    {customSubtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setOffersOnly(true);
                  setSelectedCategoryId(null);
                  navigateSection('catalog');
                }}
                className="text-sm font-bold hover:underline cursor-pointer shrink-0"
                style={{ color: settings.primaryColor }}
              >
                {t.storefront.viewAllOffers}
              </button>
            </div>
            <div className={`grid ${desktopColsClass} gap-3.5 sm:gap-5`}>
              {offerProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  promotions={activePromotions}
                  categoryName={getCategoryTitle(product.categoryId)}
                  quantityInCart={cartQtyMap.get(product.id) || 0}
                  primaryColor={settings.primaryColor}
                  accentColor={settings.accentColor}
                  onSelect={setSelectedProduct}
                  onAdd={(p) => onAddToCart(p, 1)}
                  onUpdateQuantity={onUpdateCartQuantity}
                />
              ))}
            </div>
          </section>
        );

      case 'featured':
        if (isSearchingOrFiltering || featuredProducts.length === 0) return null;
        return (
          <section key="featured" className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
            <div className="mb-4">
              <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[#14171A] dark:text-[#F4F5F7]">
                {customTitle || t.storefront.featuredTitle}
              </h2>
              {customSubtitle && (
                <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mt-0.5">
                  {customSubtitle}
                </p>
              )}
            </div>
            <div className={`grid ${desktopColsClass} gap-3.5 sm:gap-5`}>
              {featuredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  promotions={activePromotions}
                  categoryName={getCategoryTitle(product.categoryId)}
                  quantityInCart={cartQtyMap.get(product.id) || 0}
                  primaryColor={settings.primaryColor}
                  accentColor={settings.accentColor}
                  onSelect={setSelectedProduct}
                  onAdd={(p) => onAddToCart(p, 1)}
                  onUpdateQuantity={onUpdateCartQuantity}
                />
              ))}
            </div>
          </section>
        );

      case 'new':
        if (isSearchingOrFiltering || newProducts.length === 0) return null;
        return (
          <section key="new" className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
            <div className="mb-4">
              <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[#14171A] dark:text-[#F4F5F7]">
                {customTitle || t.storefront.newTitle}
              </h2>
            </div>
            <div className={`grid ${desktopColsClass} gap-3.5 sm:gap-5`}>
              {newProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  promotions={activePromotions}
                  categoryName={getCategoryTitle(product.categoryId)}
                  quantityInCart={cartQtyMap.get(product.id) || 0}
                  primaryColor={settings.primaryColor}
                  accentColor={settings.accentColor}
                  onSelect={setSelectedProduct}
                  onAdd={(p) => onAddToCart(p, 1)}
                  onUpdateQuantity={onUpdateCartQuantity}
                />
              ))}
            </div>
          </section>
        );

      case 'popular':
        if (isSearchingOrFiltering || popularProducts.length === 0) return null;
        return (
          <section key="popular" className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
            <div className="mb-4">
              <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[#14171A] dark:text-[#F4F5F7]">
                {customTitle || t.storefront.popularTitle}
              </h2>
            </div>
            <div className={`grid ${desktopColsClass} gap-3.5 sm:gap-5`}>
              {popularProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  promotions={activePromotions}
                  categoryName={getCategoryTitle(product.categoryId)}
                  quantityInCart={cartQtyMap.get(product.id) || 0}
                  primaryColor={settings.primaryColor}
                  accentColor={settings.accentColor}
                  onSelect={setSelectedProduct}
                  onAdd={(p) => onAddToCart(p, 1)}
                  onUpdateQuantity={onUpdateCartQuantity}
                />
              ))}
            </div>
          </section>
        );

      case 'catalog':
        return (
          <section key="catalog" id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
            <div className="bg-white dark:bg-[#14181E] rounded-3xl border border-black/10 dark:border-white/10 p-4 sm:p-7 shadow-xs">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-black/10 dark:border-white/10">
                <div>
                  <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[#14171A] dark:text-[#F4F5F7]">
                    {selectedCategoryId
                      ? getCategoryTitle(selectedCategoryId) || customTitle
                      : offersOnly
                        ? t.storefront.catalogOffersTitle
                        : customTitle || t.storefront.catalogAllTitle}
                  </h2>
                  <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mt-1 font-tabular">
                    {loading
                      ? t.common.loading
                      : interpolate(t.storefront.showingCount, { count: filteredCatalog.length })}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 sm:flex-initial sm:w-64">
                    <Search className="w-4 h-4 text-[#687078] dark:text-[#9CA3AF] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.storefront.searchPlaceholder}
                      aria-label={t.storefront.searchPlaceholder}
                      className="w-full h-10 ps-9 pe-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]"
                    />
                  </div>

                  <label className="sr-only" htmlFor="catalog-sort">
                    {t.storefront.sortLabel}
                  </label>
                  <select
                    id="catalog-sort"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as ProductSortOption)}
                    className="h-10 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-sm font-medium text-[#14171A] dark:text-[#F4F5F7] focus:outline-none focus:border-[#F97316]"
                  >
                    <option value="default">{t.storefront.sortDefault}</option>
                    <option value="price_asc">{t.storefront.sortPriceAsc}</option>
                    <option value="price_desc">{t.storefront.sortPriceDesc}</option>
                    <option value="discount">{t.storefront.sortDiscount}</option>
                    <option value="newest">{t.storefront.sortNewest}</option>
                  </select>
                </div>
              </div>

              {/* Category Filter Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-4">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId(null);
                    setOffersOnly(false);
                  }}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    !selectedCategoryId && !offersOnly
                      ? 'text-white'
                      : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-[#F4F5F7]'
                  }`}
                  style={
                    !selectedCategoryId && !offersOnly
                      ? { backgroundColor: settings.primaryColor }
                      : undefined
                  }
                >
                  {t.common.all}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOffersOnly((prev) => !prev);
                    setSelectedCategoryId(null);
                  }}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    offersOnly
                      ? 'text-white'
                      : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-[#F4F5F7]'
                  }`}
                  style={offersOnly ? { backgroundColor: settings.accentColor } : undefined}
                >
                  {t.storefront.offersFilterTab}
                </button>

                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategoryId(cat.id);
                      setOffersOnly(false);
                    }}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      selectedCategoryId === cat.id
                        ? 'text-white'
                        : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-[#F4F5F7]'
                    }`}
                    style={
                      selectedCategoryId === cat.id
                        ? { backgroundColor: settings.primaryColor }
                        : undefined
                    }
                  >
                    {getLocalizedCategoryName(cat, lang)}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className={`grid ${desktopColsClass} gap-4 sm:gap-5 pt-4`}>
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-72 rounded-2xl bg-[#EFF1EC] dark:bg-[#1C222B] animate-pulse border border-black/10 dark:border-white/10"
                    />
                  ))}
                </div>
              ) : filteredCatalog.length === 0 ? (
                <div className="py-16 text-center max-w-md mx-auto">
                  <Sparkles className="w-10 h-10 text-[#687078]/50 dark:text-[#9CA3AF]/50 mx-auto mb-3" />
                  <h3 className="font-display font-bold text-lg text-[#14171A] dark:text-[#F4F5F7] mb-1">
                    {t.storefront.emptyTitle}
                  </h3>
                  <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mb-5">
                    {t.storefront.emptySubtitle}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategoryId(null);
                      setOffersOnly(false);
                      setSortBy('default');
                    }}
                    className="px-5 py-2.5 rounded-xl text-white text-sm font-semibold cursor-pointer"
                    style={{ backgroundColor: settings.primaryColor }}
                  >
                    {t.storefront.resetFiltersBtn}
                  </button>
                </div>
              ) : (
                <div className={`grid ${desktopColsClass} gap-3.5 sm:gap-5 pt-4`}>
                  {filteredCatalog.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      promotions={activePromotions}
                      categoryName={getCategoryTitle(product.categoryId)}
                      quantityInCart={cartQtyMap.get(product.id) || 0}
                      primaryColor={settings.primaryColor}
                      accentColor={settings.accentColor}
                      onSelect={setSelectedProduct}
                      onAdd={(p) => onAddToCart(p, 1)}
                      onUpdateQuantity={onUpdateCartQuantity}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return (
    <div
      id="top"
      dir={dir}
      className="min-h-screen flex flex-col bg-[#F6F7F4] dark:bg-[#0B0D10] text-[#14171A] dark:text-[#F4F5F7] transition-colors"
    >
      <StoreHeader
        settings={settings}
        cartCount={cartTotals.itemCount}
        cartSubtotal={cartTotals.subtotal}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenCart={() => setCartOpen(true)}
        onOpenTracking={() => setTrackingOpen(true)}
        onNavigateSection={navigateSection}
        onGoToAdmin={onGoToAdmin}
        promoDismissed={promoDismissed}
        onDismissPromo={() => setPromoDismissed(true)}
      />

      {/* Mobile Search Bar */}
      <div className="md:hidden bg-white dark:bg-[#14181E] border-b border-black/10 dark:border-white/10 px-4 py-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-[#687078] dark:text-[#9CA3AF] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim()) {
                navigateSection('catalog');
              }
            }}
            placeholder={t.storefront.mobileSearchPlaceholder}
            aria-label={t.storefront.searchPlaceholder}
            className="w-full h-10 ps-9 pe-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]"
          />
        </div>
      </div>

      <main className={`flex-1 ${cart.length > 0 ? 'pb-24' : 'pb-6'}`}>
        {/* Optional Customer Announcement */}
        {settings.showAnnouncementBar && announcementText && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-3">
            <div className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#14181E] border border-[#F97316]/35 text-xs sm:text-sm font-semibold text-center text-[#14171A] dark:text-[#F4F5F7]">
              {announcementText}
            </div>
          </div>
        )}

        {/* Online Ordering Paused Warning */}
        {settings.onlineOrderingEnabled === false && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-3">
            <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs sm:text-sm font-semibold text-center">
              {t.storefront.onlineOrderingPausedNotice}
            </div>
          </div>
        )}

        {/* Promotional Banner Carousel + Quick Delivery Strip */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6">
          <PromoCarousel
            slides={activeBanners}
            settings={settings}
            onCtaClick={handleBannerAction}
          />

          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 text-[11px] sm:text-xs">
            <div className="px-3 py-2.5 rounded-xl bg-white dark:bg-[#14181E] border border-black/10 dark:border-white/10 flex items-center justify-between gap-1.5">
              <span className="text-[#687078] dark:text-[#9CA3AF]">
                {t.storefront.deliveryFeeLabel}
              </span>
              <strong className="font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                {formatCurrency(settings.deliveryFee, lang)}
              </strong>
            </div>
            <div className="px-3 py-2.5 rounded-xl bg-white dark:bg-[#14181E] border border-black/10 dark:border-white/10 flex items-center justify-between gap-1.5">
              <span className="text-[#687078] dark:text-[#9CA3AF]">
                {t.storefront.minimumOrderLabel}
              </span>
              <strong className="font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                {formatCurrency(settings.minimumOrder, lang)}
              </strong>
            </div>
            <div className="px-3 py-2.5 rounded-xl bg-white dark:bg-[#14181E] border border-black/10 dark:border-white/10 flex items-center justify-between gap-1.5">
              <span className="text-[#687078] dark:text-[#9CA3AF]">
                {threshold > 0
                  ? t.storefront.freeDeliveryLabel
                  : t.storefront.estimatedDeliveryLabel}
              </span>
              <strong className="font-tabular text-[#F97316] text-end">
                {threshold > 0
                  ? interpolate(t.storefront.freeDeliveryOver, {
                      amount: formatCurrency(threshold, lang),
                    })
                  : estimatedDelivery || '30-45m'}
              </strong>
            </div>
            <div className="px-3 py-2.5 rounded-xl bg-white dark:bg-[#14181E] border border-black/10 dark:border-white/10 flex items-center justify-between gap-1.5">
              <span className="text-[#687078] dark:text-[#9CA3AF] shrink-0">
                {t.storefront.paymentMethodLabel}
              </span>
              <strong className="text-[#14171A] dark:text-[#F4F5F7] text-end">
                {t.common.cashOnDelivery}
              </strong>
            </div>
          </div>
        </section>

        {isUsingDemoData && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-500/30 text-amber-950 dark:text-amber-200 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
              <span>{t.storefront.demoNotice}</span>
              <button
                type="button"
                onClick={onGoToAdmin}
                className="font-bold underline hover:opacity-80 cursor-pointer shrink-0"
              >
                {t.nav.adminPortal}
              </button>
            </div>
          </div>
        )}

        {/* Ordered Homepage Sections */}
        {orderedSections.map((sec) => {
          if (!sec.visible && sec.id !== 'catalog') return null;
          const secTitle = getLocalizedText(lang, sec.titleAr, sec.titleEn);
          const secSubtitle = getLocalizedText(lang, sec.subtitleAr, sec.subtitleEn);
          return renderSection(sec.id, secTitle, secSubtitle);
        })}

        {/* Store Contact & Delivery Information */}
        <section id="contact" className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
          <div className="bg-white dark:bg-[#14181E] rounded-3xl border border-black/10 dark:border-white/10 p-6 sm:p-9 grid grid-cols-1 md:grid-cols-3 gap-6 shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center gap-2 font-display font-bold text-base text-[#14171A] dark:text-[#F4F5F7]">
                <Clock className="w-5 h-5" style={{ color: settings.primaryColor }} />
                <h3>{t.storefront.hoursTitle}</h3>
              </div>
              <p className="text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
                {openingHours}
              </p>
              <p
                className="text-xs font-semibold"
                style={{ color: settings.isOpen ? '#22C55E' : '#EF4444' }}
              >
                {settings.isOpen ? t.storefront.openNowBadge : t.storefront.closedNowBadge}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 font-display font-bold text-base text-[#14171A] dark:text-[#F4F5F7]">
                <Truck className="w-5 h-5" style={{ color: settings.primaryColor }} />
                <h3>{t.storefront.deliveryTitle}</h3>
              </div>
              <p className="text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
                {deliveryInfo}
              </p>
              <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
                {t.storefront.deliveryAreasPrefix} {settings.deliveryAreas.join(' · ')}
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2 font-display font-bold text-base text-[#14171A] dark:text-[#F4F5F7]">
                <Store className="w-5 h-5" style={{ color: settings.primaryColor }} />
                <h3>
                  {t.storefront.contactTitle} — {storeName}
                </h3>
              </div>
              <p className="text-sm text-[#687078] dark:text-[#9CA3AF] flex items-start gap-2">
                <MapPin className="w-4 h-4 shrink-0 mt-0.5 opacity-75" />
                <span>{address}</span>
              </p>
              {settings.phoneNumber && (
                <p className="text-sm text-[#14171A] dark:text-[#F4F5F7] font-mono-num flex items-center gap-2">
                  <Phone className="w-4 h-4 shrink-0 text-[#687078] dark:text-[#9CA3AF]" />
                  <span dir="ltr">{settings.phoneNumber}</span>
                </p>
              )}
              {whatsappDirectHref && !isPlaceholderWhatsApp(settings.whatsappNumber) && (
                <a
                  href={whatsappDirectHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-white text-sm font-semibold transition-opacity hover:opacity-95"
                  style={{ backgroundColor: settings.primaryColor }}
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t.storefront.whatsappContactBtn}</span>
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer
        className={`bg-white dark:bg-[#14181E] border-t border-black/10 dark:border-white/10 py-6 px-4 sm:px-6 transition-colors ${
          cart.length > 0 ? 'pb-24' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-[#687078] dark:text-[#9CA3AF]">
          <p>
            © {new Date().getFullYear()} {settings.storeNameAr} ({settings.storeNameEn}).{' '}
            {t.storefront.rightsReserved}
          </p>
          <div className="flex items-center gap-4">
            <span>{t.storefront.deliveryOnlyNotice}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              data-testid="footer-admin-link"
              onClick={onGoToAdmin}
              className="text-[#14171A] dark:text-[#F4F5F7] font-semibold hover:underline underline-offset-4 cursor-pointer"
            >
              {t.nav.adminPortal}
            </button>
          </div>
        </div>
      </footer>

      {/* Fixed Bottom Shopping Cart Bar */}
      {cart.length > 0 && (
        <div
          data-testid="fixed-bottom-cart-bar"
          className="fixed bottom-0 inset-x-0 z-30 bg-[#14181E]/95 backdrop-blur-md border-t border-white/15 px-4 py-2.5 shadow-2xl"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="flex items-center gap-3 text-start cursor-pointer min-w-0"
            >
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 relative"
                style={{ backgroundColor: settings.primaryColor }}
              >
                <ShoppingBag className="w-5 h-5" />
                <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#14171A] text-[10px] font-extrabold flex items-center justify-center font-tabular">
                  {cartTotals.itemCount}
                </span>
              </span>
              <div className="min-w-0">
                <p className="text-xs text-gray-300 truncate">
                  {interpolate(t.storefront.bottomCartItems, { count: cartTotals.itemCount })}
                  {' · '}
                  {cartTotals.freeDeliveryApplied
                    ? t.storefront.freeDeliveryLabel
                    : `${t.cart.deliveryFee}: ${formatCurrency(cartTotals.deliveryFee, lang)}`}
                </p>
                <p className="font-display font-extrabold text-sm sm:text-base text-white font-tabular">
                  {formatCurrency(cartTotals.total, lang)}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="hidden sm:inline-flex min-h-[42px] px-4 rounded-xl border border-white/20 text-white text-xs sm:text-sm font-bold hover:bg-white/10 transition-colors cursor-pointer"
              >
                {t.nav.cart}
              </button>
              <button
                type="button"
                data-testid="bottom-bar-checkout-btn"
                onClick={() => setCartOpen(true)}
                className="min-h-[42px] px-4 sm:px-5 rounded-xl text-white text-xs sm:text-sm font-extrabold transition-opacity hover:opacity-95 cursor-pointer shadow-md"
                style={{ backgroundColor: settings.primaryColor }}
              >
                {t.storefront.bottomCartCheckout}
              </button>
            </div>
          </div>
        </div>
      )}

      <ProductModal
        product={selectedProduct}
        promotions={activePromotions}
        categoryName={selectedProduct ? getCategoryTitle(selectedProduct.categoryId) : undefined}
        primaryColor={settings.primaryColor}
        accentColor={settings.accentColor}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={(prod, qty) => onAddToCart(prod, qty)}
      />

      <CartDrawer
        isOpen={cartOpen}
        items={cart}
        settings={settings}
        appliedCoupon={appliedCoupon}
        onApplyCoupon={onApplyCoupon}
        onRemoveCoupon={onRemoveCoupon}
        onClose={() => setCartOpen(false)}
        onUpdateQuantity={onUpdateCartQuantity}
        onRemoveItem={onRemoveFromCart}
        onClearCart={onClearCart}
        onProceedToCheckout={() => {
          setCartOpen(false);
          setCheckoutOpen(true);
        }}
      />

      <CheckoutModal
        isOpen={checkoutOpen}
        items={cart}
        settings={settings}
        appliedCoupon={appliedCoupon}
        onApplyCoupon={onApplyCoupon}
        onRemoveCoupon={onRemoveCoupon}
        onClose={() => setCheckoutOpen(false)}
        onOrderSuccessClearCart={onClearCart}
      />

      <OrderTrackingModal
        isOpen={trackingOpen}
        settings={settings}
        onClose={() => setTrackingOpen(false)}
        onReorderItems={(orderItems) => {
          setTrackingOpen(false);
          onReorderItems(orderItems);
        }}
      />

      <OfflineIndicator />
    </div>
  );
};
