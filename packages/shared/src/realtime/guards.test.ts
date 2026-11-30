import { describe, expect, it } from 'vitest';

import { moneyMember } from './guards.js';

// add-receivables task 1.5 — the `moneyMember` guard of add-realtime-gateway task 1.3 (API-RT-02: no
// event carries an amount), created here because this part is the first on main that needs it. It
// looks at numeric members only.

describe('moneyMember (API-RT-02 · ADR-008 action item 6)', () => {
  it.each(['amount', 'total_amount', 'paid_amount', 'balance_amount', 'price', 'unit_price'])(
    'a number named %s is money',
    (name) => {
      expect(moneyMember(name, 1)).toBe(true);
    },
  );

  it.each(['balance', 'tendered', 'change'])('a number named %s is money', (name) => {
    expect(moneyMember(name, 1)).toBe(true);
  });

  it.each(['total_rows', 'total', 'count', 'status'])('a number named %s is a count', (name) => {
    expect(moneyMember(name, 3)).toBe(false);
  });

  it('a string member is never money: receipt_number, change_kind, change: "lines"', () => {
    expect(moneyMember('receipt_number', 'R-0001')).toBe(false);
    expect(moneyMember('change_kind', 'lines')).toBe(false);
    expect(moneyMember('change', 'lines')).toBe(false);
  });
});
