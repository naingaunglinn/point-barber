import { UiLanguage } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  AUDIT_IDS,
  type AuditRowName,
  type AuditTestUsers,
  createAuditUsers,
  insertPrivateRows,
  insertSpecRows,
} from './builders/audit.js';
import { cookieOf } from './helpers/people.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-audit-log-screen task 2.2 (private rows) and 2.3 — spec "Private rows need their own code at company scope" and
// "Hidden rows leak nothing" (P8-RULE-06 · API-PERM-07 · owner F10 / C1 / F11 / OC3 · AL-A = A). One table: every row
// of spec-fixtures §10.9 against every user. Monday 05/Oct/2026 10:00 AM MMT. The Admin holds `payroll.view` and
// `receivable.issue` and, since add-employee-documents (#370), `employee.documents` through the catalogue sync; the builders
// give the Docs auditor the same key at company scope.
const NOW = new Date('2026-10-05T10:00:00+06:30');
const DAY = 'from=2026-10-05&to=2026-10-05';
let t: SeededApp;
let users: AuditTestUsers;
const A = AUDIT_IDS;

beforeAll(async () => {
  // The seed writes its own audit rows at the clock's instant: seed on an earlier day, then move to the scenario's.
  const clock = new FixedClock(new Date('2026-09-20T10:00:00+06:30'));
  t = await seededApp(clock);
  clock.set(NOW);
  await t.prisma.users.updateMany({ data: { ui_language: UiLanguage.EN } });
  await insertSpecRows(t.prisma);
  await insertPrivateRows(t.prisma);
  users = await createAuditUsers(t.prisma);
}, 90_000);
afterAll(() => t.close());

type Who = 'ZIN' | 'HNIN' | 'ZAW' | keyof AuditTestUsers;
const cookieFor = async (who: Who): Promise<string> => {
  if (who === 'ZIN') return (await t.signIn('E001')).cookie;
  if (who === 'HNIN') return (await t.signIn('E002')).cookie;
  if (who === 'ZAW') return (await t.signIn('E003')).cookie;
  return cookieOf(users[who].token);
};
const get = async (who: Who, path: string) =>
  t.http.get(`/api/v1/audit-events${path}`).set('Cookie', await cookieFor(who));
const idsOf = (res: { body: { items: { id: string }[] } }): string[] =>
  res.body.items.map((item) => item.id);
const named = (names: readonly AuditRowName[]): string[] => names.map((name) => A[name]).sort();

const PUBLIC_ROWS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R6t'] as const;

// Who sees what, by the reach of the user and the keys of each private class.
const VISIBLE: Record<Who, readonly AuditRowName[]> = {
  // Admin: company scope, payroll.view, receivable.issue and employee.documents by the sync.
  ZIN: [...PUBLIC_ROWS, 'R7', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'],
  // Manager at B3: her branch and her own rows; never a private row — P8 is her own and stays hidden.
  HNIN: ['R1', 'R3', 'R5', 'R6', 'R6t', 'P6'],
  // Manager at B1.
  ZAW: ['R2', 'R5'],
  auditor: [...PUBLIC_ROWS, 'P6'],
  payAuditor: [...PUBLIC_ROWS, 'R7', 'P1', 'P2', 'P5', 'P6', 'P7', 'P8'],
  advanceAuditor: [...PUBLIC_ROWS, 'P2', 'P6', 'P7', 'P8'],
  docsAuditor: [...PUBLIC_ROWS, 'P3', 'P4', 'P6'],
  // audit.view at B1 and payroll.view for the company (owner AL-A = A): P7 (B1) and not P2 (B3).
  b1PayAuditor: ['R2', 'R5', 'P7'],
};

describe('audit · Private rows need their own code at company scope — one row per class and user', () => {
  for (const [who, rows] of Object.entries(VISIBLE) as [Who, readonly AuditRowName[]][]) {
    it(`${who}: the list holds exactly its rows, and each other row is 404 by id`, async () => {
      const list = await get(who, `?${DAY}&limit=100`);
      expect(list.status).toBe(200);
      expect(idsOf(list).sort()).toStrictEqual(named(rows));
      const hidden = (Object.keys(A) as AuditRowName[]).filter((name) => !rows.includes(name));
      for (const name of hidden) {
        const res = await get(who, `/${A[name]}`);
        expect(res.status, `${who} opens ${name}`).toBe(404);
        expect(res.body).toMatchObject({ code: 'not_found' });
      }
      for (const name of rows) {
        expect((await get(who, `/${A[name]}`)).status, `${who} opens ${name}`).toBe(200);
      }
    });
  }
});

describe('audit · Private rows — the scenarios of the spec', () => {
  it('Scenario: The Auditor sees no pay row', async () => {
    const res = await get('auditor', `?${DAY}`);
    const ids = idsOf(res);
    for (const name of ['P1', 'P2', 'P3'] as const) expect(ids).not.toContain(A[name]);
    expect(await get('auditor', `/${A.P1}`)).toMatchObject({ status: 404 });
  });

  it('Scenario: Payroll access opens pay rows and advances, not documents', async () => {
    const ids = idsOf(await get('payAuditor', `?${DAY}`));
    expect(ids).toEqual(expect.arrayContaining([A.P1, A.P2]));
    expect(ids).not.toContain(A.P3);
  });

  it('Scenario: The receivable key opens only the advance', async () => {
    const ids = idsOf(await get('advanceAuditor', `?${DAY}`));
    expect(ids).toContain(A.P2);
    expect(ids).not.toContain(A.P1);
    expect(ids).not.toContain(A.P3);
  });

  it('Scenario: Staff documents need their own key', async () => {
    const ids = idsOf(await get('docsAuditor', `?${DAY}`));
    expect(ids).toEqual(expect.arrayContaining([A.P3, A.P4]));
    expect(ids).not.toContain(A.P1);
    expect(ids).not.toContain(A.P2);
  });

  it('Scenario: A SALARY expense row', async () => {
    const ids = idsOf(await get('auditor', `?${DAY}`));
    expect(ids).toContain(A.P6);
    expect(ids).not.toContain(A.P5);
  });

  it('Scenario: Writing a private row does not open it', async () => {
    // P8 is Ma Hnin’s own `cash_out.create` of a staff advance.
    expect(idsOf(await get('HNIN', `?${DAY}`))).not.toContain(A.P8);
    expect(await get('HNIN', `/${A.P8}`)).toMatchObject({ status: 404 });
  });

  it('Scenario: A branch-scope holder with company-scope pay access (owner AL-A = A)', async () => {
    const ids = idsOf(await get('b1PayAuditor', `?${DAY}`));
    expect(ids).toContain(A.P7);
    expect(ids).not.toContain(A.P2);
    expect(ids).not.toContain(A.P1);
  });

  it('a filter never widens the set: asking for the pay entity type finds nothing for the Auditor', async () => {
    const res = await get('auditor', `?${DAY}&entity_type=payroll_runs`);
    expect(res.body.items).toStrictEqual([]);
    expect(res.body.next_cursor).toBeNull();
    const byRequest = await get('auditor', `?request_id=0197f4a0-0000-7000-9000-000000000006`);
    expect(idsOf(byRequest)).toStrictEqual([A.R6t, A.R6]);
  });
});

describe('audit · Hidden rows leak nothing — related rows', () => {
  it('Scenario: Related rows are filtered (a holder without payroll.view)', async () => {
    const res = await get('auditor', `/${A.R6}`);
    expect(res.body.related.map((row: { id: string }) => row.id)).toStrictEqual([A.R6t]);
  });

  it('the Pay auditor sees R7 in the related rows, newest first', async () => {
    const res = await get('payAuditor', `/${A.R6}`);
    expect(res.body.related.map((row: { id: string }) => row.id)).toStrictEqual([A.R7, A.R6t]);
  });
});

describe('audit · Fail closed until the key exists', () => {
  it('Scenario: Before the key exists — payroll.view out of the catalogue hides P1 from the Admin', async () => {
    // A permission archived by a later deploy contributes nothing to the grant set; restore it afterwards.
    await t.prisma.permissions.update({
      where: { code: 'payroll.view' },
      data: { archived_at: new Date() },
    });
    try {
      const ids = idsOf(await get('ZIN', `?${DAY}`));
      expect(ids).not.toContain(A.P1);
      expect(ids).not.toContain(A.P5);
      expect(ids).toContain(A.P2); // the Admin still holds receivable.issue
    } finally {
      await t.prisma.permissions.update({
        where: { code: 'payroll.view' },
        data: { archived_at: null },
      });
    }
  });

  it('Scenario: Before the key exists — employee.documents out of the catalogue hides P3 and P4 from the Admin', async () => {
    const row = await t.prisma.permissions.findUnique({ where: { code: 'employee.documents' } });
    expect(row).not.toBeNull();
    await t.prisma.permissions.update({
      where: { code: 'employee.documents' },
      data: { archived_at: new Date() },
    });
    try {
      const ids = idsOf(await get('ZIN', `?${DAY}`));
      expect(ids).not.toContain(A.P3);
      expect(ids).not.toContain(A.P4);
    } finally {
      await t.prisma.permissions.update({
        where: { code: 'employee.documents' },
        data: { archived_at: null },
      });
    }
  });
});
