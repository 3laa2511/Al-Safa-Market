import React, { useState } from 'react';
import { Minus, Plus, ShoppingBag, Tag, Trash2, Truck, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { interpolate, translateUnit } from '../i18n/translations';
import { validateCouponCodePreview } from '../services/storeService';
import type { AppliedCouponPreview, CartItem, StoreSettings } from '../types/market';
import {
  calculateCartTotals,
  formatCurrency,
  getEffectivePrice,
  getLocalizedCartItemName,
} from '../utils/marketLogic';
import { SmartImage } from './SmartImage';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  settings: StoreSettings;
  appliedCoupon?: AppliedCouponPreview | null;
  onApplyCoupon?: (coupon: AppliedCouponPreview) => void;
  onRemoveCoupon?: () => void;
  onClose: () => void;
  onUpdateQuantity: (productId: string, nextQty: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onProceedToCheckout: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  items,
  settings,
  appliedCoupon = null,
  onApplyCoupon,
  onRemoveCoupon,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onProceedToCheckout,
}) => {
  const { lang, dir, t } = usePreferences();
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  if (!isOpen) return null;

  const totals = calculateCartTotals(items, settings, appliedCoupon);
  const threshold = Math.max(0, Number(settings.freeDeliveryThreshold) || 0);
  const freeProgressPercent =
    threshold > 0 ? Math.min(100, Math.round((totals.subtotal / threshold) * 100)) : 0;
  const orderingAllowed = settings.isOpen && settings.onlineOrderingEnabled !== false;

  const resolveCouponReason = (reason?: string, minOrderAmount?: number): string => {
    const errors = t.coupons.errors;
    switch (reason) {
      case 'COUPON_NOT_FOUND':
        return errors.COUPON_NOT_FOUND;
      case 'COUPON_INACTIVE':
        return errors.COUPON_INACTIVE;
      case 'COUPON_NOT_STARTED':
        return errors.COUPON_NOT_STARTED;
      case 'COUPON_EXPIRED':
        return errors.COUPON_EXPIRED;
      case 'COUPON_USAGE_LIMIT':
        return errors.COUPON_USAGE_LIMIT;
      case 'COUPON_MIN_ORDER_NOT_MET':
        return interpolate(errors.COUPON_MIN_ORDER_NOT_MET, {
          min: formatCurrency(Number(minOrderAmount || 0), lang),
        });
      case 'RATE_LIMITED':
        return errors.RATE_LIMITED;
      default:
        return errors.GENERIC;
    }
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code || couponLoading) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const preview = await validateCouponCodePreview(code, totals.subtotal);
      if (preview.valid) {
        onApplyCoupon?.(preview);
        setCouponInput('');
        setCouponError(null);
      } else {
        setCouponError(resolveCouponReason(preview.reason, preview.minOrderAmount));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('RATE_LIMITED')) {
        setCouponError(t.coupons.errors.RATE_LIMITED);
      } else {
        setCouponError(t.coupons.errors.GENERIC);
      }
    } finally {
      setCouponLoading(false);
    }
  };

  const belowCouponMin =
    Boolean(appliedCoupon?.valid) &&
    totals.subtotal < Math.max(0, Number(appliedCoupon?.minOrderAmount) || 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border-s border-black/10 dark:border-white/10 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-black/10 dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-5 h-5" style={{ color: settings.primaryColor }} />
            <h2 id="cart-drawer-title" className="font-display font-bold text-lg">
              {t.cart.title} ({totals.itemCount})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="text-xs font-semibold text-[#687078] dark:text-[#9CA3AF] hover:text-red-500 px-2 py-1 rounded cursor-pointer"
              >
                {t.cart.clearBtn}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.common.close}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <ShoppingBag className="w-12 h-12 text-[#687078]/40 dark:text-[#9CA3AF]/40 mb-3" />
              <p className="font-display font-bold text-base mb-1">{t.cart.emptyTitle}</p>
              <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mb-6">
                {t.cart.emptySubtitle}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl text-white text-sm font-semibold cursor-pointer"
                style={{ backgroundColor: settings.primaryColor }}
              >
                {t.cart.browseBtn}
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-black/10 dark:divide-white/10">
              {items.map((item) => {
                const unitPrice =
                  typeof item.effectiveUnitPrice === 'number' && item.effectiveUnitPrice > 0
                    ? item.effectiveUnitPrice
                    : getEffectivePrice({
                        price: item.price,
                        salePrice: item.salePrice,
                      });
                const displayName = getLocalizedCartItemName(item, lang);
                const displayUnit = translateUnit(item.unit, lang);
                return (
                  <li key={item.productId} className="py-4 flex gap-3 items-start">
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#EFF1EC] dark:bg-[#1C222B] shrink-0">
                      <SmartImage
                        src={item.imageUrl}
                        alt={displayName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-display font-bold text-sm truncate">{displayName}</h3>
                      <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5 font-tabular">
                        {formatCurrency(unitPrice, lang)} / {displayUnit}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/15 rounded-lg p-0.5">
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.productId, item.quantity - 1)}
                            aria-label={`- ${displayName}`}
                            className="w-8 h-8 rounded flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="min-w-[24px] text-center text-sm font-bold font-tabular">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.productId, item.quantity + 1)}
                            aria-label={`+ ${displayName}`}
                            className="w-8 h-8 rounded flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm font-tabular">
                            {formatCurrency(unitPrice * item.quantity, lang)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.productId)}
                            aria-label={`${t.common.delete} ${displayName}`}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-black/10 dark:border-white/10 p-5 bg-[#F6F7F4] dark:bg-[#1C222B] space-y-3">
            {threshold > 0 && (
              <div className="p-3 rounded-xl bg-white dark:bg-[#14181E] border border-black/8 dark:border-white/10 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Truck className="w-4 h-4 shrink-0" style={{ color: settings.primaryColor }} />
                  <span>
                    {totals.freeDeliveryApplied
                      ? t.storefront.freeDeliveryUnlocked
                      : interpolate(t.storefront.freeDeliveryProgress, {
                          remaining: formatCurrency(totals.amountRemainingForFreeDelivery, lang),
                        })}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${freeProgressPercent}%`,
                      backgroundColor: totals.freeDeliveryApplied
                        ? '#22C55E'
                        : settings.primaryColor,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Promo Coupon Box */}
            {onApplyCoupon && (
              <div className="p-3 rounded-xl bg-white dark:bg-[#14181E] border border-black/8 dark:border-white/10 space-y-2">
                {appliedCoupon && appliedCoupon.valid ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        data-testid="applied-coupon-badge"
                        className={`inline-flex items-center gap-1.5 font-bold ${
                          belowCouponMin
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        <Tag className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {interpolate(t.coupons.appliedBadge, { code: appliedCoupon.code })}
                        </span>
                      </span>
                      <button
                        type="button"
                        data-testid="remove-coupon-btn"
                        onClick={() => {
                          onRemoveCoupon?.();
                          setCouponError(null);
                        }}
                        className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                      >
                        {t.coupons.removeBtn}
                      </button>
                    </div>
                    {belowCouponMin && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                        {interpolate(t.coupons.errors.COUPON_MIN_ORDER_NOT_MET, {
                          min: formatCurrency(appliedCoupon.minOrderAmount, lang),
                        })}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cart-coupon-input"
                      className="text-xs font-bold flex items-center gap-1.5 text-[#14171A] dark:text-[#F4F5F7]"
                    >
                      <Tag className="w-3.5 h-3.5 text-[#F97316]" />
                      <span>{t.coupons.title}</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cart-coupon-input"
                        data-testid="coupon-code-input"
                        type="text"
                        dir={couponInput ? 'ltr' : dir}
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(e.target.value.toUpperCase());
                          if (couponError) setCouponError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleApplyCoupon();
                          }
                        }}
                        placeholder={t.coupons.inputPlaceholder}
                        className={`flex-1 h-9 px-2.5 rounded-lg bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/15 dark:border-white/15 text-xs ${couponInput ? 'font-mono-num text-left' : 'text-start'} focus:outline-none focus:border-[#F97316]`}
                      />
                      <button
                        type="button"
                        data-testid="apply-coupon-btn"
                        disabled={!couponInput.trim() || couponLoading}
                        onClick={handleApplyCoupon}
                        className="h-9 px-3 rounded-lg text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
                        style={{ backgroundColor: settings.primaryColor }}
                      >
                        {couponLoading ? t.coupons.applyingBtn : t.coupons.applyBtn}
                      </button>
                    </div>
                    {couponError ? (
                      <p data-testid="coupon-error-msg" className="text-[11px] text-red-500 font-semibold">
                        {couponError}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#687078] dark:text-[#9CA3AF]">
                        {t.coupons.demoHint}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {!totals.meetsMinimumOrder && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/40 text-amber-900 dark:text-amber-200 text-xs font-medium">
                {interpolate(t.cart.minimumOrderWarning, {
                  min: formatCurrency(settings.minimumOrder, lang),
                  remaining: formatCurrency(totals.amountRemainingForMinimum, lang),
                })}
              </div>
            )}

            {!settings.isOpen && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-800 dark:text-red-200 text-xs font-medium">
                {t.cart.storeClosedWarning}
              </div>
            )}

            {settings.isOpen && settings.onlineOrderingEnabled === false && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/40 text-amber-900 dark:text-amber-200 text-xs font-medium">
                {t.cart.orderingPausedWarning}
              </div>
            )}

            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-[#687078] dark:text-[#9CA3AF]">
                <span>{t.cart.subtotal}</span>
                <span className="font-semibold font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                  {formatCurrency(totals.subtotal, lang)}
                </span>
              </div>
              {totals.couponDiscount > 0 && (
                <div
                  data-testid="cart-coupon-discount-row"
                  className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 font-semibold"
                >
                  <span>
                    {t.coupons.discountLabel} ({totals.couponCode})
                  </span>
                  <span className="font-tabular">
                    -{formatCurrency(totals.couponDiscount, lang)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[#687078] dark:text-[#9CA3AF]">
                <span>{t.cart.deliveryFee}</span>
                <span className="font-semibold font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                  {totals.freeDeliveryApplied
                    ? t.cart.freeLabel
                    : formatCurrency(totals.deliveryFee, lang)}
                </span>
              </div>
              <div className="pt-2 border-t border-black/10 dark:border-white/10 flex items-center justify-between text-base font-extrabold">
                <span>
                  {t.cart.finalTotal} ({t.common.cashOnDelivery})
                </span>
                <span data-testid="cart-final-total" className="font-tabular">
                  {formatCurrency(totals.total, lang)}
                </span>
              </div>
            </div>

            <button
              type="button"
              data-testid="proceed-checkout-btn"
              disabled={!totals.meetsMinimumOrder || !orderingAllowed}
              onClick={onProceedToCheckout}
              className="w-full min-h-[48px] rounded-xl text-white font-bold text-sm transition-opacity hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              style={{ backgroundColor: settings.primaryColor }}
            >
              {t.cart.checkoutBtn}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
