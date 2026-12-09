import { JOB_CATALOGUE, JOB_NAMES } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../../../common/config/config.js';
import type { ErrorReporter } from '../../../common/observability/error-reporter.js';
import { Jobs } from './jobs.service.js';

// add-notifications-inbox task 5.1 — design D9 · ADR-002: an observer runs once, on the last attempt only,
// after `reporter.capture`; an observer that throws is logged and the job error still reaches pg-boss; a queue
// outside the catalogue cannot be registered.
type Work = (jobs: readonly unknown[]) => Promise<unknown>;

async function startedJobs(order: string[], logged: unknown[]) {
  let work: Work | undefined;
  const jobs = new Jobs(
    { env: { DATABASE_URL: 'postgres://u:p@localhost:1/none', JOBS_IN_API: true } } as AppConfig,
    { capture: () => order.push('capture') } as unknown as ErrorReporter,
    { error: (...args: unknown[]) => logged.push(args) } as never,
  );
  // pg-boss itself is not started: the fake takes the worker function the way `boss.work` would.
  Object.assign(jobs, {
    boss: {
      start: () => Promise.resolve(),
      schemaVersion: () => Promise.resolve(1),
      work: (_name: string, _options: unknown, handler: Work) => {
        work = handler;
        return Promise.resolve('worker');
      },
    },
  });
  return {
    jobs,
    run: async (retryCount: number, retryLimit: number) => {
      await jobs.onApplicationBootstrap();
      return work?.([{ id: 'job-1', data: {}, retryCount, retryLimit }]);
    },
  };
}

const failing = () => Promise.reject(new Error('handler failed'));

describe('add-notifications-inbox · Jobs.onDeadLetter', () => {
  it('runs an observer once, on the last attempt only, after the error report', async () => {
    const order: string[] = [];
    const { jobs, run } = await startedJobs(order, []);
    jobs.register('receipt.render', failing);
    jobs.onDeadLetter((info) => {
      order.push(`observer ${info.queue} ${info.job_id} ${info.retry_limit}`);
      return Promise.resolve();
    });
    await expect(run(1, 2)).rejects.toThrow('handler failed');
    expect(order).toStrictEqual([]);
    await expect(run(2, 2)).rejects.toThrow('handler failed');
    expect(order).toStrictEqual(['capture', 'observer receipt.render job-1 2']);
  });

  it('logs an observer that throws and still gives pg-boss the job error', async () => {
    const logged: unknown[] = [];
    const calls: string[] = [];
    const { jobs, run } = await startedJobs([], logged);
    jobs.register('receipt.render', failing);
    jobs.onDeadLetter(() => Promise.reject(new Error('emit failed')));
    jobs.onDeadLetter(() => {
      calls.push('second');
      return Promise.resolve();
    });
    await expect(run(2, 2)).rejects.toThrow('handler failed');
    expect(logged).toHaveLength(1);
    expect(calls).toStrictEqual(['second']);
  });

  it('calls no observer for a job that succeeds', async () => {
    const order: string[] = [];
    const { jobs, run } = await startedJobs(order, []);
    jobs.register('receipt.render', () => Promise.resolve());
    jobs.onDeadLetter(() => {
      order.push('observer');
      return Promise.resolve();
    });
    await run(2, 2);
    expect(order).toStrictEqual([]);
  });

  it('refuses a queue that is not in the catalogue, and accepts every catalogue queue', async () => {
    const { jobs } = await startedJobs([], []);
    expect(() => jobs.register('reports.nightly', () => Promise.resolve())).toThrow(
      /reports\.nightly is not in the job catalogue/,
    );
    for (const name of JOB_NAMES) {
      expect(() => jobs.register(name, () => Promise.resolve())).not.toThrow();
    }
  });
});

describe('add-notifications-inbox · the ADR-002 dead-letter column', () => {
  it('pins the 18 queues and the 13 / 5 split', () => {
    const raises = JOB_NAMES.filter((name) => JOB_CATALOGUE[name].dead_letter);
    const silent = JOB_NAMES.filter((name) => !JOB_CATALOGUE[name].dead_letter);
    expect(JOB_NAMES).toHaveLength(18);
    expect(silent).toStrictEqual([
      'auth.cleanup',
      'site.revalidate',
      'export.run',
      'import.run',
      'email.send',
    ]);
    expect(raises).toStrictEqual([
      'shifts.generate',
      'booking.noshow_alarm',
      'booking.noshow_autocancel',
      'attendance.detect_exceptions',
      'closing.month_end_must_return',
      'stock.reconcile_levels',
      'notifications.purge',
      'backup.watchdog',
      'uploads.purge',
      'exports.purge',
      'integrity.check_weekly',
      'receipt.render',
      'sync.code_tables',
    ]);
  });
});
