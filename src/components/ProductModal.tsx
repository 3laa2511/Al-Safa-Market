import React, { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { interpolate, translateUnit } from '../i18n/translations';
import type { Product, Promotion } from '../types/market';
import {
  formatCurrency,
  getEffectiveProductDiscount,
  getLocalizedProductDescription,
  getLocalizedProductName,
} from '../utils/marketLogic';
import { SmartImage } from './SmartImage';

interface ProductModalProps {
  product: Product | null;
  promotions?: Promotion[];
  categoryName?: string;
  primaryColor: string;
  accentColor: string;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number) => void;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  product,
  promotions = [],
  categoryName,
  primaryColor,
  accentColor,
  onClose,
  onAddToCart,
}) => {
  const { lang, resolvedTheme, t } = usePreferences();
  const [quantity, setQuantity] = useState(1);
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);

  useEffect(() => {
    setQuantity(1);
    setSelectedImageIdx(0);
  }, [product?.id]);

  const gallery = useMemo(() => {
    if (!product) return [];
    const list: string[] = [];
    if (product.imageUrl) list.push(product.imageUrl);
    if (Array.isArray(product.galleryImages)) {
      for (const item of product.galleryImages) {
        if (item.url && !list.includes(item.url)) {
          list.push(item.url);
        }
      }
    }
    return list;
  }, [product]);

  if (!product) return null;

  const pricing = getEffectiveProductDiscount(product, promotions);
  const displayName = getLocalizedProductName(product, lang);
  const displayDesc = getLocalizedProductDescription(product, lang);
  const displayUnit = translateUnit(product.unit, lang);
  const activeSrc = gallery[selectedImageIdx] || product.imageUrl;

  const handleConfirm = () => {
    onAddToCart(product, quantity);
    setQuantity(1);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-black/10 dark:border-white/10 w-full sm:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-black/10 dark:border-white/10">
          <div className="text-xs text-[#687078] dark:text-[#9CA3AF] flex items-center gap-1.5">
            {categoryName && <span>{categoryName}</span>}
            {categoryName && <span aria-hidden="true">·</span>}
            <span>{displayUnit}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
          <div className="space-y-2.5">
            <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-[#EFF1EC] dark:bg-[#1C222B]">
              <SmartImage
                src={activeSrc}
                alt={displayName}
                fallbackLabel={displayName}
                className="w-full h-full object-cover"
              />
              {pricing.hasDiscount && (
                <span
                  className="absolute top-3 start-3 px-2.5 py-1 rounded-lg text-xs font-bold text-white font-tabular"
                  style={{ backgroundColor: accentColor || primaryColor }}
                >
                  {interpolate(t.storefront.discountTag, { percent: pricing.discountPercent })}
                </span>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                      selectedImageIdx === idx
                        ? 'border-[#F97316]'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <SmartImage src={imgUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4">
            <div>
              <h2
                id="pdp-title"
                className="font-display font-extrabold text-xl text-[#14171A] dark:text-[#F4F5F7]"
              >
                {displayName}
              </h2>
              <p className="text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed mt-2">
                {displayDesc || t.productModal.defaultDescription}
              </p>
              {(product.sku || product.packageSize) && (
                <div className="mt-2.5 flex flex-wrap gap-3 text-xs text-[#687078] dark:text-[#9CA3AF]">
                  {product.packageSize && (
                    <span>
                      {t.productModal.packageSizeLabel}{' '}
                      <strong className="text-[#14171A] dark:text-[#F4F5F7]">
                        {product.packageSize}
                      </strong>
                    </span>
                  )}
                  {product.sku && (
                    <span>
                      {t.productModal.skuLabel}{' '}
                      <span dir="ltr" className="font-mono-num">
                        {product.sku}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="py-3 border-y border-black/10 dark:border-white/10 flex items-baseline justify-between gap-2">
              <div>
                <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block mb-0.5">
                  {t.productModal.unitPriceLabel} ({displayUnit})
                </span>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-display font-extrabold text-2xl text-[#14171A] dark:text-[#F4F5F7] font-tabular">
                    {formatCurrency(pricing.finalPrice, lang)}
                  </span>
                  {pricing.hasDiscount && (
                    <span className="text-sm text-[#687078] dark:text-[#9CA3AF] line-through font-tabular">
                      {formatCurrency(pricing.originalPrice, lang)}
                    </span>
                  )}
                </div>
              </div>
              <div className="text-end">
                <span
                  className="text-xs font-semibold block"
                  style={{
                    color: product.isAvailable
                      ? '#22C55E'
                      : resolvedTheme === 'dark'
                        ? '#9CA3AF'
                        : '#687078',
                  }}
                >
                  {product.isAvailable
                    ? t.productModal.availableForOrder
                    : t.productModal.currentlyUnavailable}
                </span>
                {product.trackStock &&
                  typeof product.stockQuantity === 'number' &&
                  product.stockQuantity > 0 && (
                    <span className="text-[11px] text-[#687078] dark:text-[#9CA3AF] font-tabular">
                      {interpolate(t.productModal.stockRemaining, {
                        count: product.stockQuantity,
                      })}
                    </span>
                  )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-[#14171A] dark:text-[#F4F5F7]">
                {t.productModal.quantityLabel}:
              </span>
              <div className="flex items-center gap-2 bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/15 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="-"
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-[#14171A] dark:text-[#F4F5F7] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="min-w-[32px] text-center font-bold text-base font-tabular">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(50, q + 1))}
                  aria-label="+"
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-[#14171A] dark:text-[#F4F5F7] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={!product.isAvailable}
              onClick={handleConfirm}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-95 disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: primaryColor }}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>
                {t.productModal.addWithTotal} · {formatCurrency(pricing.finalPrice * quantity, lang)}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
