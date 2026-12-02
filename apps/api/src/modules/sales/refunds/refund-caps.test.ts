import { type Mmk, RefundKind, SaleItemLineType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type RefundLine, RefundCaps } from './refund-caps.js';

// add-refunds task 2.1 — the pure caps with the scenario numbers of the spec: SA (Haircut 10,000, Shave
// 3,000, Hair wash 2,000 = 15,000), SD (nets 7,273 and 2,727), SE (2 Pomades), the sale-level check and
// the two kind 2 limits (SA 15,000, SC 10,000). Money is Mmk (bigint).

const m = (value: number): Mmk => BigInt(value) as Mmk;
const SERVICE = SaleItemLineType.SERVICE;
const PRODUCT = SaleItemLineType.PRODUCT;

function line(
  id: string,
  type: SaleItemLineType,
  net: number,
  over: Partial<{ quantity: number; refunded_amount: number; refunded_quantity: number }> = {},
): RefundLine {
  return {
    id,
    line_type: type,
    quantity: over.quantity ?? 1,
    net: m(net),
    refunded_amount: m(over.refunded_amount ?? 0),
    refunded_quantity: over.refunded_quantity ?? 0,
  };
}

const SA = [
  line('haircut', SERVICE, 10_000),
  line('shave', SERVICE, 3_000),
  line('wash', SERVICE, 2_000),
];
const SD = [line('haircut', SERVICE, 7_273), line('shave', SERVICE, 2_727)];
const POMADE = line('pomade', PRODUCT, 24_000, { quantity: 2 });

function kind1(
  lines: readonly RefundLine[],
  items: readonly { id: string; amount: number; quantity?: number }[],
  over: { total?: number; earlier?: number } = {},
) {
  return RefundCaps.check({
    kind: RefundKind.SALE_REFUND,
    lines,
    items: items.map((i) => ({
      sale_item_id: i.id,
      quantity: i.quantity ?? 1,
      amount: m(i.amount),
    })),
    total_amount: m(over.total ?? 1_000_000),
    kind1_refunded: m(over.earlier ?? 0),
    non_cash_paid: m(0),
  });
}

describe('RefundCaps.check, kind 1 lines', () => {
  it.each([
    ['the Shave in full', [{ id: 'shave', amount: 3_000 }], true],
    ['one kyat over the Shave', [{ id: 'shave', amount: 3_001 }], false],
    ['Haircut at its limit', [{ id: 'haircut', amount: 10_000 }], true],
    ['one kyat over Haircut', [{ id: 'haircut', amount: 10_001 }], false],
  ])('SA: %s', (_name, items, ok) => {
    expect(kind1(SA, items).ok).toBe(ok);
  });

  it('sums two lines (Shave 3,000 + Hair wash 2,000 = 5,000)', () => {
    const result = kind1(SA, [
      { id: 'shave', amount: 3_000 },
      { id: 'wash', amount: 2_000 },
    ]);
    expect(result).toMatchObject({ ok: true, amount: m(5_000) });
  });

  it('answers the line and its remaining amount: Haircut after 6,000 + 4,000, then 1 gives 0', () => {
    const done = [line('haircut', SERVICE, 10_000, { refunded_amount: 10_000 })];
    expect(kind1(done, [{ id: 'haircut', amount: 1 }])).toStrictEqual({
      ok: false,
      sale_item_id: 'haircut',
      remaining_amount: m(0),
    });
  });

  it('two partials of the Shave: 1,000 then 2,000 (the second also stores quantity 1)', () => {
    const first = kind1(SA, [{ id: 'shave', amount: 1_000 }]);
    expect(first).toMatchObject({ ok: true, items: [{ quantity: 1, amount: m(1_000) }] });
    const rest = [line('shave', SERVICE, 3_000, { refunded_amount: 1_000 })];
    expect(kind1(rest, [{ id: 'shave', amount: 2_000 }])).toMatchObject({ ok: true });
    expect(kind1(rest, [{ id: 'shave', amount: 2_001 }])).toMatchObject({
      ok: false,
      remaining_amount: m(2_000),
    });
  });

  it('a discounted line is capped at its net: SD Shave 3,000 gives 2,727; 2,727 passes', () => {
    expect(kind1(SD, [{ id: 'shave', amount: 3_000 }])).toStrictEqual({
      ok: false,
      sale_item_id: 'shave',
      remaining_amount: m(2_727),
    });
    expect(kind1(SD, [{ id: 'shave', amount: 2_727 }])).toMatchObject({ ok: true });
  });

  it('a SERVICE quantity sent as 0 or 3 is not checked and stored as 1, moving no stock', () => {
    for (const quantity of [0, 3]) {
      expect(kind1(SA, [{ id: 'shave', amount: 500, quantity }])).toMatchObject({
        ok: true,
        items: [{ quantity: 1, moves_stock: false }],
      });
    }
  });
});

describe('RefundCaps.check, PRODUCT lines', () => {
  it('2 Pomades asked 3 is refused with the amount left; 1 and 2 pass and move stock', () => {
    expect(kind1([POMADE], [{ id: 'pomade', amount: 12_000, quantity: 3 }])).toStrictEqual({
      ok: false,
      sale_item_id: 'pomade',
      remaining_amount: m(24_000),
    });
    expect(kind1([POMADE], [{ id: 'pomade', amount: 12_000, quantity: 1 }])).toMatchObject({
      ok: true,
      items: [{ quantity: 1, moves_stock: true }],
    });
    expect(kind1([POMADE], [{ id: 'pomade', amount: 24_000, quantity: 2 }])).toMatchObject({
      ok: true,
    });
  });

  it('the remaining quantity counts earlier refunds: 1 of 2 back, 2 asked is refused', () => {
    const half = line('pomade', PRODUCT, 24_000, {
      quantity: 2,
      refunded_amount: 12_000,
      refunded_quantity: 1,
    });
    expect(kind1([half], [{ id: 'pomade', amount: 12_000, quantity: 2 }]).ok).toBe(false);
    expect(kind1([half], [{ id: 'pomade', amount: 12_000, quantity: 1 }]).ok).toBe(true);
  });

  it('quantity 0 is a price-only refund: stores 0, moves no stock, ignores the quantity cap', () => {
    expect(kind1([POMADE], [{ id: 'pomade', amount: 4_000, quantity: 0 }])).toMatchObject({
      ok: true,
      amount: m(4_000),
      items: [{ quantity: 0, moves_stock: false }],
    });
    const used = line('pomade', PRODUCT, 24_000, {
      quantity: 2,
      refunded_amount: 12_000,
      refunded_quantity: 2,
    });
    expect(kind1([used], [{ id: 'pomade', amount: 12_000, quantity: 0 }]).ok).toBe(true);
  });

  it('quantity 0 is still held by the amount limit', () => {
    expect(kind1([POMADE], [{ id: 'pomade', amount: 24_001, quantity: 0 }])).toMatchObject({
      ok: false,
      sale_item_id: 'pomade',
    });
  });
});

describe('RefundCaps.check, the sale-level limit', () => {
  it('total 10,000, earlier 9,000, asked 2,000 with passing lines gives a null line and 1,000', () => {
    const lines = [line('haircut', SERVICE, 10_000)];
    expect(
      kind1(lines, [{ id: 'haircut', amount: 2_000 }], { total: 10_000, earlier: 9_000 }),
    ).toStrictEqual({ ok: false, sale_item_id: null, remaining_amount: m(1_000) });
    expect(
      kind1(lines, [{ id: 'haircut', amount: 1_000 }], { total: 10_000, earlier: 9_000 }),
    ).toMatchObject({ ok: true });
  });

  it('the whole of SA, 15,000, passes', () => {
    expect(
      kind1(
        SA,
        [
          { id: 'haircut', amount: 10_000 },
          { id: 'shave', amount: 3_000 },
          { id: 'wash', amount: 2_000 },
        ],
        { total: 15_000 },
      ),
    ).toMatchObject({ ok: true, amount: m(15_000) });
  });
});

describe('RefundCaps.check, kind 2', () => {
  const overpay = (amount: number, total: number, nonCash: number, kind1Done = 0) =>
    RefundCaps.check({
      kind: RefundKind.OVERPAYMENT_RETURN,
      lines: SA,
      items: [],
      total_amount: m(total),
      kind1_refunded: m(kind1Done),
      non_cash_paid: m(nonCash),
      amount: m(amount),
    });

  it('SA (cash 15,000): 15,000 passes, 15,001 gives 15,000', () => {
    expect(overpay(15_000, 15_000, 0)).toMatchObject({ ok: true, amount: m(15_000), items: [] });
    expect(overpay(15_001, 15_000, 0)).toStrictEqual({
      ok: false,
      sale_item_id: null,
      remaining_amount: m(15_000),
    });
  });

  it('SC (total 8,000, KBZPay 10,000): the larger figure 10,000 is the limit', () => {
    expect(overpay(10_000, 8_000, 10_000).ok).toBe(true);
    expect(overpay(10_001, 8_000, 10_000)).toMatchObject({
      ok: false,
      remaining_amount: m(10_000),
    });
  });

  it('is independent of kind 1: a full kind 1 refund leaves the kind 2 limit at 15,000', () => {
    expect(overpay(15_000, 15_000, 0, 15_000).ok).toBe(true);
  });

  it('kind 1 does not use the kind 2 amount', () => {
    const result = RefundCaps.check({
      kind: RefundKind.SALE_REFUND,
      lines: SA,
      items: [{ sale_item_id: 'haircut', quantity: 1, amount: m(10_000) }],
      total_amount: m(15_000),
      kind1_refunded: m(0),
      non_cash_paid: m(0),
      amount: m(12_000),
    });
    expect(result).toMatchObject({ ok: true, amount: m(10_000) });
  });
});
