import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { interpolate, translateUnit } from '../i18n/translations';
import type { Product, Promotion } from '../types/market';
import {
  formatCurrency,
  getEffectiveProductDiscount,
  getLocalizedProductName,
} from '../utils/marketLogic';
import { SmartImage } from './SmartImage';

interface ProductCardProps {
  product: Product;
  promotions?: Promotion[];
  categoryName?: string;
  quantityInCart: number;
  primaryColor: string;
  accentColor: string;
  onSelect: (product: Product) => void;
  onAdd: (product: Product) => void;
  onUpdateQuantity: (productId: string, nextQty: number) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  promotions = [],
  categoryName,
  quantityInCart,
  primaryColor,
  accentColor,
  onSelect,
  onAdd,
  onUpdateQuantity,
}) => {
  const { lang, resolvedTheme, t } = usePreferences();
  const pricing = getEffectiveProductDiscount(product, promotions);
  const displayName = getLocalizedProductName(product, lang);
  const displayUnit = product.packageSize?.trim()
    ? product.packageSize.trim()
    : translateUnit(product.unit, lang);
  const availableTextColor = resolvedTheme === 'dark' ? '#22C55E' : '#16A34A';

  return (
    <article className="group bg-white dark:bg-[#14181E] rounded-2xl border border-black/10 dark:border-white/10 overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg dark:hover:border-[#F97316]/45">
      <button
        type="button"
        onClick={() => onSelect(product)}
        className="relative block w-full aspect-[4/3] bg-[#EFF1EC] dark:bg-[#1C222B] overflow-hidden text-start cursor-pointer focus-visible:outline-2"
        aria-label={displayName}
      >
        <SmartImage
          src={product.imageUrl}
          alt={displayName}
          fallbackLabel={displayName}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
        {pricing.hasDiscount && (
          <span
            className="absolute top-2.5 start-2.5 px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-white shadow-xs font-tabular"
            style={{ backgroundColor: accentColor || primaryColor }}
          >
            {interpolate(t.storefront.discountTag, { percent: pricing.discountPercent })}
          </span>
        )}
        {!pricing.hasDiscount && product.isNew && (
          <span className="absolute top-2.5 start-2.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#14181E]/85 text-white border border-white/15">
            {t.storefront.newBadge}
          </span>
        )}
      </button>

      <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5 sm:gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#687078] dark:text-[#9CA3AF] mb-1.5 truncate">
            {categoryName && <span className="truncate">{categoryName}</span>}
            {categoryName && <span aria-hidden="true">·</span>}
            <span className="shrink-0">{displayUnit}</span>
            <span aria-hidden="true">·</span>
            <span
              className="font-semibold shrink-0"
              style={{
                color: product.isAvailable
                  ? availableTextColor
                  : resolvedTheme === 'dark'
                    ? '#9CA3AF'
                    : '#687078',
              }}
            >
              {product.isAvailable ? t.common.available : t.common.unavailable}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onSelect(product)}
            className="text-start w-full cursor-pointer"
          >
            <h3 className="font-display font-bold text-sm sm:text-[15px] text-[#14171A] dark:text-[#F4F5F7] leading-snug line-clamp-2 group-hover:text-[#F97316] transition-colors">
              {displayName}
            </h3>
          </button>
        </div>

        <div className="pt-2.5 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex flex-col shrink-0">
            <span className="font-display font-extrabold text-sm sm:text-base text-[#14171A] dark:text-[#F4F5F7] font-tabular whitespace-nowrap">
              {formatCurrency(pricing.finalPrice, lang)}
            </span>
            {pricing.hasDiscount && (
              <span className="text-[11px] text-[#687078] dark:text-[#9CA3AF] line-through font-tabular whitespace-nowrap">
                {formatCurrency(pricing.originalPrice, lang)}
              </span>
            )}
          </div>

          {!product.isAvailable ? (
            <span className="text-xs font-semibold text-[#687078] dark:text-[#9CA3AF] px-2 py-2 shrink-0">
              {t.common.unavailable}
            </span>
          ) : quantityInCart > 0 ? (
            <div
              className="flex items-center gap-0.5 rounded-xl border p-0.5 bg-[#F6F7F4] dark:bg-[#1C222B] shrink-0"
              style={{ borderColor: primaryColor }}
            >
              <button
                type="button"
                onClick={() => onUpdateQuantity(product.id, quantityInCart - 1)}
                aria-label={`- ${displayName}`}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center text-[#14171A] dark:text-[#F4F5F7] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-[18px] sm:min-w-[22px] text-center font-bold text-xs sm:text-sm font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                {quantityInCart}
              </span>
              <button
                type="button"
                onClick={() => onUpdateQuantity(product.id, quantityInCart + 1)}
                aria-label={`+ ${displayName}`}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center text-white transition-opacity hover:opacity-90 cursor-pointer"
                style={{ backgroundColor: primaryColor }}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAdd(product)}
              aria-label={`${t.storefront.addToCartBtn} ${displayName}`}
              className="min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-white text-xs sm:text-sm font-bold flex items-center gap-1 transition-all hover:opacity-95 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              style={{ backgroundColor: primaryColor }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.storefront.addToCartBtn}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
