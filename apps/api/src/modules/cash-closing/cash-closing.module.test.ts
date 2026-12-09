import { JOB_CATALOGUE } from '@point/shared';
import { describe, expect, it, vi } from 'vitest';

import { CashClosingModule } from './cash-closing.module.js';

// add-cash-outs-returns task 7.4 — the module registers the handler and the nightly schedule of the queue, and the
// queue is one whose last failure raises `job.failed` (JOB_CATALOGUE.dead_letter).
describe('CashClosingModule.onModuleInit · the month-end job', () => {
  it('registers closing.month_end_must_return and schedules it at 01:00', async () => {
    const register = vi.fn();
    const schedule = vi.fn();
    const run = vi.fn(() => Promise.resolve({ converted: 0 }));
    const noop = { use: vi.fn(), register: vi.fn(), contribute: vi.fn() };
    const module = new CashClosingModule(
      noop as never,
      {} as never,
      {} as never,
      {} as never,
      noop as never,
      noop as never,
      {} as never,
      noop as never,
      { register, schedule } as never,
      { run } as never,
      {} as never,
      { register: vi.fn() } as never,
    );
    module.onModuleInit();
    expect(register).toHaveBeenCalledWith('closing.month_end_must_return', expect.any(Function));
    expect(schedule).toHaveBeenCalledWith('closing.month_end_must_return', '0 1 * * *');
    // The handler runs the job and lets its error through, so pg-boss retries and, after the last retry, reports it.
    const handler = register.mock.calls[0]?.[1] as () => Promise<void>;
    await handler();
    expect(run).toHaveBeenCalledOnce();
    run.mockRejectedValueOnce(new Error('failed for c1'));
    await expect(handler()).rejects.toThrow('failed for c1');
  });

  it('the queue is in the catalogue with the dead letter on', () => {
    expect(JOB_CATALOGUE['closing.month_end_must_return']).toStrictEqual({
      owner_part: 7,
      cron: ['0 1 * * *'],
      dead_letter: true,
    });
  });
});
