import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PIASTERS,
  MoneyBoundaryError,
  calcBpsHalfUp,
  computeBaseQuantity,
  computeProportionalLineRefund,
  computeWholesaleInvoiceTotals,
  parseEgpToPiasters,
  piastersToEgpString,
  resolveUnitPriceWithCustomerOverride,
} from './wholesaleMoney.js';
import {
  canAccessDriverRecord,
  evaluateCreditOverride,
  evaluateDiscountOverride,
  evaluateNegativeStockOverride,
  hasErpCapability,
} from './erpRbac.js';

describe('wholesaleMoney — Integer Piaster Boundary & Arithmetic', () => {
  it('parses EGP decimals without IEEE-754 float drift and formats back cleanly', () => {
    assert.equal(parseEgpToPiasters('0'), 0);
    assert.equal(parseEgpToPiasters('125.50'), 12550);
    assert.equal(parseEgpToPiasters('19.99'), 1999);
    assert.equal(parseEgpToPiasters('0.05'), 5);
    assert.equal(parseEgpToPiasters('1000000000.00'), MAX_PIASTERS);
    assert.equal(parseEgpToPiasters('-42.75', { allowNegative: true }), -4275);

    assert.equal(piastersToEgpString(12550), '125.50');
    assert.equal(piastersToEgpString(5), '0.05');
    assert.equal(piastersToEgpString(-4275), '-42.75');
    assert.equal(piastersToEgpString(0), '0.00');
  });

  it('rejects >2 decimal places, non-numeric, negative (when disallowed), and overflow inputs', () => {
    assert.throws(() => parseEgpToPiasters('12.345'), MoneyBoundaryError);
    assert.throws(() => parseEgpToPiasters('-10.00'), MoneyBoundaryError);
    assert.throws(() => parseEgpToPiasters('1000000000.01'), MoneyBoundaryError);
    assert.throws(() => parseEgpToPiasters('abc'), MoneyBoundaryError);
    assert.throws(() => parseEgpToPiasters(''), MoneyBoundaryError);
  });

  it('calculates basis points with exact half-up integer rounding', () => {
    // 14% VAT (1400 bps) on 100.00 EGP (10000 piasters) = 1400 piasters
    assert.equal(calcBpsHalfUp(10000, 1400), 1400);
    // Half-up tie check: 500 bps (5%) on 10 piasters = 0.5 -> rounds half-up to 1 piaster
    assert.equal(calcBpsHalfUp(10, 500), 1);
    // Below half: 400 bps (4%) on 10 piasters = 0.4 -> rounds to 0 piasters
    assert.equal(calcBpsHalfUp(10, 400), 0);
    // 5% on 101 piasters = 5.05 -> 5 piasters
    assert.equal(calcBpsHalfUp(101, 500), 5);
  });

  it('computes carton <-> piece base quantity conversions safely', () => {
    // 3 cartons * 12 pieces/carton = 36 pieces
    assert.equal(computeBaseQuantity(3, 12), 36);
    // 5 pieces * 1 = 5 pieces
    assert.equal(computeBaseQuantity(5, 1), 5);
    assert.throws(() => computeBaseQuantity(0, 12), MoneyBoundaryError);
    assert.throws(() => computeBaseQuantity(2, 0), MoneyBoundaryError);
  });

  it('resolves customer-specific pricing precedence over unit and base wholesale prices', () => {
    // 1. Exact customer+unit custom price wins
    assert.deepEqual(
      resolveUnitPriceWithCustomerOverride({
        productBaseWholesalePricePiasters: 1000,
        unitSellingPricePiasters: 11500,
        conversionFactor: 12,
        customerUnitCustomPricePiasters: 11000,
        customerBaseCustomPricePiasters: 950,
      }),
      { unitPricePiasters: 11000, priceSource: 'customer_custom' }
    );

    // 2. Customer base custom price scales by conversion factor when no unit-specific override
    assert.deepEqual(
      resolveUnitPriceWithCustomerOverride({
        productBaseWholesalePricePiasters: 1000,
        unitSellingPricePiasters: 11500,
        conversionFactor: 12,
        customerUnitCustomPricePiasters: null,
        customerBaseCustomPricePiasters: 950,
      }),
      { unitPricePiasters: 11400, priceSource: 'customer_custom' }
    );

    // 3. Unit selling price beats generic scaled base wholesale
    assert.deepEqual(
      resolveUnitPriceWithCustomerOverride({
        productBaseWholesalePricePiasters: 1000,
        unitSellingPricePiasters: 11500,
        conversionFactor: 12,
      }),
      { unitPricePiasters: 11500, priceSource: 'unit' }
    );
  });

  it('computes multi-unit wholesale invoice totals with line discount, invoice discount & VAT tax', () => {
    const totals = computeWholesaleInvoiceTotals({
      items: [
        // 2 cartons @ 115.00 EGP (11500 piasters), factor 12 -> 24 base pieces, line gross 23000
        { quantity: 2, conversionFactor: 12, unitPricePiasters: 11500 },
        // 5 pieces @ 10.00 EGP (1000 piasters), 10% line discount (1000 bps) -> net 4500
        { quantity: 5, conversionFactor: 1, unitPricePiasters: 1000, lineDiscountBps: 1000 },
      ],
      invoiceDiscountBps: 500, // 5% invoice discount
      defaultTaxRateBps: 1400, // 14% VAT
      deliveryFeePiasters: 2500, // 25.00 EGP
    });

    assert.equal(totals.lines[0].baseQuantity, 24);
    assert.equal(totals.lines[1].baseQuantity, 5);
    assert.equal(totals.subtotalPiasters, 27500);
    // 5% of 27500 = 1375
    assert.equal(totals.invoiceDiscountPiasters, 1375);
    // Tax on 23000 = 3220; on 4500 = 630; sum = 3850; scaled by (27500-1375)/27500 = 0.95 -> 3658
    assert.equal(totals.taxTotalPiasters, 3658);
    // Total = (27500 - 1375) + 3658 + 2500 = 32283
    assert.equal(totals.totalPiasters, 32283);
  });

  it('computes proportional partial return refunds consistently with invoice discount/tax', () => {
    const refund = computeProportionalLineRefund({
      lineNetPiasters: 23000,
      lineBaseQuantity: 24,
      returnBaseQuantity: 12, // returning 1 carton (half of 2 cartons)
      invoiceSubtotalPiasters: 27500,
      invoiceGoodsTotalPiasters: 29783, // 32283 - 2500 delivery fee
    });
    assert.equal(refund, 12455);
  });
});

describe('erpRbac — Role Permissions & Override Authorization', () => {
  it('enforces separation of duties for Driver vs Accountant vs Sales vs Warehouse', () => {
    assert.equal(hasErpCapability('DRIVER', 'updateDeliveryStatus'), true);
    assert.equal(hasErpCapability('DRIVER', 'submitDriverHandover'), true);
    assert.equal(hasErpCapability('DRIVER', 'reconcileDriverHandover'), false);
    assert.equal(hasErpCapability('DRIVER', 'createInvoice'), false);

    assert.equal(hasErpCapability('ACCOUNTANT', 'reconcileDriverHandover'), true);
    assert.equal(hasErpCapability('ACCOUNTANT', 'approveCreditOverride'), true);
    assert.equal(hasErpCapability('ACCOUNTANT', 'approveExceptionalDiscount'), false);

    assert.equal(hasErpCapability('SALES_EMPLOYEE', 'createInvoice'), true);
    assert.equal(hasErpCapability('SALES_EMPLOYEE', 'approveCreditOverride'), false);
    assert.equal(hasErpCapability('SALES_EMPLOYEE', 'approveExceptionalDiscount'), false);

    assert.equal(hasErpCapability('WAREHOUSE_EMPLOYEE', 'receivePurchases'), true);
    assert.equal(hasErpCapability('WAREHOUSE_EMPLOYEE', 'overrideNegativeStock'), false);
  });

  it('requires authorized role and non-empty reason for discount, credit, and negative stock overrides', () => {
    // Sales employee blocked above 500 bps
    assert.equal(
      evaluateDiscountOverride({
        actorRole: 'SALES_EMPLOYEE',
        requestedDiscountBps: 800,
        maxStandardDiscountBps: 500,
        overrideReason: 'VIP shop',
      }).allowed,
      false
    );
    // Manager blocked without reason
    assert.equal(
      evaluateDiscountOverride({
        actorRole: 'MANAGER',
        requestedDiscountBps: 800,
        maxStandardDiscountBps: 500,
        overrideReason: '   ',
      }).allowed,
      false
    );
    // Manager allowed with reason
    assert.deepEqual(
      evaluateDiscountOverride({
        actorRole: 'MANAGER',
        requestedDiscountBps: 800,
        maxStandardDiscountBps: 500,
        overrideReason: 'Bulk promotion agreement',
      }),
      { allowed: true, overrideApplied: true }
    );

    // Credit override
    assert.equal(
      evaluateCreditOverride({
        actorRole: 'SALES_EMPLOYEE',
        currentBalancePiasters: 400000,
        newRemainingInvoicePiasters: 200000,
        creditLimitPiasters: 500000,
        overrideReason: 'Urgent',
      }).allowed,
      false
    );
    assert.deepEqual(
      evaluateCreditOverride({
        actorRole: 'ACCOUNTANT',
        currentBalancePiasters: 400000,
        newRemainingInvoicePiasters: 200000,
        creditLimitPiasters: 500000,
        overrideReason: 'Post-dated cheque received',
      }),
      { allowed: true, overrideApplied: true }
    );

    // Negative stock override
    assert.equal(
      evaluateNegativeStockOverride({
        actorRole: 'WAREHOUSE_EMPLOYEE',
        allowGlobalNegativeStock: false,
        resultingBaseStock: -5,
        overrideRequested: true,
        overrideReason: 'Truck arriving',
      }).allowed,
      false
    );
    assert.deepEqual(
      evaluateNegativeStockOverride({
        actorRole: 'OWNER',
        allowGlobalNegativeStock: false,
        resultingBaseStock: -5,
        overrideRequested: true,
        overrideReason: 'Incoming purchase batch verified',
      }),
      { allowed: true, overrideApplied: true }
    );
  });

  it('isolates DRIVER record access strictly to their own UID', () => {
    assert.equal(
      canAccessDriverRecord({
        actorRole: 'DRIVER',
        actorUid: 'drv-uid-1',
        recordDriverUserUid: 'drv-uid-1',
      }),
      true
    );
    assert.equal(
      canAccessDriverRecord({
        actorRole: 'DRIVER',
        actorUid: 'drv-uid-1',
        recordDriverUserUid: 'drv-uid-2',
      }),
      false
    );
  });
});
