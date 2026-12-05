import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PackageCheck,
  RotateCcw,
  Search,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { translateUnit } from '../i18n/translations';
import { trackCustomerOrder } from '../services/storeService';
import type {
  LocalOrderReceipt,
  OrderItemSnapshot,
  OrderStatus,
  StoreSettings,
  TrackedOrderView,
} from '../types/market';
import {
  formatCurrency,
  formatDateTime,
  isValidEgyptianMobile,
  normalizeEgyptianMobile,
} from '../utils/marketLogic';
import { findLocalOrderReceipt, getLocalOrderReceipts } from '../utils/orderHistory';

interface OrderTrackingModalProps {
  isOpen: boolean;
  settings: StoreSettings;
  onClose: () => void;
  onReorderItems: (items: OrderItemSnapshot[]) => void;
}

const PROGRESS_STEPS: OrderStatus[] = [
  'new',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
];

export const OrderTrackingModal: React.FC<OrderTrackingModalProps> = ({
  isOpen,
  settings,
  onClose,
  onReorderItems,
}) => {
  const { lang, dir, t } = usePreferences();
  const [orderNumber, setOrderNumber] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrderView | null>(null);
  const [isLocalPreview, setIsLocalPreview] = useState(false);
  const [recentReceipts, setRecentReceipts] = useState<LocalOrderReceipt[]>([]);
  const [reorderedNotice, setReorderedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setRecentReceipts(getLocalOrderReceipts());
    setReorderedNotice(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const runLookup = async (targetOrderNumber: string, targetPhone: string) => {
    const cleanOrder = targetOrderNumber.trim().toUpperCase();
    const cleanPhone = normalizeEgyptianMobile(targetPhone);

    if (!/^SF-\d{6}-\d{4}$/.test(cleanOrder) || !isValidEgyptianMobile(cleanPhone)) {
      setError(t.tracking.invalidInputError);
      setTrackedOrder(null);
      return;
    }

    setLoading(true);
    setError(null);
    setReorderedNotice(false);
    setIsLocalPreview(false);

    try {
      const result = await trackCustomerOrder(cleanOrder, cleanPhone);
      if (!result.configured) {
        const localMatch = findLocalOrderReceipt(cleanOrder, cleanPhone);
        if (localMatch) {
          setTrackedOrder({
            orderNumber: localMatch.orderNumber,
            status: localMatch.status,
            statusHistory: localMatch.statusHistory,
            deliveryArea: localMatch.deliveryArea,
            items: localMatch.items,
            subtotal: localMatch.subtotal,
            couponCode: localMatch.couponCode,
            couponDiscount: localMatch.couponDiscount,
            deliveryFee: localMatch.deliveryFee,
            total: localMatch.total,
            createdAt: localMatch.createdAt,
            estimatedDeliveryTimeAr: settings.estimatedDeliveryTimeAr,
            estimatedDeliveryTimeEn: settings.estimatedDeliveryTimeEn,
          });
          setIsLocalPreview(true);
          return;
        }
        setTrackedOrder(null);
        setError(t.tracking.notFoundError);
        return;
      }

      if (result.found && result.order) {
        setTrackedOrder(result.order);
        return;
      }

      setTrackedOrder(null);
      setError(
        result.errorCode === 'RATE_LIMITED'
          ? t.coupons.errors.RATE_LIMITED
          : t.tracking.notFoundError
      );
    } catch {
      setTrackedOrder(null);
      setError(t.tracking.notFoundError);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(orderNumber, customerPhone);
  };

  const handleSelectRecent = (receipt: LocalOrderReceipt) => {
    setOrderNumber(receipt.orderNumber);
    setCustomerPhone(receipt.customerPhone);
    void runLookup(receipt.orderNumber, receipt.customerPhone);
  };

  const handleReorder = () => {
    if (!trackedOrder || trackedOrder.items.length === 0) return;
    onReorderItems(trackedOrder.items);
    setReorderedNotice(true);
  };

  const currentStepIndex = trackedOrder
    ? PROGRESS_STEPS.indexOf(trackedOrder.status)
    : -1;
  const estDelivery =
    lang === 'en'
      ? trackedOrder?.estimatedDeliveryTimeEn || settings.estimatedDeliveryTimeEn
      : trackedOrder?.estimatedDeliveryTimeAr || settings.estimatedDeliveryTimeAr;

  return (
    <div
      dir={dir}
      data-testid="order-tracking-modal"
      className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-tracking-title"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-black/10 dark:border-white/10 w-full sm:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Truck className="w-5 h-5 shrink-0" style={{ color: settings.primaryColor }} />
            <div className="min-w-0">
              <h2 id="order-tracking-title" className="font-display font-bold text-lg truncate">
                {t.tracking.modalTitle}
              </h2>
              <p className="text-xs text-[#687078] dark:text-[#9CA3AF] truncate">
                {t.tracking.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 sm:p-6 space-y-5">
          {recentReceipts.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-[#687078] dark:text-[#9CA3AF] block">
                {t.tracking.recentOrdersLabel}
              </span>
              <div className="flex flex-wrap gap-2">
                {recentReceipts.slice(0, 5).map((rec) => (
                  <button
                    key={rec.orderNumber}
                    type="button"
                    onClick={() => handleSelectRecent(rec)}
                    className="px-3 py-1.5 rounded-lg border border-black/10 dark:border-white/15 bg-[#F6F7F4] dark:bg-[#1C222B] hover:border-[#F97316] text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <span className="font-mono-num">{rec.orderNumber}</span>
                    <span className="text-[#F97316] font-tabular">· {formatCurrency(rec.total, lang)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label htmlFor="track-order-number" className="block text-xs font-bold mb-1">
                {t.tracking.orderNumberLabel}
              </label>
              <input
                id="track-order-number"
                data-testid="track-order-number-input"
                type="text"
                dir={orderNumber ? 'ltr' : dir}
                required
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value.toUpperCase())}
                placeholder={t.tracking.orderNumberPlaceholder}
                className={`w-full h-11 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/15 dark:border-white/15 text-sm ${orderNumber ? 'font-mono-num text-left' : 'text-start'} focus:outline-none focus:border-[#F97316]`}
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="track-order-phone" className="block text-xs font-bold mb-1">
                {t.tracking.phoneLabel}
              </label>
              <input
                id="track-order-phone"
                data-testid="track-order-phone-input"
                type="tel"
                inputMode="tel"
                dir="ltr"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={t.tracking.phonePlaceholder}
                className="w-full h-11 px-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/15 dark:border-white/15 text-sm font-mono-num text-left focus:outline-none focus:border-[#F97316]"
              />
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                data-testid="track-order-submit-btn"
                disabled={loading}
                className="w-full h-11 px-4 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-opacity"
                style={{ backgroundColor: settings.primaryColor }}
              >
                <Search className="w-4 h-4" />
                <span>{loading ? t.tracking.searchingBtn : t.tracking.lookupBtn}</span>
              </button>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              data-testid="track-order-error"
              className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-700 dark:text-red-200 text-xs sm:text-sm flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {trackedOrder && (
            <div data-testid="track-order-result" className="space-y-4 pt-2 border-t border-black/10 dark:border-white/10">
              {isLocalPreview && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs font-semibold">
                  {t.tracking.demoLocalNote}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10">
                <div>
                  <span className="font-mono-num font-extrabold text-base text-[#F97316]">
                    {trackedOrder.orderNumber}
                  </span>
                  {trackedOrder.createdAt && (
                    <span className="block text-xs text-[#687078] dark:text-[#9CA3AF] font-tabular mt-0.5">
                      {formatDateTime(trackedOrder.createdAt, lang)}
                    </span>
                  )}
                </div>
                <span
                  className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                    trackedOrder.status === 'cancelled'
                      ? 'bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/30'
                      : trackedOrder.status === 'delivered'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {t.orderStatus[trackedOrder.status]}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10">
                  <span className="text-[#687078] dark:text-[#9CA3AF] block mb-0.5">
                    {t.tracking.deliveryAreaLabel}
                  </span>
                  <strong className="text-sm">{trackedOrder.deliveryArea}</strong>
                </div>
                {estDelivery && (
                  <div className="p-3 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10">
                    <span className="text-[#687078] dark:text-[#9CA3AF] block mb-0.5">
                      {t.tracking.estimatedTimeLabel}
                    </span>
                    <strong className="text-sm">{estDelivery}</strong>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="font-display font-bold text-sm flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#F97316]" />
                  <span>{t.tracking.statusTimelineTitle}</span>
                </h3>

                {trackedOrder.status === 'cancelled' ? (
                  <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs font-bold flex items-center gap-2">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>{t.orderStatus.cancelled}</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {PROGRESS_STEPS.map((step, idx) => {
                      const done = currentStepIndex >= idx;
                      const matchedHistory = trackedOrder.statusHistory.find(
                        (h) => h.status === step
                      );
                      return (
                        <div
                          key={step}
                          className={`p-2.5 rounded-xl border text-center space-y-1 ${
                            done
                              ? 'border-[#22C55E]/40 bg-[#22C55E]/10'
                              : 'border-black/10 dark:border-white/10 bg-[#F6F7F4] dark:bg-[#1C222B] opacity-60'
                          }`}
                        >
                          <div className="flex justify-center">
                            {done ? (
                              <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
                            ) : (
                              <PackageCheck className="w-4 h-4 text-[#687078]" />
                            )}
                          </div>
                          <span className="block text-[11px] font-bold leading-tight">
                            {t.orderStatus[step]}
                          </span>
                          {matchedHistory && (
                            <span className="block text-[10px] text-[#687078] dark:text-[#9CA3AF] font-tabular">
                              {formatDateTime(matchedHistory.updatedAt, lang)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="font-display font-bold text-sm">{t.tracking.itemsTitle}</h3>
                <ul className="divide-y divide-black/10 dark:divide-white/10 border border-black/10 dark:border-white/10 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] px-3.5 text-xs">
                  {trackedOrder.items.map((item, idx) => (
                    <li key={`${item.productId}-${idx}`} className="py-2.5 flex justify-between gap-2">
                      <span>
                        <strong>{item.name}</strong> × {item.quantity}{' '}
                        {translateUnit(item.unit, lang)}
                      </span>
                      <span className="font-bold font-tabular shrink-0">
                        {formatCurrency(item.lineTotal, lang)}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="p-3.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 space-y-1 text-xs sm:text-sm">
                  <div className="flex justify-between text-[#687078] dark:text-[#9CA3AF]">
                    <span>{t.cart.subtotal}</span>
                    <span className="font-tabular">{formatCurrency(trackedOrder.subtotal, lang)}</span>
                  </div>
                  {Number(trackedOrder.couponDiscount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                      <span>
                        {t.coupons.discountLabel}
                        {trackedOrder.couponCode ? ` (${trackedOrder.couponCode})` : ''}
                      </span>
                      <span className="font-tabular">
                        -{formatCurrency(Number(trackedOrder.couponDiscount), lang)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#687078] dark:text-[#9CA3AF]">
                    <span>{t.cart.deliveryFee}</span>
                    <span className="font-tabular">
                      {trackedOrder.deliveryFee === 0
                        ? t.cart.freeLabel
                        : formatCurrency(trackedOrder.deliveryFee, lang)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-black/10 dark:border-white/10 font-extrabold text-sm sm:text-base">
                    <span>{t.cart.finalTotal}</span>
                    <span className="font-tabular text-[#F97316]">
                      {formatCurrency(trackedOrder.total, lang)}
                    </span>
                  </div>
                </div>
              </div>

              {reorderedNotice && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                  {t.tracking.reorderedToast}
                </div>
              )}

              <button
                type="button"
                data-testid="track-reorder-btn"
                onClick={handleReorder}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-95"
                style={{ backgroundColor: settings.primaryColor }}
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t.tracking.reorderBtn}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
