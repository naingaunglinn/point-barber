import { CashOutAccountingType, CashOutState } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { cashEvents } from './cash-events.js';

// add-cash-outs-returns task 8.2 — the builders: rooms, members, no amount (API-RT-02).
const B3 = '0190a000-0000-7000-8000-000000000003';
const B1 = '0190a000-0000-7000-8000-000000000001';
const row = {
  id: '0190a000-0000-7000-8000-0000000000c1',
  branch_id: B3,
  business_date: new Date('2026-10-05T00:00:00Z'),
  accounting_type: CashOutAccountingType.MUST_RETURN,
  cancelled_at: null,
  settled_at: null,
  converted_expense_at: null,
};
const ret = { id: 'r1', cash_out_id: row.id, branch_id: B1, business_date: '2026-10-05' as const };

describe('cashEvents', () => {
  it('created and updated go to the cash out branch room with the state', () => {
    for (const event of [cashEvents.created(row), cashEvents.updated(row)]) {
      expect(event.rooms).toStrictEqual([`branch:${B3}`]);
      expect(event.payload).toStrictEqual({
        cash_out_id: row.id,
        branch_id: B3,
        business_date: '2026-10-05',
        accounting_type: 4,
        state: CashOutState.OUTSTANDING,
      });
    }
    expect(cashEvents.created(row).name).toBe('cash_out.created');
    expect(cashEvents.updated(row).name).toBe('cash_out.updated');
  });

  it('a cancelled row has the state cancelled', () => {
    const event = cashEvents.updated({ ...row, cancelled_at: new Date() });
    expect(event.payload.state).toBe(CashOutState.CANCELLED);
  });

  it('a return into another drawer reaches both rooms, in the same drawer one', () => {
    expect(cashEvents.returnCreated(ret, B3).rooms).toStrictEqual([`branch:${B1}`, `branch:${B3}`]);
    expect(cashEvents.returnCancelled({ ...ret, branch_id: B3 }, B3).rooms).toStrictEqual([
      `branch:${B3}`,
    ]);
    expect(cashEvents.returnCancelled(ret, B3).name).toBe('cash_return.cancelled');
  });

  it('no payload carries an amount, a name or a note', () => {
    const members = [cashEvents.created(row), cashEvents.returnCreated(ret, B3)].flatMap((event) =>
      Object.keys(event.payload),
    );
    expect(members.filter((m) => /amount|name|note/.test(m))).toStrictEqual([]);
  });
});
