import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { interpolate } from '../i18n/translations';
import type { CartItem, CheckoutFormInput, Order, StoreSettings } from '../types/market';
import {
  buildOrderSnapshot,
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  calculateCartTotals,
  formatCurrency,
  generateOrderNumber,
  getEffectivePrice,
  getLocalizedCartItemName,
  isPlaceholderWhatsApp,
  resolveOrderSubmitError,
  validateCheckoutInput,
} from '../utils/marketLogic';
import { createPublicOrder } from '../firebase/firestoreService';
import {
  CLOUD_FUNCTIONS_ENABLED,
  submitOrderViaFunction,
  TRUSTED_ORDER_FUNCTION_READY,
} from '../firebase/functionsService';

interface CheckoutModalProps {
  isOpen: boolean;
  items: CartItem[];
  settings: StoreSettings;
  onClose: () => void;
  onOrderSuccessClearCart: () => void;
}

interface CompletedOrderState {
  order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>;
  whatsappMessage: string;
  whatsappUrl: string | null;
  emailSent: boolean | null;
  serverVerified: boolean;
}

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#1C222B] border border-black/15 dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316] transition-colors';

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  items,
  settings,
  onClose,
  onOrderSuccessClearCart,
}) => {
  const { lang, t } = usePreferences();
  const [form, setForm] = useState<CheckoutFormInput>({
    customerName: '',
    customerPhone: '',
    deliveryArea: settings.deliveryAreas[0] || '',
    deliveryAddress: '',
    landmark: '',
    preferredDeliveryTime: '',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completed, setCompleted] = useState<CompletedOrderState | null>(null);
  const [copied, setCopied] = useState(false);
  const idempotencyStateRef = useRef<{ signature: string; key: string } | null>(null);

  const cartSignature = useMemo(
    () =>
      items
        .map((i) => `${i.productId}:${i.quantity}`)
        .sort()
        .join('|'),
    [items]
  );

  if (!isOpen) return null;

  const totals = calculateCartTotals(items, settings);
  const activeStoreName = lang === 'en' ? settings.storeNameEn : settings.storeNameAr;

  const handleFieldChange = (field: keyof CheckoutFormInput, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const effectiveArea = form.deliveryArea || settings.deliveryAreas[0] || '';
    const candidateInput: CheckoutFormInput = { ...form, deliveryArea: effectiveArea };
    const validation = validateCheckoutInput(candidateInput, items, settings, lang);

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    if (
      !idempotencyStateRef.current ||
      idempotencyStateRef.current.signature !== cartSignature
    ) {
      idempotencyStateRef.current = {
        signature: cartSignature,
        key: makeIdempotencyKey(),
      };
    }
    const stableIdempotencyKey = idempotencyStateRef.current.key;

    try {
      let orderSnapshot: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>;
      let serverVerified = false;

      if (CLOUD_FUNCTIONS_ENABLED) {
        if (!TRUSTED_ORDER_FUNCTION_READY) {
          throw new Error('CLOUD_FUNCTIONS_DISABLED');
        }
        const result = await submitOrderViaFunction({
          idempotencyKey: stableIdempotencyKey,
          input: candidateInput,
          normalizedPhone: validation.normalizedPhone,
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          lang,
        });
        serverVerified = true;
        orderSnapshot = {
          orderNumber: result.orderNumber,
          customerName: candidateInput.customerName.trim(),
          customerPhone: validation.normalizedPhone,
          deliveryArea: candidateInput.deliveryArea.trim(),
          deliveryAddress: candidateInput.deliveryAddress.trim(),
          landmark: candidateInput.landmark.trim(),
          preferredDeliveryTime: candidateInput.preferredDeliveryTime.trim(),
          notes: candidateInput.notes.trim(),
          items: result.items,
          subtotal: result.subtotal,
          deliveryFee: result.deliveryFee,
          total: result.total,
          pricingSource: 'server',
          paymentMethod: 'cash_on_delivery',
          status: 'new',
          statusHistory: [
            {
              status: 'new',
              updatedAt: new Date().toISOString(),
            },
          ],
        };
      } else {
        const orderNumber = generateOrderNumber();
        orderSnapshot = buildOrderSnapshot({
          orderNumber,
          input: candidateInput,
          normalizedPhone: validation.normalizedPhone,
          items,
          deliveryFee: settings.deliveryFee,
          freeDeliveryThreshold: settings.freeDeliveryThreshold,
          lang,
        });
        await createPublicOrder(orderSnapshot);
      }

      const whatsappMessage = buildWhatsAppOrderMessage(orderSnapshot, activeStoreName, lang);
      const whatsappUrl = buildWhatsAppUrl(settings.whatsappNumber, whatsappMessage);

      let emailSent: boolean | null = null;
      try {
        const notifyRes = await fetch('/api/orders/notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...orderSnapshot,
            storeNameAr: settings.storeNameAr,
          }),
        });
        if (notifyRes.ok) {
          const notifyData = (await notifyRes.json()) as { sent?: boolean };
          emailSent = Boolean(notifyData.sent);
        } else {
          emailSent = false;
        }
      } catch {
        emailSent = false;
      }

      idempotencyStateRef.current = null;
      setCompleted({
        order: orderSnapshot,
        whatsappMessage,
        whatsappUrl,
        emailSent,
        serverVerified,
      });
      onOrderSuccessClearCart();

      if (whatsappUrl) {
        const link = document.createElement('a');
        link.href = whatsappUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err) {
      console.error('Order submission error:', err);
      setSubmitError(resolveOrderSubmitError(err, lang));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyDetails = async () => {
    if (!completed) return;
    try {
      await navigator.clipboard.writeText(completed.whatsappMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleResetAndClose = () => {
    idempotencyStateRef.current = null;
    setCompleted(null);
    setErrors({});
    setSubmitError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-black/10 dark:border-white/10 w-full sm:max-w-3xl sm:rounded-2xl rounded-t-2xl overflow-hidden shadow-2xl max-h-[94vh] flex flex-col">
        <div className="px-5 py-4 border-b border-black/10 dark:border-white/10 flex items-center justify-between">
          <h2 id="checkout-modal-title" className="font-display font-bold text-lg">
            {completed ? t.checkout.successModalTitle : t.checkout.modalTitle}
          </h2>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label={t.common.close}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#687078] dark:text-[#9CA3AF] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 sm:p-6">
          {completed ? (
            <div className="space-y-5">
              <div className="p-5 rounded-2xl bg-[#22C55E]/10 border border-[#22C55E]/25 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 shrink-0 mt-0.5 text-[#22C55E]" />
                <div className="space-y-1">
                  <p className="font-display font-bold text-base">
                    {t.checkout.savedBannerTitle} — {activeStoreName}
                  </p>
                  <p className="text-sm text-[#687078] dark:text-[#9CA3AF]">
                    {t.checkout.orderNumberLabel}{' '}
                    <strong className="font-mono-num text-base text-[#F97316]">
                      {completed.order.orderNumber}
                    </strong>
                  </p>
                  {completed.serverVerified && (
                    <p className="text-xs text-[#22C55E] inline-flex items-center gap-1 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{t.checkout.serverPricingVerified}</span>
                    </p>
                  )}
                </div>
              </div>

              {completed.whatsappUrl && !isPlaceholderWhatsApp(settings.whatsappNumber) ? (
                <>
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/40 text-amber-950 dark:text-amber-200 text-sm leading-relaxed">
                    {t.checkout.whatsappInstruction}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <a
                      href={completed.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[48px] px-5 py-3 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 transition-opacity hover:opacity-95"
                      style={{ backgroundColor: '#25D366' }}
                    >
                      <MessageCircle className="w-5 h-5" />
                      <span>{t.checkout.openWhatsappBtn}</span>
                      <ExternalLink className="w-4 h-4" />
                    </a>

                    <button
                      type="button"
                      onClick={handleCopyDetails}
                      className="min-h-[48px] px-5 py-3 rounded-xl border border-black/15 dark:border-white/15 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      <span>{copied ? t.checkout.copiedBtn : t.checkout.copyDetailsBtn}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
                    {interpolate(t.checkout.placeholderWhatsappNotice, {
                      orderNumber: completed.order.orderNumber,
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyDetails}
                    className="w-full min-h-[44px] px-5 py-2.5 rounded-xl border border-black/15 dark:border-white/15 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>{copied ? t.checkout.copiedBtn : t.checkout.copyDetailsBtn}</span>
                  </button>
                </div>
              )}

              <div className="border border-black/10 dark:border-white/10 rounded-2xl p-4 bg-[#F6F7F4] dark:bg-[#1C222B] space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-[#687078] dark:text-[#9CA3AF]">{t.admin.orders.colCustomer}:</span>
                  <span className="font-semibold">{completed.order.customerName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#687078] dark:text-[#9CA3AF]">{t.admin.orders.colPhone}:</span>
                  <span className="font-mono-num font-semibold" dir="ltr">
                    {completed.order.customerPhone}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#687078] dark:text-[#9CA3AF]">
                    {t.checkout.areaLabel.replace('*', '').trim()}:
                  </span>
                  <span className="font-semibold text-end">
                    {completed.order.deliveryArea} — {completed.order.deliveryAddress}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-black/10 dark:border-white/10 font-bold text-base">
                  <span>
                    {t.cart.finalTotal} ({t.common.cashOnDelivery}):
                  </span>
                  <span className="font-tabular">{formatCurrency(completed.order.total, lang)}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleResetAndClose}
                className="w-full min-h-[44px] rounded-xl text-white font-semibold text-sm cursor-pointer"
                style={{ backgroundColor: settings.primaryColor }}
              >
                {t.checkout.backToShoppingBtn}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              <div className="lg:col-span-3 space-y-4">
                {(submitError || errors.storeClosed || errors.cart || errors.minimumOrder) && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-800 dark:text-red-200 text-sm flex items-start gap-2"
                  >
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                    <span>
                      {submitError || errors.storeClosed || errors.cart || errors.minimumOrder}
                    </span>
                  </div>
                )}

                <div>
                  <label htmlFor="chk-name" className="block text-sm font-semibold mb-1">
                    {t.checkout.fullNameLabel}
                  </label>
                  <input
                    id="chk-name"
                    type="text"
                    required
                    value={form.customerName}
                    onChange={(e) => handleFieldChange('customerName', e.target.value)}
                    placeholder={t.checkout.fullNamePlaceholder}
                    className={INPUT_CLASS}
                  />
                  {errors.customerName && (
                    <p className="text-xs text-red-500 mt-1">{errors.customerName}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="chk-phone" className="block text-sm font-semibold mb-1">
                    {t.checkout.phoneLabel}
                  </label>
                  <input
                    id="chk-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    dir="ltr"
                    value={form.customerPhone}
                    onChange={(e) => handleFieldChange('customerPhone', e.target.value)}
                    placeholder={t.checkout.phonePlaceholder}
                    className={`${INPUT_CLASS} text-left font-mono-num`}
                  />
                  {errors.customerPhone && (
                    <p className="text-xs text-red-500 mt-1">{errors.customerPhone}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="chk-area" className="block text-sm font-semibold mb-1">
                    {t.checkout.areaLabel}
                  </label>
                  <select
                    id="chk-area"
                    value={form.deliveryArea || settings.deliveryAreas[0] || ''}
                    onChange={(e) => handleFieldChange('deliveryArea', e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {settings.deliveryAreas.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                  {errors.deliveryArea && (
                    <p className="text-xs text-red-500 mt-1">{errors.deliveryArea}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="chk-address" className="block text-sm font-semibold mb-1">
                    {t.checkout.addressLabel}
                  </label>
                  <textarea
                    id="chk-address"
                    rows={2}
                    required
                    value={form.deliveryAddress}
                    onChange={(e) => handleFieldChange('deliveryAddress', e.target.value)}
                    placeholder={t.checkout.addressPlaceholder}
                    className="w-full p-3.5 rounded-xl bg-white dark:bg-[#1C222B] border border-black/15 dark:border-white/15 text-sm text-[#14171A] dark:text-[#F4F5F7] placeholder:text-[#687078] dark:placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#F97316]"
                  />
                  {errors.deliveryAddress && (
                    <p className="text-xs text-red-500 mt-1">{errors.deliveryAddress}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label htmlFor="chk-landmark" className="block text-sm font-semibold mb-1">
                      {t.checkout.landmarkLabel}
                    </label>
                    <input
                      id="chk-landmark"
                      type="text"
                      value={form.landmark}
                      onChange={(e) => handleFieldChange('landmark', e.target.value)}
                      placeholder={t.checkout.landmarkPlaceholder}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label htmlFor="chk-time" className="block text-sm font-semibold mb-1">
                      {t.checkout.preferredTimeLabel}
                    </label>
                    <input
                      id="chk-time"
                      type="text"
                      value={form.preferredDeliveryTime}
                      onChange={(e) => handleFieldChange('preferredDeliveryTime', e.target.value)}
                      placeholder={t.checkout.preferredTimePlaceholder}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="chk-notes" className="block text-sm font-semibold mb-1">
                    {t.checkout.notesLabel}
                  </label>
                  <input
                    id="chk-notes"
                    type="text"
                    value={form.notes}
                    onChange={(e) => handleFieldChange('notes', e.target.value)}
                    placeholder={t.checkout.notesPlaceholder}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="lg:col-span-2 bg-[#F6F7F4] dark:bg-[#1C222B] border border-black/10 dark:border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display font-bold text-base mb-3">
                    {t.checkout.orderSummaryTitle}
                  </h3>
                  <ul className="space-y-2 max-h-56 overflow-y-auto text-xs border-b border-black/10 dark:border-white/10 pb-3">
                    {items.map((item) => {
                      const unitPrice =
                        typeof item.effectiveUnitPrice === 'number' && item.effectiveUnitPrice > 0
                          ? item.effectiveUnitPrice
                          : getEffectivePrice({
                              price: item.price,
                              salePrice: item.salePrice,
                            });
                      return (
                        <li key={item.productId} className="flex justify-between gap-2">
                          <span className="text-[#687078] dark:text-[#9CA3AF]">
                            {getLocalizedCartItemName(item, lang)} ×{' '}
                            <strong className="font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                              {item.quantity}
                            </strong>
                          </span>
                          <span className="font-semibold font-tabular shrink-0">
                            {formatCurrency(unitPrice * item.quantity, lang)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="pt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between text-[#687078] dark:text-[#9CA3AF]">
                      <span>{t.cart.subtotal}</span>
                      <span className="font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                        {formatCurrency(totals.subtotal, lang)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#687078] dark:text-[#9CA3AF]">
                      <span>{t.cart.deliveryFee}</span>
                      <span className="font-tabular text-[#14171A] dark:text-[#F4F5F7]">
                        {totals.freeDeliveryApplied
                          ? t.cart.freeLabel
                          : formatCurrency(totals.deliveryFee, lang)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-black/10 dark:border-white/10 font-extrabold text-base">
                      <span>{t.cart.finalTotal}</span>
                      <span className="font-tabular">{formatCurrency(totals.total, lang)}</span>
                    </div>
                    <p className="text-xs text-[#687078] dark:text-[#9CA3AF] pt-1">
                      {t.storefront.paymentMethodLabel}: {t.common.cashOnDelivery}
                    </p>
                  </div>
                </div>

                <button
                  type="submit"
                  data-testid="confirm-order-submit-btn"
                  disabled={isSubmitting || items.length === 0}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl text-white font-bold text-sm transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  style={{ backgroundColor: settings.primaryColor }}
                >
                  {isSubmitting ? t.checkout.submittingBtn : t.checkout.submitBtn}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
