import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from './config';
import type {
  AdminPermissions,
  AdminRole,
  CheckoutFormInput,
  OrderItemSnapshot,
  OrderStatus,
} from '../types/market';

export const CLOUD_FUNCTIONS_ENABLED =
  import.meta.env.VITE_ENABLE_CLOUD_FUNCTIONS === 'true';

export const EXTENDED_FIRESTORE_SCHEMA_ENABLED =
  import.meta.env.VITE_EXTENDED_FIRESTORE_SCHEMA === 'true' || CLOUD_FUNCTIONS_ENABLED;

const functionsInstance =
  CLOUD_FUNCTIONS_ENABLED && Boolean(app.options?.projectId) ? getFunctions(app) : null;

export const TRUSTED_ORDER_FUNCTION_READY = Boolean(
  CLOUD_FUNCTIONS_ENABLED && functionsInstance
);

export interface SubmitOrderFunctionInput {
  idempotencyKey: string;
  input: CheckoutFormInput;
  normalizedPhone: string;
  items: { productId: string; quantity: number }[];
  lang: 'ar' | 'en';
}

export interface SubmitOrderFunctionResult {
  orderId: string;
  orderNumber: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  items: OrderItemSnapshot[];
}

export async function submitOrderViaFunction(
  payload: SubmitOrderFunctionInput
): Promise<SubmitOrderFunctionResult> {
  if (!TRUSTED_ORDER_FUNCTION_READY || !functionsInstance) {
    throw new Error('CLOUD_FUNCTIONS_DISABLED');
  }
  if (
    !payload ||
    typeof payload.idempotencyKey !== 'string' ||
    payload.idempotencyKey.trim().length < 8 ||
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.length > 50 ||
    !payload.normalizedPhone ||
    !payload.input?.deliveryArea?.trim() ||
    payload.input.deliveryAddress.trim().length < 5
  ) {
    throw new Error('INCOMPLETE_ORDER_PAYLOAD');
  }
  const fn = httpsCallable<SubmitOrderFunctionInput, SubmitOrderFunctionResult>(
    functionsInstance,
    'submitOrder'
  );
  const res = await fn(payload);
  return res.data;
}

export async function updateOrderStatusViaFunction(payload: {
  orderId: string;
  nextStatus: OrderStatus;
  note?: string;
  lang?: 'ar' | 'en';
}): Promise<void> {
  if (!functionsInstance) {
    throw new Error('CLOUD_FUNCTIONS_DISABLED');
  }
  const fn = httpsCallable<typeof payload, { ok: boolean }>(
    functionsInstance,
    'updateOrderStatus'
  );
  await fn(payload);
}

export async function inviteAdminViaFunction(payload: {
  email: string;
  displayName?: string;
  role: AdminRole;
  permissions: AdminPermissions;
}): Promise<{ invitationId: string }> {
  if (!functionsInstance) {
    throw new Error('CLOUD_FUNCTIONS_DISABLED');
  }
  const fn = httpsCallable<typeof payload, { invitationId: string }>(
    functionsInstance,
    'inviteAdmin'
  );
  const res = await fn(payload);
  return res.data;
}

export async function acceptAdminInvitationViaFunction(): Promise<{
  role: AdminRole;
  permissions: AdminPermissions;
}> {
  if (!functionsInstance) {
    throw new Error('CLOUD_FUNCTIONS_DISABLED');
  }
  const fn = httpsCallable<
    Record<string, never>,
    { role: AdminRole; permissions: AdminPermissions }
  >(functionsInstance, 'acceptAdminInvitation');
  const res = await fn({});
  return res.data;
}

export async function updateAdminRoleViaFunction(payload: {
  targetUid: string;
  role: AdminRole;
  permissions: AdminPermissions;
  status?: 'active' | 'disabled';
}): Promise<void> {
  if (!functionsInstance) {
    throw new Error('CLOUD_FUNCTIONS_DISABLED');
  }
  const fn = httpsCallable<typeof payload, { ok: boolean }>(
    functionsInstance,
    'updateAdminRole'
  );
  await fn(payload);
}

export async function revokeAdminAccessViaFunction(payload: {
  targetUid?: string;
  invitationId?: string;
}): Promise<void> {
  if (!functionsInstance) {
    throw new Error('CLOUD_FUNCTIONS_DISABLED');
  }
  const fn = httpsCallable<typeof payload, { ok: boolean }>(
    functionsInstance,
    'revokeAdminAccess'
  );
  await fn(payload);
}
