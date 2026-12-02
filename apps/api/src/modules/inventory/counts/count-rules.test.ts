import { ProductStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { isCounted } from './count-scope.js';

// add-stock-counts task 2.4 — the pure product-set rule of P6-RULE-10 (design D5 · D15): an ACTIVE product with no
// level row (quantity 0) is counted, an INACTIVE one at 0 is not, an INACTIVE one with stock — positive or negative —
// is. Archived products and categories are filtered by the statement, not by this rule.
describe('isCounted', () => {
  it.each([
    [ProductStatus.ACTIVE, 0, true],
    [ProductStatus.ACTIVE, 5, true],
    [ProductStatus.ACTIVE, -2, true],
    [ProductStatus.INACTIVE, 0, false],
    [ProductStatus.INACTIVE, 3, true],
    [ProductStatus.INACTIVE, -1, true],
  ])('status %i, quantity %i → %s', (status, quantity, expected) => {
    expect(isCounted({ status, expected_quantity: quantity })).toBe(expected);
  });
});
