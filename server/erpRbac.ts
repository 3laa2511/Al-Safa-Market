// ============================================================================
// Wholesale Distribution ERP — RBAC Matrix & Override Authorization Evaluators
// Matches 002_wholesale_rpcs.sql & 003_wholesale_rls_and_grants.sql
// ============================================================================

export const ERP_ROLES = [
  'OWNER',
  'MANAGER',
  'SALES_EMPLOYEE',
  'WAREHOUSE_EMPLOYEE',
  'ACCOUNTANT',
  'DRIVER',
] as const;

export type ErpRole = (typeof ERP_ROLES)[number];

export type LegacyOrErpRole =
  | ErpRole
  | 'CATALOG_EDITOR'
  | 'ORDER_MANAGER'
  | 'SUPPORT_VIEWER';

export const ERP_CAPABILITIES = [
  'viewDashboard',
  'viewFinancialReports',
  'manageProductsAndUnits',
  'receivePurchases',
  'adjustStock',
  'overrideNegativeStock',
  'createCustomer',
  'manageCustomerCreditAndPricing',
  'createInvoice',
  'approveCreditOverride',
  'approveExceptionalDiscount',
  'cancelConfirmedInvoice',
  'processStockReturn',
  'issueCashRefund',
  'recordPayment',
  'assignDelivery',
  'updateDeliveryStatus',
  'submitDriverHandover',
  'reconcileDriverHandover',
  'recordExpense',
  'closeCashRegister',
  'manageStaffAndSettings',
] as const;

export type ErpCapability = (typeof ERP_CAPABILITIES)[number];

export const ERP_ROLE_PERMISSION_MATRIX: Record<ErpRole, Record<ErpCapability, boolean>> = {
  OWNER: {
    viewDashboard: true,
    viewFinancialReports: true,
    manageProductsAndUnits: true,
    receivePurchases: true,
    adjustStock: true,
    overrideNegativeStock: true,
    createCustomer: true,
    manageCustomerCreditAndPricing: true,
    createInvoice: true,
    approveCreditOverride: true,
    approveExceptionalDiscount: true,
    cancelConfirmedInvoice: true,
    processStockReturn: true,
    issueCashRefund: true,
    recordPayment: true,
    assignDelivery: true,
    updateDeliveryStatus: true,
    submitDriverHandover: true,
    reconcileDriverHandover: true,
    recordExpense: true,
    closeCashRegister: true,
    manageStaffAndSettings: true,
  },
  MANAGER: {
    viewDashboard: true,
    viewFinancialReports: true,
    manageProductsAndUnits: true,
    receivePurchases: true,
    adjustStock: true,
    overrideNegativeStock: true,
    createCustomer: true,
    manageCustomerCreditAndPricing: true,
    createInvoice: true,
    approveCreditOverride: true,
    approveExceptionalDiscount: true,
    cancelConfirmedInvoice: true,
    processStockReturn: true,
    issueCashRefund: true,
    recordPayment: true,
    assignDelivery: true,
    updateDeliveryStatus: true,
    submitDriverHandover: true,
    reconcileDriverHandover: true,
    recordExpense: true,
    closeCashRegister: true,
    manageStaffAndSettings: false,
  },
  SALES_EMPLOYEE: {
    viewDashboard: true,
    viewFinancialReports: false,
    manageProductsAndUnits: false,
    receivePurchases: false,
    adjustStock: false,
    overrideNegativeStock: false,
    createCustomer: true,
    manageCustomerCreditAndPricing: false,
    createInvoice: true,
    approveCreditOverride: false,
    approveExceptionalDiscount: false,
    cancelConfirmedInvoice: false,
    processStockReturn: false,
    issueCashRefund: false,
    recordPayment: true,
    assignDelivery: true,
    updateDeliveryStatus: false,
    submitDriverHandover: false,
    reconcileDriverHandover: false,
    recordExpense: false,
    closeCashRegister: false,
    manageStaffAndSettings: false,
  },
  WAREHOUSE_EMPLOYEE: {
    viewDashboard: true,
    viewFinancialReports: false,
    manageProductsAndUnits: true,
    receivePurchases: true,
    adjustStock: true,
    overrideNegativeStock: false,
    createCustomer: false,
    manageCustomerCreditAndPricing: false,
    createInvoice: false,
    approveCreditOverride: false,
    approveExceptionalDiscount: false,
    cancelConfirmedInvoice: false,
    processStockReturn: true,
    issueCashRefund: false,
    recordPayment: false,
    assignDelivery: true,
    updateDeliveryStatus: true,
    submitDriverHandover: false,
    reconcileDriverHandover: false,
    recordExpense: false,
    closeCashRegister: false,
    manageStaffAndSettings: false,
  },
  ACCOUNTANT: {
    viewDashboard: true,
    viewFinancialReports: true,
    manageProductsAndUnits: false,
    receivePurchases: false,
    adjustStock: false,
    overrideNegativeStock: false,
    createCustomer: true,
    manageCustomerCreditAndPricing: true,
    createInvoice: true,
    approveCreditOverride: true,
    approveExceptionalDiscount: false,
    cancelConfirmedInvoice: true,
    processStockReturn: true,
    issueCashRefund: true,
    recordPayment: true,
    assignDelivery: false,
    updateDeliveryStatus: false,
    submitDriverHandover: true,
    reconcileDriverHandover: true,
    recordExpense: true,
    closeCashRegister: true,
    manageStaffAndSettings: false,
  },
  DRIVER: {
    viewDashboard: false,
    viewFinancialReports: false,
    manageProductsAndUnits: false,
    receivePurchases: false,
    adjustStock: false,
    overrideNegativeStock: false,
    createCustomer: false,
    manageCustomerCreditAndPricing: false,
    createInvoice: false,
    approveCreditOverride: false,
    approveExceptionalDiscount: false,
    cancelConfirmedInvoice: false,
    processStockReturn: false,
    issueCashRefund: false,
    recordPayment: false,
    assignDelivery: false,
    updateDeliveryStatus: true,
    submitDriverHandover: true,
    reconcileDriverHandover: false,
    recordExpense: false,
    closeCashRegister: false,
    manageStaffAndSettings: false,
  },
};

export function normalizeToErpRole(role: LegacyOrErpRole | string): ErpRole | null {
  switch (role) {
    case 'OWNER':
    case 'MANAGER':
    case 'SALES_EMPLOYEE':
    case 'WAREHOUSE_EMPLOYEE':
    case 'ACCOUNTANT':
    case 'DRIVER':
      return role;
    case 'CATALOG_EDITOR':
      return 'WAREHOUSE_EMPLOYEE';
    case 'ORDER_MANAGER':
      return 'SALES_EMPLOYEE';
    default:
      return null;
  }
}

export function hasErpCapability(role: LegacyOrErpRole | string, capability: ErpCapability): boolean {
  const normalized = normalizeToErpRole(role);
  if (!normalized) return false;
  return ERP_ROLE_PERMISSION_MATRIX[normalized][capability] === true;
}

export interface OverrideAuthorizationResult {
  allowed: boolean;
  overrideApplied: boolean;
  reasonCode?:
    | 'DISCOUNT_APPROVAL_REQUIRED'
    | 'CREDIT_LIMIT_EXCEEDED'
    | 'INSUFFICIENT_STOCK'
    | 'OVERRIDE_REASON_REQUIRED';
}

export function evaluateDiscountOverride(params: {
  actorRole: LegacyOrErpRole | string;
  requestedDiscountBps: number;
  maxStandardDiscountBps: number;
  overrideReason?: string;
}): OverrideAuthorizationResult {
  if (params.requestedDiscountBps <= params.maxStandardDiscountBps) {
    return { allowed: true, overrideApplied: false };
  }
  if (!hasErpCapability(params.actorRole, 'approveExceptionalDiscount')) {
    return { allowed: false, overrideApplied: false, reasonCode: 'DISCOUNT_APPROVAL_REQUIRED' };
  }
  if (!params.overrideReason || !params.overrideReason.trim()) {
    return { allowed: false, overrideApplied: false, reasonCode: 'OVERRIDE_REASON_REQUIRED' };
  }
  return { allowed: true, overrideApplied: true };
}

export function evaluateCreditOverride(params: {
  actorRole: LegacyOrErpRole | string;
  currentBalancePiasters: number;
  newRemainingInvoicePiasters: number;
  creditLimitPiasters: number;
  overrideReason?: string;
}): OverrideAuthorizationResult {
  if (params.newRemainingInvoicePiasters <= 0) {
    return { allowed: true, overrideApplied: false };
  }
  const projectedBalance = params.currentBalancePiasters + params.newRemainingInvoicePiasters;
  if (projectedBalance <= params.creditLimitPiasters) {
    return { allowed: true, overrideApplied: false };
  }
  if (!hasErpCapability(params.actorRole, 'approveCreditOverride')) {
    return { allowed: false, overrideApplied: false, reasonCode: 'CREDIT_LIMIT_EXCEEDED' };
  }
  if (!params.overrideReason || !params.overrideReason.trim()) {
    return { allowed: false, overrideApplied: false, reasonCode: 'OVERRIDE_REASON_REQUIRED' };
  }
  return { allowed: true, overrideApplied: true };
}

export function evaluateNegativeStockOverride(params: {
  actorRole: LegacyOrErpRole | string;
  allowGlobalNegativeStock: boolean;
  resultingBaseStock: number;
  overrideRequested: boolean;
  overrideReason?: string;
}): OverrideAuthorizationResult {
  if (params.resultingBaseStock >= 0) {
    return { allowed: true, overrideApplied: false };
  }
  if (params.allowGlobalNegativeStock) {
    return { allowed: true, overrideApplied: true };
  }
  if (!params.overrideRequested || !hasErpCapability(params.actorRole, 'overrideNegativeStock')) {
    return { allowed: false, overrideApplied: false, reasonCode: 'INSUFFICIENT_STOCK' };
  }
  if (!params.overrideReason || !params.overrideReason.trim()) {
    return { allowed: false, overrideApplied: false, reasonCode: 'OVERRIDE_REASON_REQUIRED' };
  }
  return { allowed: true, overrideApplied: true };
}

export function canAccessDriverRecord(params: {
  actorRole: LegacyOrErpRole | string;
  actorUid: string;
  recordDriverUserUid: string | null;
}): boolean {
  const normalized = normalizeToErpRole(params.actorRole);
  if (!normalized) return false;
  if (normalized === 'DRIVER') {
    return Boolean(params.recordDriverUserUid && params.recordDriverUserUid === params.actorUid);
  }
  return (
    normalized === 'OWNER' ||
    normalized === 'MANAGER' ||
    normalized === 'WAREHOUSE_EMPLOYEE' ||
    normalized === 'ACCOUNTANT' ||
    normalized === 'SALES_EMPLOYEE'
  );
}
