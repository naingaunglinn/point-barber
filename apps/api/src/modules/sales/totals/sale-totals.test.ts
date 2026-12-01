import { type Mmk, moneyFromWire, moneyToWire, ratePercentToHundredths } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type ChargeRates,
  type FinishRefusal,
  type TotalsLine,
  type TotalsPayment,
  computeSaleTotals,
  finishRefusal,
} from './sale-totals.js';

// add-walkin-visit-checkout task 6.1 — the SaleTotals.compute table of design D13 (D8 · P4-RULE-06 ·
// D-PLT-04 · CG-TEST-03): subtotal over lines without removed_at, no discount / service charge / tax
// in this change, paid over non-voided payments, remaining and change never negative, and FINISH
// allowed only when paid ≥ total, the excess is covered by non-cash payments (owner B5) and the change
// is at most MAX_OVER_TRANSFER_CHANGE_AMOUNT (owner WR1 — task 15.3).
const ks = (amount: number): Mmk => moneyFromWire(amount);
const line = (unit: number, over: Partial<TotalsLine> = {}): TotalsLine => ({
  unit_price: ks(unit),
  quantity: 1,
  removed: false,
  ...over,
});
const cash = (amount: number, voided = false): TotalsPayment => ({
  amount: ks(amount),
  is_cash: true,
  voided,
});
const kbzpay = (amount: number, voided = false): TotalsPayment => ({
  amount: ks(amount),
  is_cash: false,
  voided,
});

const wire = (lines: TotalsLine[], payments: TotalsPayment[]) => {
  const totals = computeSaleTotals(lines, payments);
  return {
    subtotal: moneyToWire(totals.subtotal),
    total: moneyToWire(totals.total),
    paid: moneyToWire(totals.paid),
    remaining: moneyToWire(totals.remaining),
    change_due: moneyToWire(totals.change_due),
    non_cash_paid: moneyToWire(totals.non_cash_paid),
    finish_allowed: totals.finish_allowed,
  };
};

describe('computeSaleTotals (design D8 / D13)', () => {
  it('8,000 — one Haircut, nothing paid', () => {
    expect(wire([line(8000)], [])).toStrictEqual({
      subtotal: 8000,
      total: 8000,
      paid: 0,
      remaining: 8000,
      change_due: 0,
      non_cash_paid: 0,
      finish_allowed: false,
    });
  });

  it('8,000 + 3,000 = 11,000', () => {
    expect(wire([line(8000), line(3000)], []).total).toBe(11000);
  });

  it('10,000 + 3,000 + 2,000 with Hair wash removed = 13,000', () => {
    expect(wire([line(10000), line(3000), line(2000, { removed: true })], []).total).toBe(13000);
  });

  it('a quantity multiplies the unit price: 2,000 × 3 = 6,000', () => {
    expect(wire([line(2000, { quantity: 3 })], []).subtotal).toBe(6000);
  });

  it('Cash 5,000 on 11,000 → remaining 6,000, not finishable', () => {
    expect(wire([line(8000), line(3000)], [cash(5000)])).toMatchObject({
      paid: 5000,
      remaining: 6000,
      change_due: 0,
      finish_allowed: false,
    });
  });

  it('a voided payment counts for nothing', () => {
    expect(wire([line(8000)], [cash(8000, true), kbzpay(2000, true)])).toMatchObject({
      paid: 0,
      remaining: 8000,
      non_cash_paid: 0,
    });
  });

  it('Cash 8,000 on 8,000 → finishable, no change', () => {
    expect(wire([line(8000)], [cash(8000)])).toMatchObject({
      remaining: 0,
      change_due: 0,
      finish_allowed: true,
    });
  });

  it('KBZPay 10,000 on 8,000 → change 2,000, allowed', () => {
    expect(wire([line(8000)], [kbzpay(10000)])).toMatchObject({
      remaining: 0,
      change_due: 2000,
      non_cash_paid: 10000,
      finish_allowed: true,
    });
  });

  it('Cash 5,000 + KBZPay 10,000 on 11,000 → change 4,000, allowed (4,000 ≤ 10,000)', () => {
    expect(wire([line(8000), line(3000)], [cash(5000), kbzpay(10000)])).toMatchObject({
      paid: 15000,
      change_due: 4000,
      finish_allowed: true,
    });
  });

  it('Cash 8,000 + KBZPay 2,000 on 8,000 → change 2,000, allowed (2,000 ≤ 2,000)', () => {
    expect(wire([line(8000)], [cash(8000), kbzpay(2000)])).toMatchObject({
      change_due: 2000,
      finish_allowed: true,
    });
  });

  it('Cash 11,000 on 8,000 → excess 3,000 > 0 non-cash → not allowed', () => {
    expect(wire([line(8000)], [cash(11000)])).toMatchObject({
      change_due: 3000,
      non_cash_paid: 0,
      finish_allowed: false,
    });
  });

  // Task 15.3 — owner sheet WR1 (API Part 4 v1.4 P4-RULE-10 #12): the change is at most 10,000 Ks.
  it('KBZPay 18,000 on 8,000 → change 10,000, allowed (10,000 ≤ 10,000)', () => {
    expect(wire([line(8000)], [kbzpay(18000)])).toMatchObject({
      remaining: 0,
      change_due: 10000,
      non_cash_paid: 18000,
      finish_allowed: true,
    });
  });

  it('KBZPay 18,001 on 8,000 → change 10,001 > 10,000, not allowed', () => {
    expect(wire([line(8000)], [kbzpay(18001)])).toMatchObject({
      change_due: 10001,
      non_cash_paid: 18001,
      finish_allowed: false,
    });
  });

  it('KBZPay 20,000 on 8,000 → change 12,000, not allowed', () => {
    expect(wire([line(8000)], [kbzpay(20000)])).toMatchObject({
      remaining: 0,
      change_due: 12000,
      non_cash_paid: 20000,
      finish_allowed: false,
    });
  });

  it('an empty sale totals 0 and is finishable only by the visit rules, not here', () => {
    expect(wire([], [])).toMatchObject({ total: 0, remaining: 0, finish_allowed: true });
  });
});

// The money checks of FINISH step 12 in their order (P4-RULE-10 #12 · owner B5 / WR1): FINISH answers
// with this code, and `finish_allowed` is "no refusal" — one rule for both.
describe('finishRefusal (FINISH step 12)', () => {
  it.each<[string, TotalsLine[], TotalsPayment[], FinishRefusal | null]>([
    [
      'Cash 5,000 on 11,000 → money missing',
      [line(8000), line(3000)],
      [cash(5000)],
      'amount_mismatch',
    ],
    ['Cash 11,000 on 8,000 → a cash excess', [line(8000)], [cash(11000)], 'amount_mismatch'],
    // payments spec "A cash excess above the limit still answers amount_mismatch".
    [
      'Cash 15,000 + KBZPay 1,000 on 5,000 → excess 11,000 > 1,000 non-cash, before the change limit',
      [line(10000, { removed: true }), line(3000), line(2000)],
      [cash(15000), kbzpay(1000)],
      'amount_mismatch',
    ],
    ['Cash 8,000 on 8,000', [line(8000)], [cash(8000)], null],
    ['KBZPay 18,000 on 8,000 → change 10,000', [line(8000)], [kbzpay(18000)], null],
    ['KBZPay 18,001 on 8,000 → change 10,001', [line(8000)], [kbzpay(18001)], 'change_too_large'],
    ['KBZPay 25,000 on 10,000 → change 15,000', [line(10000)], [kbzpay(25000)], 'change_too_large'],
  ])('%s', (_name, lines, payments, refusal) => {
    const totals = computeSaleTotals(lines, payments);
    expect(finishRefusal(totals)).toBe(refusal);
    expect(totals.finish_allowed).toBe(refusal === null);
  });
});

// add-tax-service-charge task 3.1 / 3.4 (unit part) — the formula of design D2 (P4-RULE-06 · D-PAY-08 ·
// TS-1 = A): service charge = half-up of the rate on the net; tax = half-up of the rate on the net plus the
// service charge; total = net + both. Rates are whole percents typed by the tests (not the shop's rates).
const rates = (serviceCharge: number, tax: number): ChargeRates => ({
  service_charge: ratePercentToHundredths(serviceCharge),
  tax: ratePercentToHundredths(tax),
});
const charged = (lines: TotalsLine[], serviceCharge: number, tax: number) => {
  const totals = computeSaleTotals(lines, [], rates(serviceCharge, tax));
  return [totals.subtotal, totals.service_charge, totals.tax, totals.total].map(moneyToWire);
};
const haircutAndShave = [line(8000), line(3000)];

describe('computeSaleTotals with the charges (add-tax-service-charge D2)', () => {
  it.each<[string, TotalsLine[], number, number, number[]]>([
    ['10 % / 5 % on 11,000', haircutAndShave, 10, 5, [11000, 1100, 605, 12705]],
    ['service charge alone', haircutAndShave, 10, 0, [11000, 1100, 0, 12100]],
    ['tax alone', haircutAndShave, 0, 5, [11000, 0, 550, 11550]],
    ['5 % / 5 % — 577.5 up', haircutAndShave, 5, 5, [11000, 550, 578, 12128]],
    ['7 % / 2 % — 235.4 down', haircutAndShave, 7, 2, [11000, 770, 235, 12005]],
    ['7 % / 1 % — 117.7 up', haircutAndShave, 7, 1, [11000, 770, 118, 11888]],
    ['100 % service charge', haircutAndShave, 100, 0, [11000, 11000, 0, 22000]],
    ['10 % / 5 % on 10,000', [line(10000)], 10, 5, [10000, 1000, 550, 11550]],
    [
      'a removed line leaves the base',
      [line(8000), line(3000, { removed: true })],
      10,
      0,
      [8000, 800, 0, 8800],
    ],
    ['both OFF (rate 0) charge nothing', haircutAndShave, 0, 0, [11000, 0, 0, 11000]],
    // Task 3.4 — every active line is in the base (TS-1 b): a product-priced line, a transport fee.
    [
      'a product line, 2 × 12,000',
      [line(12000, { quantity: 2 })],
      10,
      5,
      [24000, 2400, 1320, 27720],
    ],
    [
      'a transport fee beside a service line',
      [line(8000), line(6000)],
      10,
      5,
      [14000, 1400, 770, 16170],
    ],
    ['a difference sale of 3,000', [line(3000)], 10, 5, [3000, 300, 165, 3465]],
  ])('%s', (_name, lines, serviceCharge, tax, expected) => {
    expect(charged(lines, serviceCharge, tax)).toStrictEqual(expected);
  });

  it('with no charges argument the result is the old one, and the rates are 0', () => {
    const totals = computeSaleTotals(haircutAndShave, []);
    expect([totals.service_charge, totals.tax, totals.total]).toStrictEqual([0n, 0n, 11000n]);
    expect([totals.service_charge_rate, totals.tax_rate]).toStrictEqual([0n, 0n]);
  });

  it('returns the two rates it used, in hundredths of a percent', () => {
    const totals = computeSaleTotals(haircutAndShave, [], rates(10, 5));
    expect([totals.service_charge_rate, totals.tax_rate]).toStrictEqual([1000n, 500n]);
  });

  it('a net of 0 with a rate above 0 charges 0 and keeps the rate', () => {
    const totals = computeSaleTotals([], [], rates(10, 5));
    expect([totals.service_charge, totals.tax, totals.total]).toStrictEqual([0n, 0n, 0n]);
    expect(totals.service_charge_rate).toBe(1000n);
  });

  it('12,705 against KBZPay 15,000 → change 2,295, allowed', () => {
    const totals = computeSaleTotals(haircutAndShave, [kbzpay(15000)], rates(10, 5));
    expect([totals.remaining, totals.change_due, totals.finish_allowed]).toStrictEqual([
      0n,
      2295n,
      true,
    ]);
  });

  it('12,705 against KBZPay 25,000 → change 12,295, change_too_large', () => {
    const totals = computeSaleTotals(haircutAndShave, [kbzpay(25000)], rates(10, 5));
    expect([totals.change_due, totals.finish_allowed]).toStrictEqual([12295n, false]);
    expect(finishRefusal(totals)).toBe('change_too_large');
  });

  it('Cash 5,000 + KBZPay 7,705 on 12,705 → paid in full, nothing to return', () => {
    const totals = computeSaleTotals(haircutAndShave, [cash(5000), kbzpay(7705)], rates(10, 5));
    expect([totals.remaining, totals.change_due, totals.finish_allowed]).toStrictEqual([
      0n,
      0n,
      true,
    ]);
  });

  it('Cash 11,000 on 12,705 → remaining 1,705, not finishable', () => {
    const totals = computeSaleTotals(haircutAndShave, [cash(11000)], rates(10, 5));
    expect([totals.remaining, totals.finish_allowed]).toStrictEqual([1705n, false]);
  });
});
