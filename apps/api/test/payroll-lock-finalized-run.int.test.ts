import { randomUUID } from 'node:crypto';

import { PayrollRunStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PayrollLock } from '../src/modules/payroll/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { createPerson, testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-attendance-clock task 3.2 — PayrollLock.finalizedRunFor (P5-RULE-10 "Read-only lookups" · design D13): the
// FINALIZED run whose period holds a date, null for a date outside it or a DRAFT run, and no lock taken. A fresh
// database, because a finalized run in the shared one would refuse every other test.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let payrollLock: PayrollLock;
let runId = '';

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url, now: new Date('2026-10-05T10:00:00+06:30') });
  prisma = t.app.get(PrismaService);
  runner = t.app.get(TransactionRunner);
  payrollLock = t.app.get(PayrollLock);
  const companyId = await testCompany(prisma);
  const admin = await createPerson(prisma, companyId);
  runId = randomUUID();
  await prisma.payroll_runs.create({
    data: {
      id: runId,
      company_id: companyId,
      period_start: new Date('2026-09-01T00:00:00Z'),
      period_end: new Date('2026-09-30T00:00:00Z'),
      status: PayrollRunStatus.DRAFT,
      created_by_user_id: admin.userId,
    },
  });
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

const lookup = (date: string) =>
  runner.run(async (tx) => ({
    run: await payrollLock.finalizedRunFor(tx, date),
    locks: await tx.$queryRaw<{ mode: string }[]>`
      SELECT mode FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()`,
  }));

describe('add-attendance-clock · payroll · PayrollLock.finalizedRunFor', () => {
  it('a DRAFT run covers nothing', async () => {
    expect((await lookup('2026-09-30')).run).toBeNull();
  });

  it('30/Sep/2026 inside the FINALIZED September run → the run, its period and status 3; 01/Oct → null', async () => {
    const at = new Date('2026-10-01T09:00:00+06:30');
    const admin = await prisma.users.findFirstOrThrow({ select: { id: true } });
    await prisma.payroll_runs.update({
      where: { id: runId },
      data: {
        status: PayrollRunStatus.FINALIZED,
        calculated_at: at,
        calculated_by_user_id: admin.id,
        rules_snapshot: {},
        finalized_at: at,
        finalized_by_user_id: admin.id,
      },
    });
    expect((await lookup('2026-09-30')).run).toStrictEqual({
      run_id: runId,
      period: { start: '2026-09-01', end: '2026-09-30' },
      status: PayrollRunStatus.FINALIZED,
    });
    expect((await lookup('2026-10-01')).run).toBeNull();
  });

  it('takes no advisory lock — a read-only lookup', async () => {
    expect((await lookup('2026-09-30')).locks).toStrictEqual([]);
  });
});
