import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { UNKNOWN_ID, addCodeToRole } from './helpers/branches.js';
import {
  B1,
  B3,
  EMP,
  HAIRCUT,
  HAIR_WASH,
  SHAVE,
  type EligibilityTools,
  eligibilityTools,
  item,
  mmt,
} from './helpers/eligibility.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-service-eligibility tasks 3.4, 3.6 and 3.13 (access) — spec "The matrix shows …", "Writing
// eligibility needs the update code for the branch of the request", "The effective date is today or
// later in Myanmar time" and "An employee's eligibility rows are readable by holders and by the
// employee" (P2.ELG.01 – 03 · API-PERM-02 / 03 / 04 / 07 · owner EL2 · D-PLT-15). The scope rules are
// tested first: who may read and who may write which branch, and that a refusal writes nothing.
// Monday 05/Oct/2026, 11:00 AM; U Kyaw Zin E001 (admin, B1 and B3), Ma Hnin E002 (Manager · B3), Ko Zaw
// E003 (Manager · B1), Ko Aung E004 and Ko Min E005 (Barbers · B3).
let s: SeededApp;
let t: EligibilityTools;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
  t = eligibilityTools(s);
});
afterAll(() => s.close());
beforeEach(async () => {
  s.clock?.set(mmt('2026-10-05T11:00:00'));
  await t.reset();
});

/** What a refusal changes: the rows and the audit rows of the set. */
const written = async () => ({ rows: await t.rowCount(), audits: await t.auditCount() });

describe('who may read the matrix (P2.ELG.01 · API-PERM-03)', () => {
  it('Scenario: Who may read the matrix — U Kyaw Zin 200, Ko Zaw 404, Ko Aung 403', async () => {
    expect((await t.matrix('E001', B1)).status).toBe(200);
    const outside = await t.matrix('E003', B3);
    const unknown = await t.matrix('E003', UNKNOWN_ID);
    expect([outside.status, outside.body.code]).toStrictEqual([404, 'not_found']);
    // The same members as for an id that does not exist: a branch outside the scope is not revealed.
    const shape = (body: Record<string, unknown>) => ({ ...body, request_id: undefined });
    expect(shape(outside.body)).toStrictEqual(shape(unknown.body));
    const none = await t.matrix('E004', B3);
    expect([none.status, none.body.code, none.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'eligibility.view' },
    ]);
  });

  it('an unknown branch id is 404 for the company admin too, and so is an id that is no UUID', async () => {
    for (const id of [UNKNOWN_ID, 'not-an-id']) {
      const res = await t.matrix('E001', id);
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    }
  });

  it('Scenario: The update code alone opens the matrix', async () => {
    const link = await s.prisma.role_permissions.findFirstOrThrow({
      where: {
        roles: { name_en: 'Manager' },
        permissions: { code: 'eligibility.view' },
      },
    });
    // hard-delete: CG-TEST-09 — test set-up: a Manager role without one eligibility code, put back in the finally block; a role-permission link is a join row
    await s.prisma.role_permissions.delete({ where: { id: link.id } });
    try {
      expect((await t.matrix('E002', B3)).status).toBe(200);
    } finally {
      await addCodeToRole(s.prisma, 'Manager', 'eligibility.view');
    }
  });
});

describe('who may write a branch (P2.ELG.02 · owner EL2 · API-PERM-07)', () => {
  const tick = (...items: object[]) => ({ effective_from: '2026-10-05', items });

  it('Scenario: Admin at another branch — U Kyaw Zin un-ticks Ko Htet × Hair wash at B1', async () => {
    const res = await t.set('E001', B1, tick(item(EMP.E006, HAIR_WASH, false)));
    expect(res.status).toBe(200);
    expect((await t.pair(EMP.E006, HAIR_WASH, B1))[0]?.effective_to).toBe('2026-10-04');
  });

  it('Scenario: A manager of B1 at B3 — 403, also for an employee who works at B1 too', async () => {
    const before = await written();
    const res = await t.set('E003', B3, tick(item(EMP.E001, SHAVE)));
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await t.pair(EMP.E001, SHAVE)).toStrictEqual([]);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: A manager of B3 at B1 — 403', async () => {
    const before = await written();
    const res = await t.set('E002', B1, tick(item(EMP.E001, SHAVE, true)));
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: A barber without the code — 403 with context.required, his row unchanged', async () => {
    const before = await t.pair(EMP.E004, HAIRCUT);
    const res = await t.set('E004', B3, tick(item(EMP.E004, HAIRCUT, true, true)));
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'eligibility.update' },
    ]);
    expect(await t.pair(EMP.E004, HAIRCUT)).toStrictEqual(before);
  });

  it('the view code alone does not write (Ma Hnin without eligibility.update)', async () => {
    const link = await s.prisma.role_permissions.findFirstOrThrow({
      where: { roles: { name_en: 'Manager' }, permissions: { code: 'eligibility.update' } },
    });
    // hard-delete: CG-TEST-09 — test set-up: a Manager role without one eligibility code, put back in the finally block; a role-permission link is a join row
    await s.prisma.role_permissions.delete({ where: { id: link.id } });
    try {
      const res = await t.set('E002', B3, tick(item(EMP.E008, HAIRCUT)));
      expect([res.status, res.body.context]).toStrictEqual([
        403,
        { required: 'eligibility.update' },
      ]);
      expect((await t.matrix('E002', B3)).status).toBe(200);
    } finally {
      await addCodeToRole(s.prisma, 'Manager', 'eligibility.update');
    }
  });

  it('an unknown branch is 404 for the company admin, writing nothing', async () => {
    const before = await written();
    const res = await t.set('E001', UNKNOWN_ID, tick(item(EMP.E008, HAIRCUT)));
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    expect(await written()).toStrictEqual(before);
  });
});

describe('the effective date is today or later in Myanmar time (P2-RULE-04 · D-PLT-15)', () => {
  const body = (effective_from: string) => ({
    effective_from,
    items: [item(EMP.E008, HAIRCUT)],
  });

  it('Scenario: Yesterday — 422 effective_date_past, nothing written', async () => {
    const before = await written();
    const res = await t.set('E002', B3, body('2026-10-04'));
    expect([res.status, res.body.code]).toStrictEqual([422, 'effective_date_past']);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: The last minute of the day, then just after midnight', async () => {
    s.clock?.set(mmt('2026-10-05T23:59:00'));
    expect((await t.set('E002', B3, body('2026-10-05'))).status).toBe(200);
    const rows = await t.rowCount();
    s.clock?.set(mmt('2026-10-06T00:00:00'));
    const late = await t.set('E002', B3, body('2026-10-05'));
    expect([late.status, late.body.code]).toStrictEqual([422, 'effective_date_past']);
    expect(await t.rowCount()).toBe(rows);
  });

  it('Scenario: A scheduled change — Ma Thida × Hair wash from 12/Oct, no upper limit', async () => {
    const res = await t.set('E002', B3, body('2026-10-12'));
    expect(res.status).toBe(200);
    expect(res.body.as_of).toBe('2026-10-12');
    expect((await t.pair(EMP.E008, HAIRCUT))[0]?.effective_from).toBe('2026-10-12');
    const far = await t.set('E002', B3, {
      effective_from: '2031-01-01',
      items: [item(EMP.E008, SHAVE)],
    });
    expect(far.status).toBe(200);
  });

  it('a refusal for the date comes after the access check, not before', async () => {
    const res = await t.set('E004', B3, body('2026-10-04'));
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
  });
});

describe("who may read an employee's rows (P2.ELG.03 · API-PERM-04 · P1-RULE-11)", () => {
  it('Scenario: A barber reads his own rows — 3 rows at B3', async () => {
    const res = await t.rowsOf('E004', EMP.E004);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(3);
  });

  it('Scenario: Outside the scope and without the code — Ko Zaw 404, Ko Min 403', async () => {
    const outside = await t.rowsOf('E003', EMP.E004);
    expect([outside.status, outside.body.code]).toStrictEqual([404, 'not_found']);
    const peer = await t.rowsOf('E005', EMP.E004);
    expect([peer.status, peer.body.code, peer.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'eligibility.view' },
    ]);
  });

  it('Scenario: A holder sees only the branches she covers — U Kyaw Zin at B1 and B3', async () => {
    await t.seedRow({ employee: EMP.E001, service: HAIRCUT, branch: B1, from: '2026-09-01' });
    await t.seedRow({ employee: EMP.E001, service: HAIRCUT, from: '2026-09-01' });
    const ma = await t.rowsOf('E002', EMP.E001);
    expect(ma.status).toBe(200);
    expect(ma.body.items.map((row: { branch_id: string }) => row.branch_id)).toStrictEqual([B3]);
    const admin = await t.rowsOf('E001', EMP.E001);
    expect(
      admin.body.items.map((row: { branch_id: string }) => row.branch_id).sort(),
    ).toStrictEqual([B1, B3].sort());
  });

  it('the employee themself gets every branch even without a code; an unknown employee is 404', async () => {
    await t.seedRow({ employee: EMP.E004, service: HAIRCUT, branch: B1, from: '2026-09-01' });
    const own = await t.rowsOf('E004', EMP.E004);
    expect(own.body.items).toHaveLength(4);
    const unknown = await t.rowsOf('E001', UNKNOWN_ID);
    expect([unknown.status, unknown.body.code]).toStrictEqual([404, 'not_found']);
  });
});
