import { randomUUID } from 'node:crypto';

import { ErrorCode, PayrollRunStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type Tx, TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import { CommissionRegistry } from '../src/modules/commission/index.js';
import { PayrollLock } from '../src/modules/payroll/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { createPerson, testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-commission-plans task 3.1 — PayrollLock.assertOpenFrom (design D1 · P5-RULE-03 · P5-RULE-10): a date
// on or before the end of the last frozen period → 423 payroll_finalized with that run; the shared advisory
// lock `payroll:<company>` is taken; no run, a CANCELLED and a DRAFT run pass. A fresh database, because a
// finalized run in the shared one would refuse every other test.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let payrollLock: PayrollLock;
let runId: string;
let companyId: string;
let admin: { userId: string; employeeId: string };

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url, now: new Date('2026-10-05T10:00:00+06:30') });
  prisma = t.app.get(PrismaService);
  runner = t.app.get(TransactionRunner);
  payrollLock = t.app.get(PayrollLock);
  companyId = await testCompany(prisma);
  admin = await createPerson(prisma, companyId);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

const at = new Date('2026-10-01T09:00:00+06:30');

/** The fields payroll_runs_status_fields_chk asks for each status. */
async function setStatus(status: number): Promise<void> {
  const by = admin.userId;
  const calculated = { calculated_at: at, calculated_by_user_id: by, rules_snapshot: {} };
  const finalized = { finalized_at: at, finalized_by_user_id: by };
  const published = { published_at: at, published_by_user_id: by };
  const paid = { paid_at: at, paid_by_user_id: by };
  const none = {
    calculated_at: null,
    finalized_at: null,
    published_at: null,
    paid_at: null,
    cancelled_at: null,
  };
  const fields: Record<number, object> = {
    [PayrollRunStatus.CANCELLED]: { ...none, cancelled_at: at },
    [PayrollRunStatus.DRAFT]: none,
    [PayrollRunStatus.FINALIZED]: { ...none, ...calculated, ...finalized },
    [PayrollRunStatus.PAID]: { ...none, ...calculated, ...finalized, ...published, ...paid },
  };
  await prisma.payroll_runs.update({ where: { id: runId }, data: { status, ...fields[status] } });
}

async function check(date: string): Promise<{ error?: ProblemException; locks: string[] }> {
  return runner.run(async (tx: Tx) => {
    const locks = async (): Promise<string[]> =>
      (
        await tx.$queryRaw<{ mode: string }[]>`
          SELECT mode FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()`
      ).map((row) => row.mode);
    try {
      await payrollLock.assertOpenFrom(tx, date);
      return { locks: await locks() };
    } catch (error) {
      if (!(error instanceof ProblemException)) throw error;
      return { error, locks: await locks() };
    }
  });
}

describe('PayrollLock.assertOpenFrom (P5-RULE-10)', () => {
  it('no run at all → passes, holding the shared payroll lock', async () => {
    const result = await check('2026-08-15');
    expect(result.error).toBeUndefined();
    expect(result.locks).toStrictEqual(['ShareLock']);
  });

  it('September FINALIZED: 15/Aug and 30/Sep → 423 with the run, 01/Oct passes', async () => {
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
    await setStatus(PayrollRunStatus.FINALIZED);
    for (const date of ['2026-08-15', '2026-09-30']) {
      const { error } = await check(date);
      expect(error?.code, date).toBe(ErrorCode.PAYROLL_FINALIZED);
      expect(error?.status).toBe(423);
      expect(error?.options.context).toStrictEqual({
        employee_id: null,
        run_id: runId,
        period: { start: '2026-09-01', end: '2026-09-30' },
        status: PayrollRunStatus.FINALIZED,
      });
    }
    const october = await check('2026-10-01');
    expect(october.error).toBeUndefined();
    expect(october.locks).toStrictEqual(['ShareLock']);
  });

  it('a PAID run counts', async () => {
    await setStatus(PayrollRunStatus.PAID);
    expect((await check('2026-09-30')).error?.status).toBe(423);
  });

  it.each([
    ['CANCELLED', PayrollRunStatus.CANCELLED],
    ['DRAFT', PayrollRunStatus.DRAFT],
  ])('a %s run does not freeze', async (_, status) => {
    await setStatus(status);
    expect((await check('2026-09-30')).error).toBeUndefined();
  });

  it('payroll registers the class as the port of commission, so an assignment write reaches it', () => {
    expect(t.app.get(CommissionRegistry).payrollLock).toBe(payrollLock);
  });
});
