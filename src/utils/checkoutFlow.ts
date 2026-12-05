import type { Language } from '../i18n/translations';
import type { CartItem, CheckoutFormInput, Order, StoreSettings } from '../types/market';
import type { SubmitOrderInputPayload, SubmitOrderOutput } from '../services/storeService';
import { buildWhatsAppOrderMessage, buildWhatsAppUrl } from './marketLogic';

export interface CheckoutExecutionResult {
  order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>;
  whatsappMessage: string;
  whatsappUrl: string | null;
  emailSent: boolean | null;
  serverVerified: boolean;
}

export async function executeCheckoutSubmission(params: {
  idempotencyKey: string;
  input: CheckoutFormInput;
  normalizedPhone: string;
  items: CartItem[];
  settings: StoreSettings;
  lang: Language;
  submitOrder: (payload: SubmitOrderInputPayload) => Promise<SubmitOrderOutput>;
  notifyOrder: (payload: Record<string, unknown>) => Promise<{ sent: boolean }>;
}): Promise<CheckoutExecutionResult> {
  const {
    idempotencyKey,
    input,
    normalizedPhone,
    items,
    settings,
    lang,
    submitOrder,
    notifyOrder,
  } = params;

  const result = await submitOrder({
    idempotencyKey,
    input,
    normalizedPhone,
    items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    couponCode: input.couponCode?.trim() ? input.couponCode.trim().toUpperCase() : undefined,
    lang,
  });

  const orderSnapshot: Omit<Order, 'id' | 'createdAt' | 'updatedAt'> = {
    orderNumber: result.orderNumber,
    customerName: input.customerName.trim(),
    customerPhone: normalizedPhone,
    deliveryArea: input.deliveryArea.trim(),
    deliveryAddress: input.deliveryAddress.trim(),
    landmark: input.landmark.trim(),
    preferredDeliveryTime: input.preferredDeliveryTime.trim(),
    notes: input.notes.trim(),
    items: result.items,
    subtotal: result.subtotal,
    originalSubtotal: result.originalSubtotal ?? result.subtotal,
    couponCode: result.couponCode ? result.couponCode : undefined,
    couponDiscount: result.couponDiscount ?? 0,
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

  const activeStoreName = lang === 'en' ? settings.storeNameEn : settings.storeNameAr;
  const whatsappMessage = buildWhatsAppOrderMessage(orderSnapshot, activeStoreName, lang);
  const whatsappUrl = buildWhatsAppUrl(settings.whatsappNumber, whatsappMessage);

  let emailSent: boolean | null = null;
  try {
    const notifyData = await notifyOrder({
      ...orderSnapshot,
      storeNameAr: settings.storeNameAr,
    });
    emailSent = Boolean(notifyData.sent);
  } catch {
    emailSent = false;
  }

  return {
    order: orderSnapshot,
    whatsappMessage,
    whatsappUrl,
    emailSent,
    serverVerified: true,
  };
}
