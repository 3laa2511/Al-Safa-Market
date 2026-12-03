import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { writeAuditLog } from './audit';
import {
  computeServerOrderPricing,
  generateServerOrderNumber,
  isValidEgyptianMobile,
  PricingValidationError,
  type CatalogProductRecord,
  type OrderPricingSettings,
  type PromotionRecord,
} from './pricing';
import { isLockedPrimaryOwner, PRIMARY_OWNER_EMAIL } from './rbac';
import { isValidDocId } from './rbacLogic';

interface SubmitOrderInputPayload {
  idempotencyKey: string;
  input: {
    customerName: string;
    customerPhone: string;
    deliveryArea: string;
    deliveryAddress: string;
    landmark: string;
    preferredDeliveryTime: string;
    notes: string;
  };
  normalizedPhone: string;
  items: { productId: string; quantity: number }[];
  lang: 'ar' | 'en';
}

export function createOrderHandlers(db: Firestore) {
  const submitOrder = onCall<SubmitOrderInputPayload>(
    { enforceAppCheck: false },
    async (request) => {
      const payload = request.data;
      if (!payload || typeof payload.idempotencyKey !== 'string') {
        throw new HttpsError('invalid-argument', 'Valid idempotencyKey required.');
      }

      const idempotencyKey = payload.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      if (idempotencyKey.length < 8) {
        throw new HttpsError('invalid-argument', 'Valid idempotencyKey required.');
      }

      const phone = (payload.normalizedPhone || '').trim();
      if (!isValidEgyptianMobile(phone)) {
        throw new HttpsError('invalid-argument', 'Valid Egyptian mobile number required.');
      }

      const customerName =
        typeof payload.input?.customerName === 'string'
          ? payload.input.customerName.trim().slice(0, 120)
          : '';
      const deliveryArea =
        typeof payload.input?.deliveryArea === 'string'
          ? payload.input.deliveryArea.trim().slice(0, 120)
          : '';
      const deliveryAddress =
        typeof payload.input?.deliveryAddress === 'string'
          ? payload.input.deliveryAddress.trim().slice(0, 400)
          : '';
      if (customerName.length < 2 || !deliveryArea || deliveryAddress.length < 5) {
        throw new HttpsError('invalid-argument', 'Incomplete delivery address details.');
      }

      if (!Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > 50) {
        throw new HttpsError('invalid-argument', 'Valid items list required.');
      }
      for (const item of payload.items) {
        if (!item || !isValidDocId(item.productId)) {
          throw new HttpsError('invalid-argument', 'Invalid productId in cart.');
        }
      }

      const lang: 'ar' | 'en' = payload.lang === 'en' ? 'en' : 'ar';

      try {
        const result = await db.runTransaction(async (tx) => {
          const idemRef = db.collection('orderIdempotency').doc(idempotencyKey);
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists) {
            const existingOrderId = idemSnap.data()?.orderId;
            if (isValidDocId(existingOrderId)) {
              const existingOrderSnap = await tx.get(db.collection('orders').doc(existingOrderId));
              if (existingOrderSnap.exists) {
                const d = existingOrderSnap.data()!;
                return {
                  orderId: existingOrderSnap.id,
                  orderNumber: d.orderNumber,
                  subtotal: d.subtotal,
                  deliveryFee: d.deliveryFee,
                  total: d.total,
                  items: d.items,
                };
              }
            }
          }

          const settingsSnap = await tx.get(db.collection('storeSettings').doc('main'));
          const settingsData = (settingsSnap.data() || {
            isOpen: true,
            onlineOrderingEnabled: true,
            deliveryFee: 20,
            freeDeliveryThreshold: 350,
            minimumOrder: 50,
          }) as OrderPricingSettings;

          const promosSnap = await tx.get(
            db.collection('promotions').where('isActive', '==', true)
          );
          const promotions: PromotionRecord[] = promosSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PromotionRecord, 'id'>),
          }));

          const uniqueProductIds = Array.from(
            new Set(payload.items.map((i) => i.productId).filter(isValidDocId))
          ).slice(0, 50);

          const catalogMap = new Map<string, CatalogProductRecord>();
          const productRefs = uniqueProductIds.map((id) => db.collection('products').doc(id));
          const productSnaps = productRefs.length > 0 ? await tx.getAll(...productRefs) : [];
          for (const snap of productSnaps) {
            if (snap.exists) {
              catalogMap.set(snap.id, {
                id: snap.id,
                ...(snap.data() as Omit<CatalogProductRecord, 'id'>),
              });
            }
          }

          const computed = computeServerOrderPricing({
            requestedItems: payload.items,
            catalogMap,
            promotions,
            settings: settingsData,
            lang,
          });

          for (const line of computed.items) {
            const prod = catalogMap.get(line.productId);
            if (prod?.trackStock && typeof prod.stockQuantity === 'number') {
              const nextStock = Math.max(0, prod.stockQuantity - line.quantity);
              tx.update(db.collection('products').doc(line.productId), {
                stockQuantity: nextStock,
                isAvailable: nextStock > 0,
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }

          const orderNumber = generateServerOrderNumber();
          const orderRef = db.collection('orders').doc();
          const nowIso = new Date().toISOString();

          tx.set(orderRef, {
            orderNumber,
            customerName,
            customerPhone: phone,
            deliveryArea,
            deliveryAddress,
            landmark:
              typeof payload.input?.landmark === 'string'
                ? payload.input.landmark.trim().slice(0, 200)
                : '',
            preferredDeliveryTime:
              typeof payload.input?.preferredDeliveryTime === 'string'
                ? payload.input.preferredDeliveryTime.trim().slice(0, 120)
                : '',
            notes:
              typeof payload.input?.notes === 'string'
                ? payload.input.notes.trim().slice(0, 500)
                : '',
            items: computed.items,
            subtotal: computed.subtotal,
            deliveryFee: computed.deliveryFee,
            total: computed.total,
            pricingSource: 'server',
            idempotencyKey,
            paymentMethod: 'cash_on_delivery',
            status: 'new',
            statusHistory: [
              {
                status: 'new',
                updatedAt: nowIso,
                note:
                  lang === 'en'
                    ? 'Order verified and created by server'
                    : 'تم التحقق من الأسعار وتسجيل الطلب من الخادم',
              },
            ],
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          tx.set(idemRef, {
            orderId: orderRef.id,
            createdAt: FieldValue.serverTimestamp(),
          });

          return {
            orderId: orderRef.id,
            orderNumber,
            subtotal: computed.subtotal,
            deliveryFee: computed.deliveryFee,
            total: computed.total,
            items: computed.items,
          };
        });

        return result;
      } catch (err) {
        if (err instanceof HttpsError) throw err;
        if (err instanceof PricingValidationError) {
          throw new HttpsError(err.category, err.code);
        }
        throw err;
      }
    }
  );

  const updateOrderStatus = onCall<{
    orderId: string;
    nextStatus: 'new' | 'confirmed' | 'preparing' | 'out_for_delivery' | 'delivered' | 'cancelled';
    note?: string;
    lang?: 'ar' | 'en';
  }>(async (request) => {
    if (!request.auth || !request.auth.token.email_verified) {
      throw new HttpsError('unauthenticated', 'Verified admin authentication required.');
    }
    const email = String(request.auth.token.email || '').toLowerCase();
    const isPrimary = email === PRIMARY_OWNER_EMAIL;
    let actorRole = 'OWNER';

    if (isPrimary) {
      const allowedOwner = await isLockedPrimaryOwner(db, request.auth.uid, email);
      if (!allowedOwner) {
        throw new HttpsError('permission-denied', 'Primary owner UID mismatch.');
      }
    } else {
      const perms = (request.auth.token.adminPermissions as Record<string, boolean>) || {};
      if (request.auth.token.isAdmin !== true || !perms.manageOrders) {
        throw new HttpsError('permission-denied', 'manageOrders permission required.');
      }
      const adminSnap = await db.collection('adminUsers').doc(request.auth.uid).get();
      const adminData = adminSnap.data();
      if (
        !adminSnap.exists ||
        adminData?.status !== 'active' ||
        (adminData?.role !== 'OWNER' && adminData?.permissions?.manageOrders !== true)
      ) {
        throw new HttpsError('permission-denied', 'Active administrator privilege required.');
      }
      actorRole = String(adminData.role || request.auth.token.adminRole || 'ADMIN');
    }

    const { orderId, nextStatus, note } = request.data || {};
    if (
      !isValidDocId(orderId) ||
      !['new', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'].includes(
        nextStatus
      )
    ) {
      throw new HttpsError('invalid-argument', 'Valid orderId and nextStatus required.');
    }

    const cleanNote =
      typeof note === 'string' && note.trim()
        ? note.trim().slice(0, 240)
        : `Status updated to ${nextStatus}`;

    const orderRef = db.collection('orders').doc(orderId);
    const snap = await orderRef.get();
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Order not found.');
    }
    const orderData = snap.data()!;
    const history = Array.isArray(orderData.statusHistory) ? orderData.statusHistory : [];
    const nextHistory = [
      ...history,
      {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
        updatedBy: email,
        note: cleanNote,
      },
    ].slice(-20);

    await orderRef.update({
      status: nextStatus,
      statusHistory: nextHistory,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await writeAuditLog({
      db,
      actorUid: request.auth.uid,
      actorEmail: email,
      actorRole,
      action: 'ORDER_STATUS_UPDATED',
      targetType: 'orders',
      targetId: orderId,
      summary: `Order ${orderData.orderNumber} -> ${nextStatus}`,
    });

    return { ok: true };
  });

  return {
    submitOrder,
    updateOrderStatus,
  };
}
