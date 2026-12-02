import { describe, expect, it } from 'vitest';

import { variantKey } from './variant-key.js';

const BLACK = '0199a3f2-0000-7000-8c01-000000000001';
const SHORT = '0199A3F2-0000-7000-8C02-000000000001';

// add-option-services task 1.1 — P2-RULE-02 · P2.OPT.03 · D-DB-04.
describe('variantKey', () => {
  it('Scenario: one value is its own lowercase id', () => {
    expect(variantKey([SHORT])).toBe(SHORT.toLowerCase());
  });

  it('Scenario: two values are sorted ascending and joined by a bar, in either order', () => {
    const key = `${BLACK}|${SHORT.toLowerCase()}`;
    expect(variantKey([SHORT, BLACK])).toBe(key);
    expect(variantKey([BLACK, SHORT])).toBe(key);
    expect(key).toHaveLength(73);
  });

  it('Scenario: the order is code-unit order, not locale order', () => {
    expect(variantKey(['b', 'B', 'a'])).toBe('a|b|b');
    expect(variantKey(['0199a3f2-aaaa', '0199a3f2-0000'])).toBe('0199a3f2-0000|0199a3f2-aaaa');
  });

  it('does not change the list it is given', () => {
    const ids = [SHORT, BLACK];
    variantKey(ids);
    expect(ids).toStrictEqual([SHORT, BLACK]);
  });
});
