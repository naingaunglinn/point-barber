import { describe, expect, it } from 'vitest';

import { priceOverrideRequestSchema } from './sales.js';

// add-price-override task 1.2 — the body of P4.SAL.07 (design D3 · API-DATA-02 · API-DATA-11): whole kyats,
// 0 or more, safe integers only; the reason is trimmed and may be missing here (the service decides).
describe('priceOverrideRequestSchema', () => {
  it.each([0, 8_000, Number.MAX_SAFE_INTEGER])('accepts the price %i', (price) => {
    expect(priceOverrideRequestSchema.parse({ unit_price_amount: price })).toStrictEqual({
      unit_price_amount: price,
    });
  });

  it.each([
    ['below zero', -1],
    ['a fraction', 8_000.5],
    ['a string', '8000'],
    ['2^53', 2 ** 53],
    ['null', null],
  ])('refuses %s', (_name, price) => {
    const result = priceOverrideRequestSchema.safeParse({ unit_price_amount: price });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toStrictEqual(['unit_price_amount']);
  });

  it('refuses a body without a price', () => {
    expect(priceOverrideRequestSchema.safeParse({ reason: 'x' }).success).toBe(false);
  });

  it('trims the reason', () => {
    expect(
      priceOverrideRequestSchema.parse({ unit_price_amount: 8_000, reason: '  Short beard \n' }),
    ).toStrictEqual({ unit_price_amount: 8_000, reason: 'Short beard' });
  });

  it('allows a missing, null or all-space reason (the service answers reason_required)', () => {
    expect(priceOverrideRequestSchema.parse({ unit_price_amount: 8_000 })).toStrictEqual({
      unit_price_amount: 8_000,
    });
    expect(
      priceOverrideRequestSchema.parse({ unit_price_amount: 8_000, reason: null }).reason,
    ).toBeNull();
    expect(
      priceOverrideRequestSchema.parse({ unit_price_amount: 8_000, reason: '   ' }).reason,
    ).toBe('');
  });

  it('refuses a reason of more than 1,000 characters, accepts 1,000', () => {
    expect(
      priceOverrideRequestSchema.safeParse({ unit_price_amount: 1, reason: 'r'.repeat(1_000) })
        .success,
    ).toBe(true);
    const tooLong = priceOverrideRequestSchema.safeParse({
      unit_price_amount: 1,
      reason: 'r'.repeat(1_001),
    });
    expect(tooLong.success).toBe(false);
    expect(tooLong.error?.issues[0]?.path).toStrictEqual(['reason']);
  });

  it('drops a member it does not know (a client-sent list price has no effect)', () => {
    expect(
      priceOverrideRequestSchema.parse({ unit_price_amount: 8_000, list_price_amount: 1 }),
    ).toStrictEqual({ unit_price_amount: 8_000 });
  });
});
