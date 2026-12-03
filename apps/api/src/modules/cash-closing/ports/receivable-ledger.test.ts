import { describe, expect, it } from 'vitest';

import { ReceivableLedger, ReceivableLedgerRegistry } from './receivable-ledger.js';

// add-cash-outs-returns task 3.2 — the port `ReceivableLedger` has a registration point, and a call with no
// implementation registered is a clear internal error (design D1 · P5-RULE-11).
describe('ReceivableLedgerRegistry', () => {
  it('names the missing implementation when none is registered', () => {
    expect(() => new ReceivableLedgerRegistry().ledger).toThrow(/No ReceivableLedger registered/);
  });

  it('hands back the registered implementation', async () => {
    const calls: string[] = [];
    const fake: ReceivableLedger = {
      issueForCashOut: () => {
        calls.push('issue');
        return Promise.resolve({ receivable_id: 'r1' });
      },
      updateReasonForCashOut: () => Promise.resolve(),
      cancelForCashOut: () => Promise.resolve(),
      idsForCashOuts: () => Promise.resolve(new Map([['c1', 'r1']])),
    };
    const registry = new ReceivableLedgerRegistry();
    registry.use(fake);
    const tx = {} as never;
    expect(
      await registry.ledger.issueForCashOut(tx, {
        cash_out_id: 'c1',
        employee_id: 'e1',
        kind: 1,
        principal_amount: 30_000n as never,
        issued_at: new Date(0),
        actor_user_id: 'u1',
      }),
    ).toStrictEqual({ receivable_id: 'r1' });
    expect([...(await registry.ledger.idsForCashOuts(tx, ['c1']))]).toStrictEqual([['c1', 'r1']]);
    expect(calls).toStrictEqual(['issue']);
  });
});
