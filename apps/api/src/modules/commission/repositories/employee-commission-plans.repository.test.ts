import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { EmployeeCommissionPlansRepository } from './employee-commission-plans.repository.js';

// add-commission-plans task 3.3 (design D5 step 5 · CG-DB-08): no read of the repository sees an archived row,
// and every set read is bounded by the ceiling.

const EMPLOYEE = '0199a3f2-0000-7000-8000-0000000000e4';
const TODAY = new Date('2026-10-05T00:00:00Z');

function recorder() {
  const calls: { where: Record<string, unknown>; take: unknown }[] = [];
  const tx = {
    employee_commission_plans: {
      findMany: (args: { where: Record<string, unknown>; take: unknown }) => {
        calls.push(args);
        return Promise.resolve([]);
      },
    },
  } as unknown as Tx;
  return { calls, tx };
}

describe('EmployeeCommissionPlansRepository', () => {
  it.each([
    ['activeRows', (r: EmployeeCommissionPlansRepository, tx: Tx) => r.activeRows(tx, EMPLOYEE)],
    [
      'list',
      (r: EmployeeCommissionPlansRepository, tx: Tx) =>
        r.list(tx, { include_ended: true, today: TODAY }),
    ],
    [
      'currentOfPlan',
      (r: EmployeeCommissionPlansRepository, tx: Tx) => r.currentOfPlan(tx, EMPLOYEE, TODAY),
    ],
    [
      'inPeriod',
      (r: EmployeeCommissionPlansRepository, tx: Tx) => r.inPeriod(tx, { from: TODAY, to: TODAY }),
    ],
    [
      'onDate',
      (r: EmployeeCommissionPlansRepository, tx: Tx) => r.onDate(tx, EMPLOYEE, EMPLOYEE, TODAY),
    ],
  ])('%s reads non-archived rows only, with take ceiling + 1', async (name, read) => {
    const { calls, tx } = recorder();
    await read(new EmployeeCommissionPlansRepository(), tx);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.where).toMatchObject({ archived_at: null });
    expect(calls[0]?.take).toBe(name === 'onDate' ? 2 : 1_001);
  });

  it('inPeriod fails loudly above the ceiling and never cuts the set (500 internal_error)', async () => {
    const rows = Array.from({ length: 1_001 }, () => ({}));
    const tx = {
      employee_commission_plans: { findMany: () => Promise.resolve(rows) },
    } as unknown as Tx;
    await expect(
      new EmployeeCommissionPlansRepository().inPeriod(tx, { from: TODAY, to: TODAY }),
    ).rejects.toThrow(/READ_ROW_CEILING/);
  });
});
