import { describe, expect, it } from 'vitest';

import { EmployeeReceivableStatus } from '../constants/status.js';

import { REALTIME_EVENTS, receivableChanged } from './events.js';
import { moneyMember } from './guards.js';

// add-receivables task 1.5 — spec "`receivable.changed` goes to the employee and the payroll holders"
// (API-RT-02 · ADR-008): the row of the catalogue and its payload without an amount.

const ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';

describe('add-receivables · the receivable.changed catalogue row (task 1.5)', () => {
  it('is registered once, with the employee_receivables entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'receivable.changed')).toHaveLength(1);
    expect(receivableChanged.entity).toStrictEqual({
      type: 'employee_receivables',
      id_member: 'receivable_id',
    });
  });

  it('accepts { receivable_id, employee_id, status } and nothing else', () => {
    const payload = { receivable_id: ID, employee_id: ID, status: EmployeeReceivableStatus.ACTIVE };
    expect(receivableChanged.payload.safeParse(payload).success).toBe(true);
    expect(receivableChanged.payload.safeParse({ ...payload, balance_amount: 1 }).success).toBe(
      false,
    );
    expect(receivableChanged.payload.safeParse({ ...payload, reason: 'Rent' }).success).toBe(false);
    expect(receivableChanged.payload.safeParse({ ...payload, status: 3 }).success).toBe(false);
  });

  it('has no _amount member: no member of the payload is a money member', () => {
    const names = Object.keys(receivableChanged.payload.shape);
    expect(names).toStrictEqual(['receivable_id', 'employee_id', 'status']);
    for (const name of names) expect(moneyMember(name, 1)).toBe(false);
    expect(names.some((name) => name.endsWith('_amount'))).toBe(false);
  });
});
