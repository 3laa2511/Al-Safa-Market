import type { LocalOrderReceipt } from '../types/market';
import { normalizeEgyptianMobile } from './marketLogic';

export const LOCAL_ORDER_RECEIPTS_KEY = 'alsafa_recent_orders_v1';
const MAX_LOCAL_RECEIPTS = 10;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getStorage(customStorage?: StorageLike): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage;
}

export function getLocalOrderReceipts(customStorage?: StorageLike): LocalOrderReceipt[] {
  const storage = getStorage(customStorage);
  if (!storage) return [];
  try {
    const raw = storage.getItem(LOCAL_ORDER_RECEIPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is LocalOrderReceipt =>
        Boolean(entry && typeof entry === 'object' && typeof entry.orderNumber === 'string')
    );
  } catch {
    return [];
  }
}

export function saveLocalOrderReceipt(
  receipt: LocalOrderReceipt,
  customStorage?: StorageLike
): LocalOrderReceipt[] {
  const storage = getStorage(customStorage);
  const normalizedPhone = normalizeEgyptianMobile(receipt.customerPhone);
  const cleanReceipt: LocalOrderReceipt = {
    ...receipt,
    orderNumber: receipt.orderNumber.trim().toUpperCase(),
    customerPhone: normalizedPhone,
  };
  const existing = getLocalOrderReceipts(customStorage).filter(
    (item) => item.orderNumber.toUpperCase() !== cleanReceipt.orderNumber
  );
  const next = [cleanReceipt, ...existing].slice(0, MAX_LOCAL_RECEIPTS);
  if (storage) {
    try {
      storage.setItem(LOCAL_ORDER_RECEIPTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function findLocalOrderReceipt(
  orderNumber: string,
  customerPhone: string,
  customStorage?: StorageLike
): LocalOrderReceipt | null {
  const targetOrder = orderNumber.trim().toUpperCase();
  const targetPhone = normalizeEgyptianMobile(customerPhone);
  if (!targetOrder || !targetPhone) return null;
  const list = getLocalOrderReceipts(customStorage);
  return (
    list.find(
      (entry) =>
        entry.orderNumber.toUpperCase() === targetOrder &&
        normalizeEgyptianMobile(entry.customerPhone) === targetPhone
    ) ?? null
  );
}
