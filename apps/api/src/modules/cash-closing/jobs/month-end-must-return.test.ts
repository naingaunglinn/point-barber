import { type Mmk, businessDateOf } from '@point/shared';
import { describe, expect, it, vi } from 'vitest';

import { MONTH_END_BATCH } from '../../../common/limits.js';
import type { CashOutRow } from '../repositories/cash-outs.repository.js';
import { MonthEndMustReturn } from './month-end-must-return.js';

// add-cash-outs-returns tasks 7.2 / 7.3 — the run loop with recording fakes: pages of MONTH_END_BATCH, the gate asked
// once per branch and month, a failure that does not stop the rest, and the one error that makes pg-boss retry.
const NOW = new Date('2026-11-02T01:00:00+06:30');
const B3 = 'b3';

function cashOut(n: number, over: Partial<CashOutRow> = {}): CashOutRow {
  return {
    id: `c${String(n).padStart(4, '0')}`,
    branch_id: B3,
    reason_id: 'reason',
    accounting_type: 4,
    amount: 60_000n,
    business_date: new Date('2026-10-05T00:00:00Z'),
    cancelled_at: null,
    converted_expense_at: null,
    recorded_by_user_id: 'u1',
    taken_by_user_id: null,
    taken_by_name: 'Ko Aung',
    ...over,
  } as CashOutRow;
}

function build(rows: CashOutRow[], failIds: readonly string[] = [], open = false) {
  const converted: string[] = [];
  const openDays = vi.fn(() =>
    Promise.resolve(open ? [{ branch_id: B3, business_date: businessDateOf(NOW) }] : []),
  );
  const outs = {
    mustReturnCandidates: vi.fn(
      (_tx: unknown, _from: Date, after: { id: string } | null, take: number) =>
        Promise.resolve(rows.filter((row) => after === null || row.id > after.id).slice(0, take)),
    ),
    lockForUpdate: vi.fn((_tx: unknown, id: string) =>
      Promise.resolve(rows.find((row) => row.id === id) ?? null),
    ),
    update: vi.fn((_tx: unknown, id: string) => Promise.resolve(rows.find((row) => row.id === id))),
  };
  const expenses = {
    postMustReturn: vi.fn((_tx: unknown, input: { cash_out_id: string; amount: Mmk }) => {
      if (failIds.includes(input.cash_out_id)) return Promise.reject(new Error('insert failed'));
      converted.push(input.cash_out_id);
      return Promise.resolve({});
    }),
    postCashReturnReversal: vi.fn(),
  };
  const job = new MonthEndMustReturn(
    { run: (work: (tx: unknown) => unknown) => Promise.resolve(work({})) } as never,
    outs as never,
    { liveReturns: vi.fn(() => Promise.resolve([])) } as never,
    { find: vi.fn(() => Promise.resolve({ expense_category_id: 'cat' })) } as never,
    expenses as never,
    { openDays } as never,
    { emitSystem: vi.fn() } as never,
    { collect: vi.fn() } as never,
    { now: () => NOW } as never,
    { error: vi.fn() } as never,
  );
  return { job, converted, openDays, outs, expenses };
}

describe('MonthEndMustReturn.run', () => {
  it('converts 250 candidates in pages of 100, 100 and 50, none twice, and asks the gate once', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => cashOut(i));
    const { job, converted, openDays, outs } = build(rows);
    await expect(job.run()).resolves.toStrictEqual({ converted: 250 });
    expect(new Set(converted).size).toBe(250);
    expect(MONTH_END_BATCH).toBe(100);
    expect(outs.mustReturnCandidates.mock.calls.map((call) => call[3])).toStrictEqual([
      100, 100, 100,
    ]);
    // The loop asks once for B3 / October; each conversion re-checks the gate inside its own transaction.
    expect(openDays).toHaveBeenCalledTimes(1 + 250);
  });

  it('leaves everything for the next night while a day of the month is open', async () => {
    const { job, converted } = build([cashOut(1), cashOut(2)], [], true);
    await expect(job.run()).resolves.toStrictEqual({ converted: 0 });
    expect(converted).toStrictEqual([]);
  });

  it('one failing cash out does not stop the other; the run throws once naming it', async () => {
    const { job, converted } = build([cashOut(1), cashOut(2)], ['c0001']);
    await expect(job.run()).rejects.toThrow(/c0001/);
    expect(converted).toStrictEqual(['c0002']);
  });

  it('skips a cash out that is already converted when the lock re-reads it', async () => {
    const { job, converted } = build([cashOut(1, { converted_expense_at: NOW })]);
    await expect(job.run()).resolves.toStrictEqual({ converted: 0 });
    expect(converted).toStrictEqual([]);
  });
});
