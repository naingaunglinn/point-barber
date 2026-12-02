import { UiLanguage } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-service-prices tasks 6.1 / 6.2 — the organization spec "The employee picker lists the employees assigned
// to a branch on a date" (P1.EMP.09 · P2-RULE-06 · P2-RULE-11 · D-EMP-05 · API-PERM-03 · AD-L10N-03).
// Monday 05/Oct/2026; spec-fixtures §2: U Kyaw Zin (E001, all branches), Ma Hnin (E002) and Ko Zaw (E003),
// Ko Aung (E004) and Ko Min (E005) at B3, Ko Htet (E006) at B1, Ko Thura (E007) at B2, Ma Thida (E008) at B3
// and Ko Naing (E009), whose B3 assignment ended on 30/Sep/2026.
const { branches, services, employees, users } = FIXTURE_IDS;
const TODAY = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;

beforeAll(async () => {
  s = await seededApp(TODAY);
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
});
afterAll(() => s.close());
afterEach(async () => {
  await prisma.users.updateMany({ data: { ui_language: null } });
});

interface Pick {
  id: string;
  employee_code: string;
  name_mm: string;
  name_en: string | null;
  photo_url: string | null;
  display_name: string;
  branch_ids: string[];
}
const pick = async (who: 'E001' | 'E002' | 'E003' | 'E004' | 'E006', query: string) => {
  const res = await api.get(who, `/employees/pickable?${query}`);
  const items: Pick[] = res.status === 200 ? res.body.items : [];
  return { status: res.status, items, codes: items.map((item) => item.employee_code).sort() };
};
const code = (...people: string[]) => people.sort();

describe('P1.EMP.09 — the assignment on a date (task 6.1)', () => {
  it('Scenario: Everyone assigned to B3 today — neither Ko Htet (B1) nor Ko Naing (ended 30/Sep) is listed', async () => {
    const res = await pick('E001', `branch_id=${branches.B3}&date=2026-10-05`);
    expect([res.status, res.codes]).toStrictEqual([
      200,
      code('E001', 'E002', 'E004', 'E005', 'E008'),
    ]);
  });

  it('defaults to today (MMT) when no date is given', async () => {
    expect((await pick('E001', `branch_id=${branches.B3}`)).codes).toStrictEqual(
      code('E001', 'E002', 'E004', 'E005', 'E008'),
    );
  });

  it('Scenario: The last day of an assignment — Ko Naing is listed on 2026-09-30 and not on 2026-10-01', async () => {
    expect((await pick('E001', `branch_id=${branches.B3}&date=2026-09-30`)).codes).toContain(
      'E009',
    );
    expect((await pick('E001', `branch_id=${branches.B3}&date=2026-10-01`)).codes).not.toContain(
      'E009',
    );
  });

  it('an item carries the EmployeeRef members, display_name and the branches of the date', async () => {
    const { items } = await pick('E001', `branch_id=${branches.B3}`);
    const admin = items.find((item) => item.employee_code === 'E001');
    expect(admin).toStrictEqual({
      id: employees.E001,
      employee_code: 'E001',
      name_mm: expect.any(String) as string,
      name_en: 'U Kyaw Zin',
      photo_url: null,
      display_name: expect.any(String) as string,
      branch_ids: [branches.B1, branches.B2, branches.B3].sort(),
    });
  });
});

describe('P1.EMP.09 — eligibility (task 6.1 · P2-RULE-06)', () => {
  it('Scenario: Eligible for a service — Haircut at B3 lists Ko Aung and Ko Min', async () => {
    const res = await pick(
      'E001',
      `branch_id=${branches.B3}&date=2026-10-05&service_id=${services.HAIRCUT}`,
    );
    expect(res.codes).toStrictEqual(code('E004', 'E005'));
  });

  it('every listed service must hold: Ko Min loses Haircut + Shave when his Shave row is archived', async () => {
    const both = `branch_id=${branches.B3}&service_id=${services.HAIRCUT}&service_id=${services.SHAVE}`;
    expect((await pick('E001', both)).codes).toStrictEqual(code('E004', 'E005'));
    const row = await prisma.employee_service_eligibilities.findFirstOrThrow({
      where: { employee_id: employees.E005, service_id: services.SHAVE, branch_id: branches.B3 },
    });
    await prisma.employee_service_eligibilities.update({
      where: { id: row.id },
      data: { archived_at: new Date() },
    });
    try {
      expect((await pick('E001', both)).codes).toStrictEqual(code('E004'));
      expect(
        (await pick('E001', `branch_id=${branches.B3}&service_id=${services.HAIRCUT}`)).codes,
      ).toStrictEqual(code('E004', 'E005'));
    } finally {
      await prisma.employee_service_eligibilities.update({
        where: { id: row.id },
        data: { archived_at: null },
      });
    }
  });

  it('a row that has not started or has ended on the date does not count', async () => {
    const query = `branch_id=${branches.B3}&service_id=${services.HAIRCUT}`;
    expect((await pick('E001', `${query}&date=2026-08-31`)).codes).toStrictEqual([]);
    expect((await pick('E001', `${query}&date=2026-09-01`)).codes).toStrictEqual(
      code('E004', 'E005'),
    );
  });

  it('Scenario: Allowed at home — home=true lists no one while no fixture row allows home work', async () => {
    const res = await pick(
      'E001',
      `branch_id=${branches.B3}&date=2026-10-05&service_id=${services.HAIRCUT}&home=true`,
    );
    expect([res.status, res.items]).toStrictEqual([200, []]);
  });

  it('home=true keeps the employee whose row allows home work for every listed service', async () => {
    const row = await prisma.employee_service_eligibilities.findFirstOrThrow({
      where: { employee_id: employees.E005, service_id: services.HAIRCUT, branch_id: branches.B3 },
    });
    await prisma.employee_service_eligibilities.update({
      where: { id: row.id },
      data: { home_allowed: true },
    });
    try {
      const query = `branch_id=${branches.B3}&service_id=${services.HAIRCUT}&home=true`;
      expect((await pick('E001', query)).codes).toStrictEqual(code('E005'));
      expect((await pick('E001', `${query}&service_id=${services.SHAVE}`)).codes).toStrictEqual([]);
    } finally {
      await prisma.employee_service_eligibilities.update({
        where: { id: row.id },
        data: { home_allowed: false },
      });
    }
  });

  it('Ko Htet (B1) is not eligible at B3: service_id Haircut at B3 never lists him', async () => {
    const res = await pick('E001', `branch_id=${branches.B3}&service_id=${services.HAIRCUT}`);
    expect(res.codes).not.toContain('E006');
  });
});

describe('P1.EMP.09 — the read scope (task 6.1 · API-PERM-03)', () => {
  it('Scenario: A branch outside the read scope — Ko Htet asks for B3 and gets 200 with no items', async () => {
    const res = await pick('E006', `branch_id=${branches.B3}`);
    expect([res.status, res.items]).toStrictEqual([200, []]);
  });

  it('a barber reads his own branch without any permission code', async () => {
    const res = await pick('E006', `branch_id=${branches.B1}`);
    expect([res.status, res.codes]).toStrictEqual([200, code('E001', 'E003', 'E006')]);
  });

  it('without branch_id the branches of the read scope are used; branch_ids still lists every branch', async () => {
    const res = await pick('E006', '');
    expect(res.codes).toStrictEqual(code('E001', 'E003', 'E006'));
    expect(res.items.find((item) => item.employee_code === 'E001')?.branch_ids).toHaveLength(3);
  });

  it('a company-scope caller without branch_id sees every branch, each employee once', async () => {
    const res = await pick('E001', '');
    expect(res.codes).toStrictEqual(
      code('E001', 'E002', 'E003', 'E004', 'E005', 'E006', 'E007', 'E008'),
    );
  });

  it('without branch_id the eligibility is asked at the branch of each assignment', async () => {
    const res = await pick('E001', `service_id=${services.HAIRCUT}`);
    expect(res.codes).toStrictEqual(code('E004', 'E005', 'E006', 'E007'));
  });

  it('an unauthenticated request is 401', async () => {
    expect((await s.http.get('/api/v1/employees/pickable')).status).toBe(401);
  });

  it('a malformed query is 400', async () => {
    expect((await api.get('E001', '/employees/pickable?branch_id=nope')).status).toBe(400);
    expect((await api.get('E001', '/employees/pickable?service_id=nope')).status).toBe(400);
    expect((await api.get('E001', '/employees/pickable?home=maybe')).status).toBe(400);
  });
});

describe('P1.EMP.09 — the caller’s language (task 6.1 · AD-L10N-03)', () => {
  it('Scenario: The caller’s language — Ma Hnin (en) sees Ko Aung as "Ko Aung", name_mm unchanged', async () => {
    await prisma.users.update({ where: { id: users.E002 }, data: { ui_language: UiLanguage.EN } });
    const { items } = await pick('E002', `branch_id=${branches.B3}`);
    const aung = items.find((item) => item.employee_code === 'E004');
    expect([aung?.display_name, aung?.name_mm]).toStrictEqual(['Ko Aung', 'ကိုအောင်']);
  });

  it('a Myanmar caller sees name_mm', async () => {
    await prisma.users.update({ where: { id: users.E002 }, data: { ui_language: UiLanguage.MY } });
    const { items } = await pick('E002', `branch_id=${branches.B3}`);
    const aung = items.find((item) => item.employee_code === 'E004');
    expect(aung?.display_name).toBe('ကိုအောင်');
  });

  it('an English caller sees name_mm for an employee with no English name', async () => {
    await prisma.users.update({ where: { id: users.E002 }, data: { ui_language: UiLanguage.EN } });
    await prisma.employees.update({ where: { id: employees.E004 }, data: { name_en: null } });
    try {
      const { items } = await pick('E002', `branch_id=${branches.B3}`);
      expect(items.find((item) => item.employee_code === 'E004')?.display_name).toBe('ကိုအောင်');
    } finally {
      await prisma.employees.update({
        where: { id: employees.E004 },
        data: { name_en: 'Ko Aung' },
      });
    }
  });
});
