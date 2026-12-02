import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { Jobs } from '../src/modules/platform/jobs/jobs.service.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-data-import task 1.8 - `TransactionRunner.run(work, { timeout_ms })` (design D6 · CG-DB-03): the default
// bound is unchanged, a shorter bound rolls the work back (a job sent in it is gone), a nested run is refused.
let t: TestApp;
let runner: TransactionRunner;
let jobs: Jobs;
let prisma: PrismaService;

beforeAll(async () => {
  t = await startTestApp();
  runner = t.app.get(TransactionRunner);
  jobs = t.app.get(Jobs);
  prisma = t.app.get(PrismaService);
});
afterAll(async () => {
  await t.close();
});

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const queued = async (key: string) => {
  const rows = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM pgboss.job WHERE name = 'import.run' AND singleton_key = ${key}`;
  return Number(rows[0]?.n ?? 0);
};

describe('add-data-import · TransactionRunner.run timeout_ms', () => {
  it('keeps the default bound: a 200 ms action commits', async () => {
    await runner.run(async (tx) => {
      await jobs.send(tx, 'import.run', { n: 1 }, { singletonKey: 'timeout-default' });
      await pause(200);
    });
    expect(await queued('timeout-default')).toBe(1);
  });

  it('rolls back an action that takes longer than timeout_ms', async () => {
    await expect(
      runner.run(
        async (tx) => {
          await jobs.send(tx, 'import.run', { n: 2 }, { singletonKey: 'timeout-short' });
          await pause(200);
        },
        { timeout_ms: 100 },
      ),
    ).rejects.toThrow();
    expect(await queued('timeout-short')).toBe(0);
  });

  it('still refuses a nested run, with or without the option', async () => {
    await expect(
      runner.run(() => runner.run(() => Promise.resolve(1), { timeout_ms: 100 }), {
        timeout_ms: 1_000,
      }),
    ).rejects.toThrow(/already inside TransactionRunner\.run/);
  });
});
