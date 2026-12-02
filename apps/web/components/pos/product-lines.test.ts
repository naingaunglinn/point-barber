import { describe, expect, it } from 'vitest';

import { SaleItemLineType } from '@point/shared';

import { lineOf, saleOf } from '../../test/pos-fixtures';
import { STOCK_IDS } from '../../test/stock-fixtures';
import { activeProductLine, shelfOfNegativeStock } from './product-lines';

// add-product-lines tasks 7.1 / 7.2 — which line a picked product raises (PL6 ★) and the shelf a
// `negative_stock` warning speaks about (PL5 ★ · P6-RULE-03).
const pomade = (id: string, quantity: number, removed = false) =>
  lineOf({
    id,
    line_type: SaleItemLineType.PRODUCT,
    service_id: null,
    product_id: STOCK_IDS.POMADE,
    quantity,
    removed_at: removed ? '2026-10-05T10:20:00+06:30' : null,
  });
const negative = (quantity_on_hand: number) => ({
  code: 'negative_stock',
  params: { branch_id: STOCK_IDS.B3, product_id: STOCK_IDS.POMADE, quantity_on_hand },
});

describe('activeProductLine', () => {
  it('finds the active line of the product, never a removed one or a service line', () => {
    const sale = saleOf({ items: [lineOf(), pomade('removed', 1, true), pomade('active', 2)] });
    expect(activeProductLine(sale, STOCK_IDS.POMADE)?.id).toBe('active');
    expect(
      activeProductLine(saleOf({ items: [pomade('gone', 1, true)] }), STOCK_IDS.POMADE),
    ).toBeUndefined();
    expect(activeProductLine(sale, STOCK_IDS.SHAMPOO)).toBeUndefined();
  });
});

describe('shelfOfNegativeStock', () => {
  it('Six Pomade from a shelf of five: the level is −1, the shelf 5', () => {
    const sale = saleOf({ items: [pomade('a', 6)], warnings: [negative(-1)] });
    expect(shelfOfNegativeStock(sale)).toStrictEqual({ quantity: 5 });
  });

  it('Two lines together exceed the shelf: Pomade 4 + 2 → −1 on a shelf of 5', () => {
    const sale = saleOf({ items: [pomade('a', 4), pomade('b', 2)], warnings: [negative(-1)] });
    expect(shelfOfNegativeStock(sale)).toStrictEqual({ quantity: 5 });
  });

  it('a removed line is not on the shelf count', () => {
    const sale = saleOf({
      items: [pomade('a', 6), pomade('b', 3, true)],
      warnings: [negative(-1)],
    });
    expect(shelfOfNegativeStock(sale)).toStrictEqual({ quantity: 5 });
  });

  it('no negative_stock warning, another warning or unreadable params → null', () => {
    expect(shelfOfNegativeStock(saleOf({ items: [pomade('a', 1)], warnings: [] }))).toBeNull();
    expect(
      shelfOfNegativeStock(saleOf({ warnings: [{ code: 'not_eligible', params: {} }] })),
    ).toBeNull();
    expect(
      shelfOfNegativeStock(saleOf({ warnings: [{ code: 'negative_stock', params: { x: 1 } }] })),
    ).toBeNull();
  });
});
