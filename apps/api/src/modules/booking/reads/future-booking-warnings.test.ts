import type { Logger } from 'pino';
import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { WARNING_ITEMS_MAX } from '../../../common/limits.js';
import type { BookingsRepository } from '../repositories/bookings.repository.js';
import { FutureBookingWarnings } from './future-booking-warnings.js';

// The `future_bookings` provider for both contexts (add-employee-management design D7): P1.EMP.08 asks
// the branch query, P1.EMP.05 the status query, and a status 1 asks nothing.
const tx = {} as Tx;
const now = new Date('2026-10-05T17:00:00+06:30');
const row = (n: number) => ({
  id: `b${n}`,
  starts_at: new Date(now.getTime() + n * 60_000),
  customer_name: 'Ma Su',
});

function build(rows: ReturnType<typeof row>[]) {
  const calls: { query: string; key: unknown }[] = [];
  const warned: unknown[] = [];
  const repo = {
    bookedAfterAtBranch: async (_tx: Tx, key: unknown) => {
      calls.push({ query: 'branch', key });
      return rows;
    },
    bookedStartingAfter: async (_tx: Tx, key: unknown) => {
      calls.push({ query: 'status', key });
      return rows;
    },
  } as unknown as BookingsRepository;
  const log = { warn: (...args: unknown[]) => warned.push(args) } as unknown as Logger;
  return { provider: new FutureBookingWarnings(repo, log), calls, warned };
}

const status = (value: number) => ({
  employee_id: 'e1',
  status: value,
  effective_date: '2026-10-05',
  now,
});

describe('FutureBookingWarnings', () => {
  it('asks the status query with the moment of the request for a leaving status', async () => {
    for (const value of [0, 2, 3]) {
      const { provider, calls } = build([row(1)]);
      const out = await provider.collect(tx, status(value));
      expect(calls).toStrictEqual([
        { query: 'status', key: { employee_id: 'e1', after: now, take: WARNING_ITEMS_MAX } },
      ]);
      expect(out).toStrictEqual([
        {
          code: 'future_bookings',
          items: [{ id: 'b1', starts_at: '2026-10-05T17:01:00+06:30', customer_name: 'Ma Su' }],
        },
      ]);
    }
  });

  it('asks nothing for re-activation and answers no entry when there are no rows', async () => {
    const reactivation = build([row(1)]);
    expect(await reactivation.provider.collect(tx, status(1))).toStrictEqual([]);
    expect(reactivation.calls).toStrictEqual([]);
    expect(await build([]).provider.collect(tx, status(2))).toStrictEqual([]);
  });

  it('keeps the branch query for the context of P1.EMP.08', async () => {
    const { provider, calls } = build([row(1)]);
    await provider.collect(tx, { employee_id: 'e1', branch_id: 'b3', after: '2026-10-31' });
    expect(calls).toStrictEqual([
      {
        query: 'branch',
        key: { employee_id: 'e1', branch_id: 'b3', after: '2026-10-31', take: WARNING_ITEMS_MAX },
      },
    ]);
  });

  it('logs a warn line when the limit is reached and keeps the rows it got', async () => {
    const rows = Array.from({ length: WARNING_ITEMS_MAX }, (_, index) => row(index + 1));
    const { provider, warned } = build(rows);
    const [entry] = await provider.collect(tx, status(2));
    expect(entry?.items).toHaveLength(WARNING_ITEMS_MAX);
    expect(warned).toHaveLength(1);
  });
});
