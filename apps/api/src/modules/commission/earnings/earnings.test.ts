import { describe, expect, it, vi } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Earnings } from './earnings.js';

// add-commission-estimate task 1.17 — "Many assignments": a read of more than READ_ROW_CEILING assignments fails with
// an error (500 `internal_error`) and no partial figure is returned; no sales statement runs after it.
describe('add-commission-estimate · Earnings.mine · the ceiling of the assignments read', () => {
  it('fails with the read error and never reaches the sales port', async () => {
    const reads = {
      assignmentsInPeriod: vi
        .fn()
        .mockRejectedValue(
          new Error(
            'EmployeeCommissionPlansRepository.inPeriod: more than 1000 rows (READ_ROW_CEILING)',
          ),
        ),
    };
    const base = vi.fn();
    const registry = { sales: { base }, published: { find: vi.fn() } };
    const earnings = new Earnings(
      reads as never,
      registry as never,
      { isOn: vi.fn() } as never,
      { now: () => new Date('2026-10-05T17:00:00+06:30') } as never,
    );
    await expect(
      earnings.mine({} as Tx, 'e', { month: '2026-10', day: '2026-10-05' }),
    ).rejects.toThrow('READ_ROW_CEILING');
    expect(base).not.toHaveBeenCalled();
  });
});
