import { describe, expect, it } from 'vitest';

import { PaymentMethods, type PaymentMethodListRow } from '../index.js';

// add-payment-methods-admin task 1.9 — another module reaches the payment methods through `sales`
// only (design D1 · ADR-001 rule 1 · CG-ARCH-01): the interface and the row type come from the index.
describe('PaymentMethods through the sales index', () => {
  it('exports find and byCode, which call the repository', async () => {
    const row = { id: 'm1', code: 'CASH' } as PaymentMethodListRow;
    const calls: string[] = [];
    const repository = {
      find: (_db: unknown, id: string) => (calls.push(`find ${id}`), Promise.resolve(row)),
      byCode: (_db: unknown, code: string) => (calls.push(`byCode ${code}`), Promise.resolve(row)),
    };
    const methods = new PaymentMethods(repository as never);
    expect(await methods.find({} as never, 'm1')).toBe(row);
    expect(await methods.byCode({} as never, 'CASH')).toBe(row);
    expect(calls).toStrictEqual(['find m1', 'byCode CASH']);
  });
});
