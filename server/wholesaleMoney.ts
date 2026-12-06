// ============================================================================
// Pure Wholesale Money, Unit Conversion & Proportional Return Engine
// Boundary Rule:
//   - All internal & persisted monetary amounts use INTEGER PIASTERS (1 EGP = 100 piasters).
//   - Tax and discount rates use INTEGER BASIS POINTS (1% = 100 bps, 100% = 10000 bps).
//   - Never mix EGP floating-point decimals with integer piasters.
// ============================================================================

export const MAX_PIASTERS = 100_000_000_000; // 1,000,000,000 EGP
export const MIN_SIGNED_PIASTERS = -100_000_000_000;
export const MAX_BPS = 10_000; // 100.00%
export const MAX_CONVERSION_FACTOR = 100_000;
export const MAX_QTY = 100_000;

export class MoneyBoundaryError extends Error {
  constructor(public readonly code: string, message?: string) {
    super(message || code);
    this.name = 'MoneyBoundaryError';
  }
}

export function assertValidPiasterAmount(
  value: unknown,
  options: { allowNegative?: boolean; allowZero?: boolean; field?: string } = {}
): number {
  const { allowNegative = false, allowZero = true, field = 'amountPiasters' } = options;
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new MoneyBoundaryError('NON_INTEGER_PIASTERS', `${field} must be a safe integer in piasters`);
  }
  const min = allowNegative ? MIN_SIGNED_PIASTERS : allowZero ? 0 : 1;
  if (value < min || value > MAX_PIASTERS) {
    throw new MoneyBoundaryError(
      'PIASTERS_OUT_OF_RANGE',
      `${field} out of bounds [${min}..${MAX_PIASTERS}]`
    );
  }
  if (!allowZero && value === 0) {
    throw new MoneyBoundaryError('ZERO_NOT_ALLOWED', `${field} must be non-zero`);
  }
  return value;
}

export function assertValidBps(bps: unknown, field = 'bps'): number {
  if (typeof bps !== 'number' || !Number.isInteger(bps) || bps < 0 || bps > MAX_BPS) {
    throw new MoneyBoundaryError('INVALID_BPS', `${field} must be integer between 0 and ${MAX_BPS}`);
  }
  return bps;
}

/**
 * Currency Input Boundary: converts user EGP decimal string (e.g. "125.50", "40", "-15.25")
 * into exact integer piasters without IEEE-754 float drift.
 */
export function parseEgpToPiasters(
  rawInput: string | number,
  options: { allowNegative?: boolean } = {}
): number {
  const { allowNegative = false } = options;
  const raw = typeof rawInput === 'number' ? rawInput.toString() : String(rawInput ?? '').trim();
  if (!raw) {
    throw new MoneyBoundaryError('EMPTY_MONEY_INPUT');
  }

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    throw new MoneyBoundaryError('INVALID_EGP_FORMAT', `Invalid EGP amount: ${raw}`);
  }

  const sign = match[1] === '-' ? -1 : 1;
  if (sign < 0 && !allowNegative) {
    throw new MoneyBoundaryError('NEGATIVE_AMOUNT_NOT_ALLOWED');
  }

  const wholePart = match[2];
  const fracPart = match[3] || '';
  if (fracPart.length > 2) {
    throw new MoneyBoundaryError('TOO_MANY_DECIMALS', 'At most 2 decimal places (piasters) allowed');
  }

  const paddedFrac = fracPart.padEnd(2, '0');
  const piasters = sign * (Number(wholePart) * 100 + Number(paddedFrac));

  return assertValidPiasterAmount(piasters, { allowNegative, allowZero: true });
}

/**
 * Currency Display Boundary: formats integer piasters to canonical EGP 2-decimal string.
 */
export function piastersToEgpString(piasters: number): string {
  const valid = assertValidPiasterAmount(piasters, { allowNegative: true, allowZero: true });
  const sign = valid < 0 ? '-' : '';
  const abs = Math.abs(valid);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Half-up integer percentage arithmetic matching PostgreSQL RPCs:
 *   floor((amount * bps + 5000) / 10000)
 */
export function calcBpsHalfUp(amountPiasters: number, bps: number): number {
  const amt = assertValidPiasterAmount(amountPiasters, { allowNegative: false, allowZero: true });
  const rate = assertValidBps(bps);
  if (amt === 0 || rate === 0) return 0;
  const product = BigInt(amt) * BigInt(rate);
  const result = (product + 5000n) / 10000n;
  if (result > BigInt(MAX_PIASTERS)) {
    throw new MoneyBoundaryError('PIASTERS_OUT_OF_RANGE');
  }
  return Number(result);
}

export function computeBaseQuantity(quantity: number, conversionFactor: number): number {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
    throw new MoneyBoundaryError('INVALID_QUANTITY');
  }
  if (
    !Number.isInteger(conversionFactor) ||
    conversionFactor < 1 ||
    conversionFactor > MAX_CONVERSION_FACTOR
  ) {
    throw new MoneyBoundaryError('INVALID_CONVERSION_FACTOR');
  }
  const baseQty = quantity * conversionFactor;
  if (!Number.isSafeInteger(baseQty) || baseQty <= 0) {
    throw new MoneyBoundaryError('BASE_QUANTITY_OVERFLOW');
  }
  return baseQty;
}

export interface UnitPriceResolutionInput {
  productBaseWholesalePricePiasters: number;
  unitSellingPricePiasters?: number | null;
  conversionFactor: number;
  customerUnitCustomPricePiasters?: number | null;
  customerBaseCustomPricePiasters?: number | null;
}

export function resolveUnitPriceWithCustomerOverride(input: UnitPriceResolutionInput): {
  unitPricePiasters: number;
  priceSource: 'wholesale' | 'unit' | 'customer_custom';
} {
  if (
    typeof input.customerUnitCustomPricePiasters === 'number' &&
    input.customerUnitCustomPricePiasters > 0
  ) {
    return {
      unitPricePiasters: assertValidPiasterAmount(input.customerUnitCustomPricePiasters, {
        allowZero: false,
      }),
      priceSource: 'customer_custom',
    };
  }

  if (
    typeof input.customerBaseCustomPricePiasters === 'number' &&
    input.customerBaseCustomPricePiasters > 0
  ) {
    const baseCustom = assertValidPiasterAmount(input.customerBaseCustomPricePiasters, {
      allowZero: false,
    });
    const scaled = baseCustom * input.conversionFactor;
    return {
      unitPricePiasters: assertValidPiasterAmount(scaled, { allowZero: false }),
      priceSource: 'customer_custom',
    };
  }

  if (
    typeof input.unitSellingPricePiasters === 'number' &&
    input.unitSellingPricePiasters > 0
  ) {
    return {
      unitPricePiasters: assertValidPiasterAmount(input.unitSellingPricePiasters, {
        allowZero: false,
      }),
      priceSource: 'unit',
    };
  }

  return {
    unitPricePiasters: assertValidPiasterAmount(
      input.productBaseWholesalePricePiasters * input.conversionFactor,
      { allowZero: false }
    ),
    priceSource: 'wholesale',
  };
}

export interface WholesaleInvoiceLineInput {
  quantity: number;
  conversionFactor: number;
  unitPricePiasters: number;
  lineDiscountBps?: number;
  taxRateBps?: number;
}

export interface WholesaleInvoiceTotalsResult {
  lines: Array<{
    baseQuantity: number;
    lineGrossPiasters: number;
    lineDiscountPiasters: number;
    lineNetPiasters: number;
    lineTaxPiasters: number;
  }>;
  subtotalPiasters: number;
  invoiceDiscountPiasters: number;
  taxTotalPiasters: number;
  deliveryFeePiasters: number;
  totalPiasters: number;
}

/**
 * Mirrors confirm_invoice_atomic exact integer arithmetic step-for-step.
 */
export function computeWholesaleInvoiceTotals(params: {
  items: WholesaleInvoiceLineInput[];
  invoiceDiscountBps?: number;
  defaultTaxRateBps?: number;
  deliveryFeePiasters?: number;
}): WholesaleInvoiceTotalsResult {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new MoneyBoundaryError('EMPTY_INVOICE_ITEMS');
  }

  const invDiscBps = assertValidBps(params.invoiceDiscountBps ?? 0, 'invoiceDiscountBps');
  const defaultTaxBps = assertValidBps(params.defaultTaxRateBps ?? 0, 'defaultTaxRateBps');
  const deliveryFee = assertValidPiasterAmount(params.deliveryFeePiasters ?? 0, {
    allowZero: true,
    field: 'deliveryFeePiasters',
  });

  let subtotalPiasters = 0;
  let taxAccum = 0;
  const computedLines: WholesaleInvoiceTotalsResult['lines'] = [];

  for (const item of params.items) {
    const baseQty = computeBaseQuantity(item.quantity, item.conversionFactor);
    const unitPrice = assertValidPiasterAmount(item.unitPricePiasters, {
      allowZero: false,
      field: 'unitPricePiasters',
    });
    const lineDiscBps = assertValidBps(item.lineDiscountBps ?? 0, 'lineDiscountBps');
    const itemTaxBps = assertValidBps(
      item.taxRateBps && item.taxRateBps > 0 ? item.taxRateBps : defaultTaxBps,
      'taxRateBps'
    );

    const lineGrossBig = BigInt(unitPrice) * BigInt(item.quantity);
    if (lineGrossBig > BigInt(MAX_PIASTERS)) {
      throw new MoneyBoundaryError('PIASTERS_OUT_OF_RANGE');
    }
    const lineGrossPiasters = Number(lineGrossBig);
    const lineDiscountPiasters = calcBpsHalfUp(lineGrossPiasters, lineDiscBps);
    const lineNetPiasters = Math.max(0, lineGrossPiasters - lineDiscountPiasters);
    const lineTaxPiasters = calcBpsHalfUp(lineNetPiasters, itemTaxBps);

    subtotalPiasters = assertValidPiasterAmount(subtotalPiasters + lineNetPiasters);
    taxAccum = assertValidPiasterAmount(taxAccum + lineTaxPiasters);

    computedLines.push({
      baseQuantity: baseQty,
      lineGrossPiasters,
      lineDiscountPiasters,
      lineNetPiasters,
      lineTaxPiasters,
    });
  }

  const invoiceDiscountPiasters = calcBpsHalfUp(subtotalPiasters, invDiscBps);
  let taxTotalPiasters = taxAccum;

  if (subtotalPiasters > 0 && invoiceDiscountPiasters > 0) {
    const num = BigInt(subtotalPiasters - invoiceDiscountPiasters) * BigInt(taxAccum);
    const half = BigInt(Math.floor(subtotalPiasters / 2));
    taxTotalPiasters = Number((num + half) / BigInt(subtotalPiasters));
  }

  const totalPiasters = assertValidPiasterAmount(
    Math.max(0, subtotalPiasters - invoiceDiscountPiasters) + taxTotalPiasters + deliveryFee
  );

  return {
    lines: computedLines,
    subtotalPiasters,
    invoiceDiscountPiasters,
    taxTotalPiasters,
    deliveryFeePiasters: deliveryFee,
    totalPiasters,
  };
}

/**
 * Mirrors process_return_atomic proportional refund arithmetic in integer piasters.
 */
export function computeProportionalLineRefund(params: {
  lineNetPiasters: number;
  lineBaseQuantity: number;
  returnBaseQuantity: number;
  invoiceSubtotalPiasters: number;
  invoiceGoodsTotalPiasters: number;
}): number {
  const {
    lineNetPiasters,
    lineBaseQuantity,
    returnBaseQuantity,
    invoiceSubtotalPiasters,
    invoiceGoodsTotalPiasters,
  } = params;

  if (lineBaseQuantity <= 0 || returnBaseQuantity <= 0 || returnBaseQuantity > lineBaseQuantity) {
    throw new MoneyBoundaryError('INVALID_RETURN_BASE_QUANTITY');
  }

  const subShareBig =
    (BigInt(lineNetPiasters) * BigInt(returnBaseQuantity) + BigInt(Math.floor(lineBaseQuantity / 2))) /
    BigInt(lineBaseQuantity);

  if (invoiceSubtotalPiasters <= 0) {
    return Number(subShareBig);
  }

  const scaledBig =
    (subShareBig * BigInt(invoiceGoodsTotalPiasters) +
      BigInt(Math.floor(invoiceSubtotalPiasters / 2))) /
    BigInt(invoiceSubtotalPiasters);

  return assertValidPiasterAmount(Number(scaledBig));
}
