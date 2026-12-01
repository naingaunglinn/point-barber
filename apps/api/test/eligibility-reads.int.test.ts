import { eligibilityMatrixSchema, employeeEligibilitiesSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  B1,
  B3,
  EMP,
  HAIRCUT,
  HAIR_WASH,
  SHAVE,
  type EligibilityTools,
  eligibilityTools,
  mmt,
} from './helpers/eligibility.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-service-eligibility tasks 3.4 (content), 3.5 and 3.13 (content) — spec "The matrix shows a branch's
// assigned employees and sold services as of a date" and "An employee's eligibility rows are readable by
// holders and by the employee" (P2.ELG.01 / 03 · D-EMP-01 · D-EMP-05 · design D5) plus "Eligibility on a
// date is one non-archived row effective on that date". Monday 05/Oct/2026, 11:00 AM, at B3.
let s: SeededApp;
let t: EligibilityTools;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
  t = eligibilityTools(s);
});
afterAll(() => s.close());
beforeEach(async () => {
  await t.reset();
  await t.setSold(B3, HAIR_WASH, true);
});

const ids = (list: { employee_id: string }[]) => list.map((entry) => entry.employee_id);

describe('P2.ELG.01 — the matrix of a branch', () => {
  it('Scenario: B3 today — 5 employees, 3 services, 6 cells from 01/Sep/2026', async () => {
    const res = await t.matrix('E002', B3);
    expect(res.status).toBe(200);
    expect(eligibilityMatrixSchema.parse(res.body)).toBeDefined();
    expect(res.body.as_of).toBe('2026-10-05');
    // By employee code: U Kyaw Zin, Ma Hnin, Ko Aung, Ko Min, Ma Thida.
    expect(ids(res.body.employees)).toStrictEqual([
      EMP.E001,
      EMP.E002,
      EMP.E004,
      EMP.E005,
      EMP.E008,
    ]);
    expect(
      res.body.services.map((service: { service_id: string }) => service.service_id),
    ).toStrictEqual([HAIRCUT, SHAVE, HAIR_WASH]);
    expect(res.body.cells).toHaveLength(6);
    for (const cell of res.body.cells) {
      expect(cell).toMatchObject({
        branch_id: B3,
        home_allowed: false,
        effective_from: '2026-09-01',
        effective_to: null,
      });
    }
    expect(ids(res.body.cells)).toStrictEqual([
      EMP.E004,
      EMP.E004,
      EMP.E004,
      EMP.E005,
      EMP.E005,
      EMP.E005,
    ]);
  });

  it('shows names in the caller language: Myanmar by default', async () => {
    const res = await t.matrix('E002', B3);
    expect(res.body.employees[0]).toStrictEqual({
      employee_id: EMP.E001,
      display_name: 'ဦးကျော်ဇင်',
    });
    expect(res.body.services[0]).toMatchObject({ name_en: 'Haircut' });
  });

  it('Scenario: An ended assignment leaves the matrix — Ko Naing on 30/Sep and not on 01/Oct', async () => {
    const before = await t.matrix('E002', B3, '?as_of=2026-09-30');
    expect(ids(before.body.employees)).toStrictEqual([
      EMP.E001,
      EMP.E002,
      EMP.E004,
      EMP.E005,
      EMP.E008,
      EMP.E009,
    ]);
    expect(before.body.cells).toHaveLength(6);
    const after = await t.matrix('E002', B3, '?as_of=2026-10-01');
    expect(ids(after.body.employees)).toStrictEqual([
      EMP.E001,
      EMP.E002,
      EMP.E004,
      EMP.E005,
      EMP.E008,
    ]);
  });

  it('Scenario: A service switched off at the branch — 2 services, 4 cells, the rows stay', async () => {
    await t.setSold(B3, HAIR_WASH, false);
    const res = await t.matrix('E002', B3);
    expect(
      res.body.services.map((service: { service_id: string }) => service.service_id),
    ).toStrictEqual([HAIRCUT, SHAVE]);
    expect(res.body.cells).toHaveLength(4);
    expect(await t.pair(EMP.E004, HAIR_WASH)).toHaveLength(1);
  });

  it('Scenario: Filtered to one employee — Ko Min and his 3 cells', async () => {
    const res = await t.matrix('E002', B3, `?employee_id=${EMP.E005}`);
    expect(ids(res.body.employees)).toStrictEqual([EMP.E005]);
    expect(res.body.cells).toHaveLength(3);
  });

  it('is filtered to one service, and an employee not assigned on the date is simply absent', async () => {
    const one = await t.matrix('E002', B3, `?service_id=${SHAVE}`);
    expect(one.body.services).toHaveLength(1);
    expect(one.body.cells).toHaveLength(2);
    const absent = await t.matrix('E002', B3, `?employee_id=${EMP.E006}`);
    expect(absent.body).toMatchObject({ employees: [], cells: [] });
  });

  it('Scenario: No employee on the date — 31/Aug/2026, before every B3 assignment', async () => {
    const res = await t.matrix('E002', B3, '?as_of=2026-08-31');
    expect(res.body).toMatchObject({ as_of: '2026-08-31', employees: [], cells: [] });
    expect(res.body.services).toHaveLength(3);
  });

  it('lists an INVITED employee (reading 8) and ignores an archived row (spec requirement 1)', async () => {
    const res = await t.matrix('E002', B3);
    expect(ids(res.body.employees)).toContain(EMP.E008);
    const [row] = await t.pair(EMP.E004, SHAVE);
    await s.prisma.employee_service_eligibilities.update({
      where: { id: row?.id ?? '' },
      data: { archived_at: new Date() },
    });
    const after = await t.matrix('E002', B3);
    expect(after.body.cells).toHaveLength(5);
  });

  it('rejects an as_of that is no date with 400 validation', async () => {
    const res = await t.matrix('E002', B3, '?as_of=tomorrow');
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    expect(res.body.errors).toMatchObject([{ field: 'as_of', code: 'invalid_format' }]);
  });
});

describe('spec requirement 1 — eligible on a date, both ends inclusive', () => {
  it('Scenario: The fixture row from 01/Sep/2026 — eligible on 01/Sep and 05/Oct, not on 31/Aug', async () => {
    const cellsOn = async (date: string) =>
      (await t.matrix('E002', B3, `?as_of=${date}&employee_id=${EMP.E004}`)).body.cells.length;
    expect(await cellsOn('2026-09-01')).toBe(3);
    expect(await cellsOn('2026-10-05')).toBe(3);
    expect(await cellsOn('2026-08-31')).toBe(0);
    // He has no row at B1.
    expect((await t.matrix('E001', B1, `?employee_id=${EMP.E004}`)).body.cells).toStrictEqual([]);
  });

  it('Scenario: The last day of an ended row — eligible on 04/Oct, not on 05/Oct', async () => {
    const [row] = await t.pair(EMP.E005, SHAVE);
    await s.prisma.employee_service_eligibilities.update({
      where: { id: row?.id ?? '' },
      data: { effective_to: new Date('2026-10-04T00:00:00Z') },
    });
    const has = async (date: string) =>
      (await t.matrix('E002', B3, `?as_of=${date}&employee_id=${EMP.E005}&service_id=${SHAVE}`))
        .body.cells.length;
    expect(await has('2026-10-04')).toBe(1);
    expect(await has('2026-10-05')).toBe(0);
  });
});

describe('P2.ELG.03 — the rows of an employee', () => {
  it('Scenario: A barber reads his own rows — Haircut, Shave and Hair wash from 01/Sep/2026', async () => {
    const res = await t.rowsOf('E004', EMP.E004);
    expect(employeeEligibilitiesSchema.parse(res.body).items).toHaveLength(3);
    expect(res.body.items).toStrictEqual(
      [HAIRCUT, SHAVE, HAIR_WASH].map((service_id) => ({
        employee_id: EMP.E004,
        branch_id: B3,
        service_id,
        home_allowed: false,
        effective_from: '2026-09-01',
        effective_to: null,
      })),
    );
  });

  it('Scenario: History after a home change — 4 rows with include_history, 3 rows as of today', async () => {
    const set = await t.set('E002', B3, {
      effective_from: '2026-10-05',
      items: [{ employee_id: EMP.E004, service_id: HAIRCUT, eligible: true, home_allowed: true }],
    });
    expect(set.status).toBe(200);
    const history = await t.rowsOf('E002', EMP.E004, '?include_history=true');
    expect(
      history.body.items.map(
        (row: {
          service_id: string;
          home_allowed: boolean;
          effective_from: string;
          effective_to: string | null;
        }) => [row.service_id, row.home_allowed, row.effective_from, row.effective_to],
      ),
    ).toStrictEqual([
      [HAIRCUT, false, '2026-09-01', '2026-10-04'],
      [HAIRCUT, true, '2026-10-05', null],
      [SHAVE, false, '2026-09-01', null],
      [HAIR_WASH, false, '2026-09-01', null],
    ]);
    const today = await t.rowsOf('E002', EMP.E004);
    expect(today.body.items).toHaveLength(3);
    const earlier = await t.rowsOf('E002', EMP.E004, '?as_of=2026-10-01');
    expect(
      earlier.body.items.find((row: { service_id: string }) => row.service_id === HAIRCUT),
    ).toMatchObject({
      home_allowed: false,
      effective_to: '2026-10-04',
    });
  });

  it('leaves out an archived row, history included (P2-RULE-04 #5)', async () => {
    const [row] = await t.pair(EMP.E004, SHAVE);
    await s.prisma.employee_service_eligibilities.update({
      where: { id: row?.id ?? '' },
      data: { archived_at: new Date() },
    });
    const history = await t.rowsOf('E004', EMP.E004, '?include_history=true');
    expect(history.body.items).toHaveLength(2);
  });
});
