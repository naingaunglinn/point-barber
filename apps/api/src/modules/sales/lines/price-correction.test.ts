import { SaleItemLineType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { correctionPathOfPrice } from './price-correction.js';

// add-price-override task 2.3 — the table of design D2 (owner PO-B = A, 18/Nov/2026 · P4-RULE-01 / 12): the
// path a price sent to a FINISHED sale points to, from the new price against the line's `unit_price_amount`.
const { SERVICE, TRANSPORT_FEE, PRODUCT } = SaleItemLineType;

describe('correctionPathOfPrice', () => {
  it.each([
    [SERVICE, 8_000n, 10_000n, 'refund'],
    [SERVICE, 12_000n, 10_000n, 'difference_sale'],
    [SERVICE, 10_000n, 10_000n, null],
    [TRANSPORT_FEE, 3_000n, 6_000n, 'refund'],
    [TRANSPORT_FEE, 8_000n, 6_000n, 'difference_sale'],
    [TRANSPORT_FEE, 6_000n, 6_000n, null],
    // an undercharged product is absorbed (P4-RULE-12): no difference sale holds a product
    [PRODUCT, 10_000n, 12_000n, 'refund'],
    [PRODUCT, 14_000n, 12_000n, null],
    [PRODUCT, 12_000n, 12_000n, null],
    [SERVICE, 0n, 10_000n, 'refund'],
  ])('line type %i: new %s against %s is %s', (lineType, next, current, path) => {
    expect(correctionPathOfPrice(lineType, next, current)).toBe(path);
  });
});
