import { describe, expect, it } from 'vitest';

import { type Mmk } from '@point/shared';

import {
  type LineValues,
  type PurchaseFormValues,
  branchTotalsOf,
  createBodyOf,
  emptyValues,
  grandTotalOf,
  hasErrors,
  headerChanges,
  itemsOf,
  lineTotalOf,
  linesChanged,
  purchasedAtOf,
  quantityOf,
  validate,
  valuesOfPurchase,
} from './form-values';
import { PURCHASE_IDS, purchaseOf } from '../../test/purchase-fixtures';

// add-purchases task 7.3 — the form's values and rules (spec "The purchase form" · PU1 ★ · PU3 ★ · CG-MONEY-01):
// totals as typed in whole kyats, the date to the time of saving or 12:00 AM MMT, empty fields refused, and the
// body of a save only for what changed.

const TODAY = '2026-10-05';
const line = (overrides: Partial<LineValues> = {}): LineValues => ({
  key: 'k1',
  id: null,
  branchId: PURCHASE_IDS.B3,
  product: { id: 'p1', name_mm: 'ပိုမိတ်', name_en: 'Pomade', sku: null },
  quantity: '5',
  unitCost: 6000n as Mmk,
  ...overrides,
});
const values = (lines: LineValues[]): PurchaseFormValues => ({ ...emptyValues(TODAY), lines });

describe('line and branch totals', () => {
  it('reads whole pieces, Myanmar digits too, and nothing else', () => {
    expect(quantityOf('5')).toBe(5);
    expect(quantityOf(' ၁၂ ')).toBe(12);
    expect(quantityOf('')).toBeNull();
    expect(quantityOf('2.5')).toBeNull();
    expect(quantityOf('-1')).toBeNull();
  });

  it('multiplies the cost by the quantity only when both are typed', () => {
    expect(lineTotalOf(line())).toBe(30_000n);
    expect(lineTotalOf(line({ quantity: '' }))).toBeNull();
    expect(lineTotalOf(line({ unitCost: null }))).toBeNull();
    expect(lineTotalOf(line({ unitCost: 0n as Mmk }))).toBe(0n);
  });

  it('Scenario: Live totals — P2’s lines give 30,000 · 0 · 55,000 and 85,000', () => {
    const lines = [
      line({ key: 'a', branchId: PURCHASE_IDS.B1 }),
      line({ key: 'b', branchId: PURCHASE_IDS.B2, quantity: '1', unitCost: 0n as Mmk }),
      line({ key: 'c' }),
      line({ key: 'd', quantity: '5', unitCost: 5000n as Mmk }),
    ];
    const totals = branchTotalsOf(lines);
    expect(totals.map((t) => [t.branchId, t.lines, t.quantity, t.amount])).toEqual([
      [PURCHASE_IDS.B1, 1, 5, 30_000n],
      [PURCHASE_IDS.B2, 1, 1, 0n],
      [PURCHASE_IDS.B3, 2, 10, 55_000n],
    ]);
    expect(grandTotalOf(totals)).toBe(85_000n);
  });

  it('counts an empty field as nothing, not as a guess', () => {
    const totals = branchTotalsOf([line({ quantity: '', unitCost: null })]);
    expect(totals[0]?.amount).toBe(0n);
    expect(totals[0]?.quantity).toBe(0);
  });
});

describe('validation', () => {
  it('Scenario: Lines start empty — Save is refused until both are typed', () => {
    const errors = validate(values([line({ quantity: '', unitCost: null })]), TODAY);
    expect(errors.byLine['k1']).toEqual({
      quantity: { code: 'required' },
      unitCost: { code: 'required' },
    });
    expect(hasErrors(errors)).toBe(true);
  });

  it('accepts each bound of the quantity and a free line', () => {
    for (const quantity of ['1', '100000']) {
      expect(hasErrors(validate(values([line({ quantity })]), TODAY))).toBe(false);
    }
    expect(hasErrors(validate(values([line({ unitCost: 0n as Mmk })]), TODAY))).toBe(false);
  });

  it('refuses a quantity of 0, 100,001 and a decimal', () => {
    expect(validate(values([line({ quantity: '0' })]), TODAY).byLine['k1']?.quantity?.code).toBe(
      'too_small',
    );
    expect(validate(values([line({ quantity: '100001' })]), TODAY).byLine['k1']?.quantity).toEqual({
      code: 'too_big',
      params: { maximum: 100000 },
    });
    expect(validate(values([line({ quantity: '1.5' })]), TODAY).byLine['k1']?.quantity?.code).toBe(
      'invalid_type',
    );
  });

  it('refuses a line total above the largest whole number the wire carries', () => {
    const big = line({ quantity: '100000', unitCost: 99_999_999_999_999n as Mmk });
    expect(validate(values([big]), TODAY).byLine['k1']?.unitCost?.code).toBe('too_big');
  });

  it('refuses no lines, a missing product or branch, and a date after today', () => {
    expect(validate(values([]), TODAY).lines).toEqual({ code: 'required' });
    const bare = validate(values([line({ product: null, branchId: '' })]), TODAY);
    expect(bare.byLine['k1']).toEqual({
      branch: { code: 'required' },
      product: { code: 'required' },
    });
    expect(validate({ ...values([line()]), date: '2026-10-06' }, TODAY).date?.code).toBe(
      'date_in_future',
    );
    expect(validate({ ...values([line()]), date: null }, TODAY).date?.code).toBe('required');
  });
});

describe('the date and the bodies', () => {
  it('Scenario: today is the time of saving, an earlier date is 12:00 AM MMT', () => {
    const now = new Date('2026-10-05T04:12:00Z');
    expect(purchasedAtOf(TODAY, TODAY, now)).toBe('2026-10-05T10:42:00+06:30');
    expect(purchasedAtOf('2026-09-30', TODAY, now)).toBe('2026-09-30T00:00:00+06:30');
  });

  it('sends whole kyats as JSON integers and a blank text as null', () => {
    const body = createBodyOf(
      { ...values([line()]), invoice: '  ', notes: ' Monthly order ' },
      '2026-10-05T10:42:00+06:30',
    );
    expect(body).toEqual({
      supplier_id: null,
      invoice_reference: null,
      purchased_at: '2026-10-05T10:42:00+06:30',
      notes: 'Monthly order',
      items: [
        { branch_id: PURCHASE_IDS.B3, product_id: 'p1', quantity: 5, unit_cost_amount: 6000 },
      ],
    });
  });

  it('keeps the stored id of a line so the replace-by-id keeps it', () => {
    expect(itemsOf([line({ id: PURCHASE_IDS.L1 })])[0]?.id).toBe(PURCHASE_IDS.L1);
    expect(itemsOf([line({ quantity: '' })])).toEqual([]);
  });

  it('a stored draft round-trips to no change, and a change shows', () => {
    const before = valuesOfPurchase(purchaseOf());
    expect(headerChanges(before, before, () => 'x')).toBeNull();
    expect(linesChanged(before, before)).toBe(false);
    expect(headerChanges(before, { ...before, invoice: 'INV-0043' }, () => 'x')).toEqual({
      invoice_reference: 'INV-0043',
    });
    expect(headerChanges(before, { ...before, supplierId: null }, () => 'x')).toEqual({
      supplier_id: null,
    });
    expect(headerChanges(before, { ...before, date: '2026-09-30' }, () => 'at')).toEqual({
      purchased_at: 'at',
    });
    expect(headerChanges(before, { ...before, notes: ' ' }, () => 'x')).toEqual({ notes: null });
    const edited = {
      ...before,
      lines: before.lines.map((l, i) => (i === 0 ? { ...l, quantity: '6' } : l)),
    };
    expect(linesChanged(before, edited)).toBe(true);
  });
});
