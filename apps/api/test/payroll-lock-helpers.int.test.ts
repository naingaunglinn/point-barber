import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { PayrollLock } from '../src/modules/payroll/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-payroll-runs task 2.2 — `PayrollLock.lockShared` and `lockExclusive` (spec "`PayrollLock` is complete…" ·
// P5-RULE-10 · CG-DB-08): the same key, shared and exclusive modes, two connections. A fresh database, because
// the test holds locks that would stall other tests.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let lock: PayrollLock;

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url, now: new Date('2026-10-05T10:00:00+06:30') });
  prisma = t.app.get(PrismaService);
  lock = t.app.get(PayrollLock);
  await testCompany(prisma);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

const WAIT_STEP_MS = 25;
const WAIT_LIMIT_MS = 10_000;

/** The number of backends waiting for an advisory lock of this database. */
const waiting = async (): Promise<number> => {
  const [row] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_locks
    WHERE locktype = 'advisory' AND NOT granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
  return row?.n ?? 0;
};

async function untilWaiting(): Promise<void> {
  for (let waited = 0; waited < WAIT_LIMIT_MS; waited += WAIT_STEP_MS) {
    if ((await waiting()) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
  throw new Error('no backend waited for the payroll lock');
}

describe('add-payroll-runs · payroll · PayrollLock.lockShared / lockExclusive', () => {
  it('two lockShared calls do not wait for each other', async () => {
    await prisma.$transaction(async (first) => {
      await lock.lockShared(first);
      // the second transaction commits while the first still holds its lock
      await prisma.$transaction((second) => lock.lockShared(second), { timeout: 5_000 });
    });
    expect(await waiting()).toBe(0);
  });

  it('lockExclusive waits until the shared holder commits', async () => {
    let exclusive: Promise<void> | undefined;
    let exclusiveDone = false;
    await prisma.$transaction(
      async (holder) => {
        await lock.lockShared(holder);
        exclusive = prisma.$transaction((second) => lock.lockExclusive(second), {
          timeout: WAIT_LIMIT_MS + 5_000,
        });
        void exclusive.then(() => (exclusiveDone = true));
        await untilWaiting();
        expect(exclusiveDone).toBe(false);
      },
      { timeout: WAIT_LIMIT_MS + 5_000 },
    );
    await exclusive;
    expect(exclusiveDone).toBe(true);
  });

  it('lockShared waits for an exclusive holder', async () => {
    let shared: Promise<void> | undefined;
    let sharedDone = false;
    await prisma.$transaction(
      async (holder) => {
        await lock.lockExclusive(holder);
        shared = prisma.$transaction((second) => lock.lockShared(second), {
          timeout: WAIT_LIMIT_MS + 5_000,
        });
        void shared.then(() => (sharedDone = true));
        await untilWaiting();
        expect(sharedDone).toBe(false);
      },
      { timeout: WAIT_LIMIT_MS + 5_000 },
    );
    await shared;
    expect(sharedDone).toBe(true);
  });
});
