import type { Language } from '../i18n/translations';
import type { CartItem, CheckoutFormInput, Order, StoreSettings } from '../types/market';
import type {
  SubmitOrderFunctionInput,
  SubmitOrderFunctionResult,
} from '../firebase/functionsService';
import {
  buildOrderSnapshot,
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  generateOrderNumber,
} from './marketLogic';

export interface CheckoutExecutionResult {
  order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>;
  whatsappMessage: string;
  whatsappUrl: string | null;
  emailSent: boolean | null;
  serverVerified: boolean;
}

export async function executeCheckoutSubmission(params: {
  useCloudFunctions: boolean;
  trustedFunctionReady: boolean;
  idempotencyKey: string;
  input: CheckoutFormInput;
  normalizedPhone: string;
  items: CartItem[];
  settings: StoreSettings;
  lang: Language;
  submitViaFunction: (payload: SubmitOrderFunctionInput) => Promise<SubmitOrderFunctionResult>;
  createLegacyOrder: (payload: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  notifyOrder: (payload: Record<string, unknown>) => Promise<{ sent: boolean }>;
}): Promise<CheckoutExecutionResult> {
  const {
    useCloudFunctions,
    trustedFunctionReady,
    idempotencyKey,
    input,
    normalizedPhone,
    items,
    settings,
    lang,
    submitViaFunction,
    createLegacyOrder,
    notifyOrder,
  } = params;

  let orderSnapshot: Omit<Order, 'id' | 'createdAt' | 'updatedAt'>;
  let serverVerified = false;

  if (useCloudFunctions) {
    if (!trustedFunctionReady) {
      throw new Error('CLOUD_FUNCTIONS_DISABLED');
    }
    const result = await submitViaFunction({
      idempotencyKey,
      input,
      normalizedPhone,
      items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      lang,
    });
    serverVerified = true;
    orderSnapshot = {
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
      input,
      normalizedPhone,
      items,
      deliveryFee: settings.deliveryFee,
      freeDeliveryThreshold: settings.freeDeliveryThreshold,
      lang,
    });
    await createLegacyOrder(orderSnapshot);
  }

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
    serverVerified,
  };
}
