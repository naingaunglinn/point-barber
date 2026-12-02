import { type Mmk, moneyToWire } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type DeductionInput, DeductionGroup as G, applyCaps } from './caps.js';

// add-payroll-runs task 1.8 — spec "Net pay never goes below zero; the deduction order is fixed" (P5-RULE-08
// · owner C6 · X1 = A), table-driven over the owner's cases.
const k = (value: number) => BigInt(value) as Mmk;
const line = (
  id: string,
  group: DeductionInput['group'],
  auto: number,
  override: number | null = null,
): DeductionInput => ({
  id,
  group,
  auto: k(auto),
  override: override === null ? null : k(override),
});
const figures = (gross: number, inputs: DeductionInput[]) => {
  const result = applyCaps(k(gross), inputs);
  return {
    amounts: result.lines.map((row) => moneyToWire(row.amount)),
    left: result.lines.map((row) => moneyToWire(row.left)),
    capped: result.lines.map((row) => row.capped),
    net: moneyToWire(result.net),
    deduction: moneyToWire(result.deduction),
  };
};

describe('applyCaps', () => {
  it('owner C6: gross 180,000 and an advance of 200,000 → 180,000, 20,000 left, net 0', () => {
    expect(figures(180_000, [line('adv', G.ADVANCE, 200_000)])).toMatchObject({
      amounts: [180_000],
      left: [20_000],
      capped: [true],
      net: 0,
    });
  });

  it('the absence case: 12,000 absent first, the advance gets 168,000, 32,000 left', () => {
    expect(
      figures(180_000, [line('adv', G.ADVANCE, 200_000), line('abs', G.ATTENDANCE, 12_000)]),
    ).toMatchObject({
      amounts: [168_000, 12_000],
      left: [32_000, 0],
      net: 0,
    });
  });

  it('attendance above the gross is capped and its excess is not carried', () => {
    expect(figures(180_000, [line('abs', G.ATTENDANCE, 200_000)])).toMatchObject({
      amounts: [180_000],
      left: [0],
      capped: [true],
      net: 0,
    });
  });

  it('a reversal above the gross is capped and the rest is carried: 5,000 of 8,000, 3,000 left', () => {
    expect(figures(5_000, [line('rev', G.REVERSAL, 8_000)])).toMatchObject({
      amounts: [5_000],
      left: [3_000],
      net: 0,
    });
  });

  it('advances before loans and oldest first, whatever the input order: 100,000 + 80,000', () => {
    const result = figures(180_000, [
      line('loan', G.LOAN, 50_000),
      line('adv1', G.ADVANCE, 100_000),
      line('adv2', G.ADVANCE, 150_000),
    ]);
    // The input order inside a group is the age order; the loan comes last and gets nothing.
    expect(result.amounts).toStrictEqual([0, 100_000, 80_000]);
    expect(result.left).toStrictEqual([50_000, 0, 70_000]);
  });

  it('advance 100,000 and loan 100,000 on a gross of 150,000: 100,000 and 50,000', () => {
    expect(
      figures(150_000, [line('adv', G.ADVANCE, 100_000), line('loan', G.LOAN, 100_000)]),
    ).toMatchObject({
      amounts: [100_000, 50_000],
      left: [0, 50_000],
      net: 0,
    });
  });

  it('a MANUAL deduction is never capped and goes before the advance: 300,000 squeezes it to 4,050', () => {
    expect(
      figures(304_050, [line('adv', G.ADVANCE, 100_000), line('man', G.MANUAL, 300_000)]),
    ).toMatchObject({
      amounts: [4_050, 300_000],
      net: 0,
    });
  });

  it('a manual deduction at the boundary: 304,050 gives net 0, 304,051 gives -1 (the caller refuses it)', () => {
    expect(figures(304_050, [line('man', G.MANUAL, 304_050)]).net).toBe(0);
    expect(figures(304_050, [line('man', G.MANUAL, 304_051)]).net).toBe(-1);
  });

  it('an override is the admin figure, not capped: LATE 1,500 overridden to 200,000 on 180,000 gives net -20,000', () => {
    const result = figures(180_000, [line('late', G.ATTENDANCE, 1_500, 200_000)]);
    expect(result).toMatchObject({ amounts: [200_000], net: -20_000, capped: [false] });
  });

  it('a lower override keeps the capped computed figure as auto_amount: the advance 180,000 to 100,000, net 80,000', () => {
    const result = applyCaps(k(180_000), [line('adv', G.ADVANCE, 200_000, 100_000)]);
    expect(result.lines[0]).toMatchObject({
      amount: k(100_000),
      auto_amount: k(180_000),
      capped: false,
      left: k(100_000),
    });
    expect(result.net).toBe(k(80_000));
  });

  it('a computed AUTO line that fits has auto_amount = amount and is not capped; a MANUAL line has no auto_amount', () => {
    const result = applyCaps(k(304_050), [
      line('late', G.ATTENDANCE, 2_500),
      line('man', G.MANUAL, 1_000),
    ]);
    expect(result.lines[0]).toMatchObject({
      amount: k(2_500),
      auto_amount: k(2_500),
      capped: false,
      left: k(0),
    });
    expect(result.lines[1]).toMatchObject({ amount: k(1_000), auto_amount: null, capped: false });
    expect(result).toMatchObject({ deduction: k(3_500), net: k(300_550), capped: false });
  });

  it('gross 0 caps every computed line at 0 and flags the entry; no lines gives net = gross', () => {
    expect(figures(0, [line('adv', G.ADVANCE, 200_000)])).toMatchObject({
      amounts: [0],
      left: [200_000],
      capped: [true],
    });
    expect(figures(500, [])).toMatchObject({ amounts: [], net: 500, deduction: 0 });
    expect(applyCaps(k(0), [line('adv', G.ADVANCE, 1)]).capped).toBe(true);
  });

  it('a downward reversal override leaves the rest outstanding: 900 overridden to 600 leaves 300', () => {
    const result = applyCaps(k(200_000), [line('rev', G.REVERSAL, 900, 600)]);
    expect(result.lines[0]).toMatchObject({ amount: k(600), left: k(300) });
    expect(result.net).toBe(k(199_400));
  });
});
