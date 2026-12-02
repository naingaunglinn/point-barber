import { randomUUID } from 'node:crypto';

import { PayrollRunStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PayrollLock } from '../src/modules/payroll/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { createPerson, testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-attendance-records task 1.6 — PayrollLock.lastFinalizedEnd (design D1 · P5-RULE-10 read-only lookups ·
// P2.LV.03 look-back): the end of the last FINALIZED / PUBLISHED / PAID period, null without one; a DRAFT and
// a CANCELLED run are ignored; it takes no lock. A fresh database, because a finalized run in the shared one
// would refuse every other test.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let payrollLock: PayrollLock;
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
const none = {
  calculated_at: null,
  finalized_at: null,
  published_at: null,
  paid_at: null,
  cancelled_at: null,
};

/** A run of the period with the fields `payroll_runs_status_fields_chk` asks for its status. */
async function run(start: string, end: string, status: number): Promise<void> {
  const by = admin.userId;
  const calculated = { calculated_at: at, calculated_by_user_id: by, rules_snapshot: {} };
  const finalized = { finalized_at: at, finalized_by_user_id: by };
  const fields: Record<number, object> = {
    [PayrollRunStatus.CANCELLED]: { ...none, cancelled_at: at },
    [PayrollRunStatus.DRAFT]: none,
    [PayrollRunStatus.FINALIZED]: { ...none, ...calculated, ...finalized },
  };
  await prisma.payroll_runs.create({
    data: {
      id: randomUUID(),
      company_id: companyId,
      period_start: new Date(`${start}T00:00:00Z`),
      period_end: new Date(`${end}T00:00:00Z`),
      status,
      created_by_user_id: by,
      ...fields[status],
    },
  });
}

const lastEnd = () => runner.run((tx) => payrollLock.lastFinalizedEnd(tx));

describe('add-attendance-records · attendance · PayrollLock.lastFinalizedEnd (task 1.6)', () => {
  it('no run was ever finalized → null', async () => {
    expect(await lastEnd()).toBeNull();
  });

  it('a DRAFT and a CANCELLED run are ignored → still null', async () => {
    await run('2026-09-01', '2026-09-30', PayrollRunStatus.DRAFT);
    await run('2026-08-01', '2026-08-31', PayrollRunStatus.CANCELLED);
    expect(await lastEnd()).toBeNull();
  });

  it('Scenario: the FINALIZED September run → 30/Sep/2026', async () => {
    await run('2026-09-01', '2026-09-30', PayrollRunStatus.FINALIZED);
    expect(await lastEnd()).toBe('2026-09-30');
  });

  it('the latest period end wins over an earlier finalized run, and a later DRAFT is ignored', async () => {
    await run('2026-08-01', '2026-08-31', PayrollRunStatus.FINALIZED);
    await run('2026-10-01', '2026-10-31', PayrollRunStatus.DRAFT);
    expect(await lastEnd()).toBe('2026-09-30');
  });

  it('a PAID run counts', async () => {
    const by = admin.userId;
    await prisma.payroll_runs.create({
      data: {
        id: randomUUID(),
        company_id: companyId,
        period_start: new Date('2026-10-01T00:00:00Z'),
        period_end: new Date('2026-10-15T00:00:00Z'),
        status: PayrollRunStatus.PAID,
        created_by_user_id: by,
        ...none,
        calculated_at: at,
        calculated_by_user_id: by,
        rules_snapshot: {},
        finalized_at: at,
        finalized_by_user_id: by,
        published_at: at,
        published_by_user_id: by,
        paid_at: at,
        paid_by_user_id: by,
      },
    });
    expect(await lastEnd()).toBe('2026-10-15');
  });

  it('takes no advisory lock (a read-only lookup)', async () => {
    const locks = await runner.run(async (tx) => {
      await payrollLock.lastFinalizedEnd(tx);
      return tx.$queryRaw<
        { mode: string }[]
      >`SELECT mode FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()`;
    });
    expect(locks).toStrictEqual([]);
  });
});
