import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { IMPORT_JOB_EXPIRE_SECONDS, JOB_CATALOGUE } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../../../common/config/config.js';
import type { ErrorReporter } from '../../../common/observability/error-reporter.js';
import { Jobs } from './jobs.service.js';

// add-jobs-panel tasks 1.1 / 1.5 — every queue of db/scripts/queues.mjs has a catalogue row (a queue
// `reports.nightly` without one fails and is named), and `Jobs.schedule` refuses a name or cron outside it.
const here = dirname(fileURLToPath(import.meta.url));
const queuesFile = resolve(here, '../../../../../../db/scripts/queues.mjs');

describe('add-jobs-panel · the catalogue and the queues', () => {
  it('has a row for every queue of QUEUES', async () => {
    const { QUEUES } = (await import(pathToFileURL(queuesFile).href)) as {
      QUEUES: Record<string, unknown>;
    };
    const missing = Object.keys(QUEUES).filter((queue) => !(queue in JOB_CATALOGUE));
    expect(missing, `queues without a JOB_CATALOGUE row: ${missing.join(', ')}`).toStrictEqual([]);
    // The two queues of add-jobs-panel are created by the one migrate step.
    expect(Object.keys(QUEUES)).toEqual(
      expect.arrayContaining(['exports.purge', 'integrity.check_weekly']),
    );
    // No fixed count: the queue list grows. (The catalogue holds 18 jobs, ahead of the queues that exist.)
    expect(Object.keys(QUEUES).length).toBeGreaterThan(0);
  });
});

describe('add-data-import · the queue import.run', () => {
  it('has a catalogue row and a one-hour expiry (IMPORT_JOB_EXPIRE_SECONDS)', async () => {
    const { QUEUES } = (await import(pathToFileURL(queuesFile).href)) as {
      QUEUES: Record<string, { expireInSeconds?: number; retryLimit: number }>;
    };
    expect(QUEUES['import.run']?.expireInSeconds).toBe(IMPORT_JOB_EXPIRE_SECONDS);
    expect(QUEUES['import.run']?.retryLimit).toBe(3);
    expect(JOB_CATALOGUE['import.run']).toStrictEqual({
      owner_part: 8,
      cron: [],
      dead_letter: false,
    });
  });
});

describe('add-jobs-panel · Jobs.schedule', () => {
  const jobs = new Jobs(
    { env: { DATABASE_URL: 'postgres://u:p@localhost:1/none', JOBS_IN_API: false } } as AppConfig,
    {} as ErrorReporter,
    { error: () => undefined } as never,
  );

  it('accepts auth.cleanup at 0 * * * *', () => {
    expect(() => jobs.schedule('auth.cleanup', '0 * * * *')).not.toThrow();
  });

  it('refuses a cron that is not the catalogue one and a name outside it', () => {
    expect(() => jobs.schedule('auth.cleanup', '0 2 * * *')).toThrow(/not in the job catalogue/);
    expect(() => jobs.schedule('reports.nightly', '0 * * * *')).toThrow(/reports\.nightly/);
  });
});
