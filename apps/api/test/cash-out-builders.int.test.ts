import { randomUUID } from 'node:crypto';

import { DailyClosingStatus, PERMISSIONS } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PermissionCatalogue } from '../src/modules/people/index.js';
import {
  buildClosedDay,
  FakeReceivableLedger,
  grantPayDataViewer,
} from './builders/cash-closing.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { createBranch, createPerson, testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-cash-outs-returns task 1.8 — the test helpers of the change: a CLOSED day row, the recording ledger and
// the "Pay data viewer" role. On a fresh copy of the migrated database.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let branchId: string;
let person: { userId: string; employeeId: string };

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url, now: new Date('2026-10-05T10:00:00+06:30') });
  // A fresh migrated database has an empty `permissions` table: sync the catalogue (as seededApp does).
  await t.app
    .get(TransactionRunner)
    .run((tx) => t.app.get(PermissionCatalogue).sync(tx, [...PERMISSIONS]));
  prisma = t.app.get(PrismaService);
  const companyId = await testCompany(prisma);
  branchId = await createBranch(prisma, companyId);
  person = await createPerson(prisma, companyId);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

describe('buildClosedDay', () => {
  it('writes a CLOSED row for the branch-day that the status CHECKs accept', async () => {
    const { id } = await buildClosedDay(prisma, branchId, '2026-10-04', person.userId);
    const row = await prisma.daily_closings.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      branch_id: branchId,
      status: DailyClosingStatus.CLOSED,
      closed_by_user_id: person.userId,
    });
    expect(row.business_date).toStrictEqual(new Date('2026-10-04T00:00:00Z'));
    expect(row.closed_at).not.toBeNull();
  });

  it('refuses a second closing row for the same branch-day', async () => {
    await buildClosedDay(prisma, branchId, '2026-10-03', person.userId);
    await expect(buildClosedDay(prisma, branchId, '2026-10-03', person.userId)).rejects.toThrow();
  });
});

describe('FakeReceivableLedger', () => {
  const issue = (cash_out_id: string) => ({
    cash_out_id,
    employee_id: randomUUID(),
    kind: 1,
    principal_amount: 30_000n,
    installment_amount: null,
    repayment_start_date: null,
    issued_at: new Date('2026-10-05T10:00:00+06:30'),
    actor_user_id: randomUUID(),
  });

  it('records each call in order and answers the receivable ids it issued', async () => {
    const ledger = new FakeReceivableLedger();
    const input = issue(randomUUID());
    const { receivable_id } = await ledger.issueForCashOut(null, input);
    await ledger.updateReasonForCashOut(
      null,
      input.cash_out_id,
      { reason: 'Rent' },
      input.actor_user_id,
    );
    await ledger.cancelForCashOut(null, input.cash_out_id, input.actor_user_id, 'Typed twice');
    expect(ledger.calls.map((call) => call.method)).toStrictEqual([
      'issueForCashOut',
      'updateReasonForCashOut',
      'cancelForCashOut',
    ]);
    expect(ledger.calls[0]).toMatchObject({ input });
    const ids = await ledger.idsForCashOuts(null, [input.cash_out_id, randomUUID()]);
    expect([...ids]).toStrictEqual([[input.cash_out_id, receivable_id]]);
  });

  it('fails the next call once with the error it is given and records nothing for it', async () => {
    const ledger = new FakeReceivableLedger();
    ledger.failNextWith(new Error('self_issue'));
    await expect(ledger.issueForCashOut(null, issue(randomUUID()))).rejects.toThrow('self_issue');
    expect(ledger.calls).toHaveLength(0);
    await ledger.issueForCashOut(null, issue(randomUUID()));
    expect(ledger.calls).toHaveLength(1);
  });
});

describe('grantPayDataViewer', () => {
  it('assigns payroll.view at company scope to the employee', async () => {
    const { assignmentId } = await grantPayDataViewer(prisma, person.employeeId);
    const row = await prisma.employee_roles.findUniqueOrThrow({
      where: { id: assignmentId },
      include: { roles: { include: { role_permissions: { include: { permissions: true } } } } },
    });
    expect(row.scope_type).toBe(1);
    expect(row.roles.role_permissions.map((link) => link.permissions.code)).toStrictEqual([
      'payroll.view',
    ]);
  });
});
