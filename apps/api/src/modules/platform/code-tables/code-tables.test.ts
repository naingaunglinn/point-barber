import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { Jobs } from '../jobs/jobs.service.js';
import { CodeTables } from './code-tables.js';

// `runAll` has two callers in one process: the `sync.code_tables` job sent at start and `runSeed` (the CLI and the
// integration helper). The steps are check-then-insert (`PaymentMethodSeed.ensure` and the others), so two runs that
// interleave both see a row missing and both insert it — `payment_methods_company_id_code_idx` refused the second in
// CI run 47966640070 (receipt-render-job.int). The runs must not overlap.

const log = { info: vi.fn() } as unknown as Logger;
const jobs = { register: vi.fn(), sendAtStart: vi.fn() } as unknown as Jobs;

function tables(trace: string[]): CodeTables {
  const t = new CodeTables(jobs, log);
  for (const [name, order] of [
    ['catalogue', 10],
    ['payment methods', 30],
  ] as const) {
    t.contribute(name, order, async () => {
      trace.push(`${name} start`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      trace.push(`${name} end`);
    });
  }
  return t;
}

describe('CodeTables.runAll', () => {
  it('runs the steps by ascending order', async () => {
    const trace: string[] = [];
    await tables(trace).runAll();
    expect(trace).toStrictEqual([
      'catalogue start',
      'catalogue end',
      'payment methods start',
      'payment methods end',
    ]);
  });

  it('two calls at once never interleave: the second runs every step after the first has ended', async () => {
    const trace: string[] = [];
    const t = tables(trace);
    await Promise.all([t.runAll(), t.runAll()]);
    expect(trace).toStrictEqual([
      'catalogue start',
      'catalogue end',
      'payment methods start',
      'payment methods end',
      'catalogue start',
      'catalogue end',
      'payment methods start',
      'payment methods end',
    ]);
  });

  it('a failed run does not block the next one, and its error reaches its own caller', async () => {
    const t = new CodeTables(jobs, log);
    let calls = 0;
    t.contribute('flaky', 10, () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error('step failed')) : Promise.resolve();
    });
    const first = t.runAll();
    const second = t.runAll();
    await expect(first).rejects.toThrow('step failed');
    await expect(second).resolves.toBeUndefined();
    expect(calls).toBe(2);
  });
});
