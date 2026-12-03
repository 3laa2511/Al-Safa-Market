import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createOrderHandlers } from './orders';
import { createRbacHandlers } from './rbac';

const app = initializeApp();
const FIRESTORE_DATABASE_ID = 'ai-studio-f1ec3136-506d-44c5-8b2e-691091ef4259';
const db = getFirestore(app, FIRESTORE_DATABASE_ID);

const rbac = createRbacHandlers(db);
const orders = createOrderHandlers(db);

export const bootstrapOwner = rbac.bootstrapOwner;
export const inviteAdmin = rbac.inviteAdmin;
export const acceptAdminInvitation = rbac.acceptAdminInvitation;
export const updateAdminRole = rbac.updateAdminRole;
export const revokeAdminAccess = rbac.revokeAdminAccess;

export const submitOrder = orders.submitOrder;
export const updateOrderStatus = orders.updateOrderStatus;
