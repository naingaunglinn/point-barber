import { employeeSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 3.3 and 3.4 — the e-mail and code rules and the member limits of
// `POST /v1/employees` (P1.EMP.02 · P1-RULE-01 · D-EMP-03 · API-SHAPE-05 · design D3 / D4 / D5 · owner EM1 /
// EM2). Monday 05/Oct/2026 at 9:30 AM MMT. The fixture company's highest code is E009. A group of scenarios
// that depends on the highest code runs on a database of its own. Test pending (no plain text setting type
// yet, see `EmployeeCodes.next`): "Another format" with the setting `PT####`, covered by unit tests.
const NOW = new Date('2026-10-05T09:30:00+06:30');
const { B3 } = FIXTURE_IDS.branches;
// Ma Thiri's Zawgyi spelling (detector probability >= 0.95) and the same kind of name in Unicode.
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';
const UNICODE_NAME = 'မသီရိ';

type Caller = { readonly cookie: string };

function seeded() {
  const app: { t?: SeededApp; kyawZin?: Caller } = {};
  beforeAll(async () => {
    app.t = await startSeededApp({ now: NOW });
    app.kyawZin = await app.t.signIn('E001');
  });
  afterAll(async () => {
    await app.t?.close();
  });
  const t = (): SeededApp => {
    if (app.t === undefined) throw new Error('no app');
    return app.t;
  };
  return {
    t,
    create: (body: object) =>
      t()
        .http.post('/api/v1/employees')
        .set('Cookie', app.kyawZin?.cookie ?? '')
        .send(body),
    counts: async () => ({
      employees: await t().prisma.employees.count(),
      users: await t().prisma.users.count(),
    }),
  };
}

const LIN = { email: 'lin@point.test', name_mm: 'ကိုလင်း', branch_ids: [B3] };

describe('add-employee-management · organization · The login e-mail is stored in lower case, is unique ignoring case and is limited to 255 characters', () => {
  const s = seeded();

  it('Scenario: Stored in lower case', async () => {
    const res = await s.create({ ...LIN, email: 'Lin@Point.Test', employee_code: 'T001' });
    expect(res.status).toBe(201);
    expect(employeeSchema.parse(res.body).user.email).toBe('lin@point.test');
  });

  it('Scenario: Taken ignoring case', async () => {
    const before = await s.counts();
    const res = await s.create({ ...LIN, email: 'HNIN@point.test', employee_code: 'T002' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists', context: { field: 'email' } });
    expect(await s.counts()).toStrictEqual(before);
  });

  it("Scenario: A deactivated person's address stays reserved", async () => {
    const before = await s.counts();
    const res = await s.create({ ...LIN, email: 'naing@point.test', employee_code: 'T003' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists', context: { field: 'email' } });
    expect(await s.counts()).toStrictEqual(before);
  });

  it('Scenario: Not an address, and the length limit', async () => {
    const at255 = `${'a'.repeat(255 - '@point.test'.length)}@point.test`;
    const notAddress = await s.create({ ...LIN, email: 'lin.point.test', employee_code: 'T004' });
    const ok = await s.create({ ...LIN, email: at255, employee_code: 'T005' });
    const tooLong = await s.create({ ...LIN, email: `a${at255}`, employee_code: 'T006' });
    expect([notAddress.status, notAddress.body.code]).toStrictEqual([400, 'validation']);
    expect(notAddress.body.errors[0]).toMatchObject({ field: 'email', code: 'email_invalid' });
    expect(ok.status).toBe(201);
    expect([tooLong.status, tooLong.body.code]).toStrictEqual([400, 'validation']);
    expect(tooLong.body.errors[0]).toMatchObject({
      field: 'email',
      code: 'too_big',
      params: { maximum: 255 },
    });
  });
});

describe('add-employee-management · organization · The employee code is the one sent, or the next number of the company format', () => {
  describe('Scenario: The next code of the fixture company', () => {
    const s = seeded();
    it('E010, then E011 for the next create without a code', async () => {
      const first = await s.create({ ...LIN });
      const second = await s.create({ ...LIN, email: 'khin@point.test', name_mm: 'မခင်' });
      expect([first.status, second.status]).toStrictEqual([201, 201]);
      expect(employeeSchema.parse(first.body).employee_code).toBe('E010');
      expect(employeeSchema.parse(second.body).employee_code).toBe('E011');
    });

    it('a null code is generated the same way', async () => {
      const res = await s.create({ ...LIN, email: 'null@point.test', employee_code: null });
      expect(res.status).toBe(201);
      expect(employeeSchema.parse(res.body).employee_code).toBe('E012');
    });
  });

  describe('Scenario: A sent code is kept', () => {
    const s = seeded();
    it('LIN-01 as typed, then E010 for the next one (prefix LIN- is not E)', async () => {
      const first = await s.create({ ...LIN, employee_code: 'LIN-01' });
      const second = await s.create({ ...LIN, email: 'khin@point.test', name_mm: 'မခင်' });
      expect(employeeSchema.parse(first.body).employee_code).toBe('LIN-01');
      expect(employeeSchema.parse(second.body).employee_code).toBe('E010');
    });
  });

  describe('Scenario: A taken code', () => {
    const s = seeded();
    it('E004 → 409 already_exists with context.field employee_code, nothing written', async () => {
      const before = await s.counts();
      const res = await s.create({ ...LIN, employee_code: 'E004' });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({
        code: 'already_exists',
        context: { field: 'employee_code' },
      });
      expect(await s.counts()).toStrictEqual(before);
    });
  });

  describe('Scenario: Two creates at once', () => {
    const s = seeded();
    it('one employee receives E010 and the other E011, both 201', async () => {
      const [a, b] = await Promise.all([
        s.create({ ...LIN, email: 'one@point.test' }),
        s.create({ ...LIN, email: 'two@point.test' }),
      ]);
      expect([a.status, b.status]).toStrictEqual([201, 201]);
      const codes = [a, b].map((res) => employeeSchema.parse(res.body).employee_code).sort();
      expect(codes).toStrictEqual(['E010', 'E011']);
    });
  });

  describe('Scenario: The code length', () => {
    const s = seeded();
    it('100 characters pass; 101 and an empty code are 400 (too_big, too_small)', async () => {
      const ok = await s.create({ ...LIN, employee_code: 'C'.repeat(100) });
      const tooLong = await s.create({
        ...LIN,
        email: 'b@point.test',
        employee_code: 'C'.repeat(101),
      });
      const empty = await s.create({ ...LIN, email: 'c@point.test', employee_code: '   ' });
      expect(ok.status).toBe(201);
      expect(tooLong.body.errors[0]).toMatchObject({ field: 'employee_code', code: 'too_big' });
      expect(empty.body.errors[0]).toMatchObject({ field: 'employee_code', code: 'too_small' });
      expect([tooLong.status, empty.status]).toStrictEqual([400, 400]);
    });
  });
});

describe('add-employee-management · organization · The profile members are bounded and Zawgyi text is refused', () => {
  const s = seeded();

  it('Scenario: Limits at the edge', async () => {
    const ok = await s.create({
      ...LIN,
      employee_code: 'T010',
      name_mm: 'မ'.repeat(255),
      phone: '0'.repeat(50),
      internal_notes: 'n'.repeat(1000),
    });
    expect(ok.status).toBe(201);
    const over = await s.create({
      ...LIN,
      email: 'over@point.test',
      employee_code: 'T011',
      name_mm: 'မ'.repeat(256),
      phone: '0'.repeat(51),
      internal_notes: 'n'.repeat(1001),
    });
    expect([over.status, over.body.code]).toStrictEqual([400, 'validation']);
    expect(over.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'name_mm', code: 'too_big', params: { maximum: 255 } }),
        expect.objectContaining({ field: 'phone', code: 'too_big', params: { maximum: 50 } }),
        expect.objectContaining({
          field: 'internal_notes',
          code: 'too_big',
          params: { maximum: 1000 },
        }),
      ]),
    );
  });

  it('Scenario: Myanmar name required', async () => {
    const { name_mm: _removed, ...noName } = LIN;
    const missing = await s.create({ ...noName, employee_code: 'T012' });
    const blank = await s.create({ ...LIN, employee_code: 'T012', name_mm: '   ' });
    expect(missing.status).toBe(400);
    expect(missing.body.errors[0]).toMatchObject({ field: 'name_mm', code: 'invalid_type' });
    expect(blank.status).toBe(400);
    expect(blank.body.errors[0]).toMatchObject({
      field: 'name_mm',
      code: 'too_small',
      params: { minimum: 1 },
    });
    const isNull = await s.create({ ...LIN, employee_code: 'T012', name_mm: null });
    expect(isNull.body.errors[0]).toMatchObject({ field: 'name_mm', code: 'invalid_type' });
  });

  it('Scenario: Myanmar digits in a phone', async () => {
    const res = await s.create({
      ...LIN,
      email: 'digits@point.test',
      employee_code: 'T013',
      phone: '၀၉ ၇၈၀၀ ၀၀၁၀',
    });
    expect(res.status).toBe(201);
    const row = await s.t().prisma.employees.findUniqueOrThrow({
      where: { id: employeeSchema.parse(res.body).id },
    });
    expect(row.phone).toBe('09 7800 0010');
  });

  it('Scenario: Zawgyi name', async () => {
    const before = await s.counts();
    const res = await s.create({
      ...LIN,
      email: 'zg@point.test',
      employee_code: 'T014',
      name_mm: ZAWGYI,
    });
    expect([res.status, res.body.code]).toStrictEqual([400, 'zawgyi_text']);
    expect(res.body.errors[0]).toStrictEqual({ field: 'name_mm', code: 'zawgyi_text' });
    expect(await s.counts()).toStrictEqual(before);
    expect(await s.t().prisma.users.count({ where: { email: 'zg@point.test' } })).toBe(0);
  });

  it('Scenario: Zawgyi in name_en and internal_notes lists each member', async () => {
    const res = await s.create({
      ...LIN,
      email: 'zg2@point.test',
      employee_code: 'T015',
      name_en: ZAWGYI,
      internal_notes: ZAWGYI,
    });
    expect([res.status, res.body.code]).toStrictEqual([400, 'zawgyi_text']);
    expect(res.body.errors).toStrictEqual([
      { field: 'name_en', code: 'zawgyi_text' },
      { field: 'internal_notes', code: 'zawgyi_text' },
    ]);
  });

  it('Scenario: The same name in Unicode', async () => {
    const res = await s.create({
      ...LIN,
      email: 'uni@point.test',
      employee_code: 'T016',
      name_mm: UNICODE_NAME,
    });
    expect(res.status).toBe(201);
    expect(employeeSchema.parse(res.body).name_mm).toBe(UNICODE_NAME);
  });
});
