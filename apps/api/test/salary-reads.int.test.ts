import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { SalaryReads } from '../src/modules/payroll/index.js';
import { buildSalary } from './builders/salaries.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-salaries-pay-tab task 2.18 — spec "Payroll reads salaries and shares as of a date through two read
// ports" and "Archived salary rows are invisible…" (D11 · CG-PERF-02): `effectiveOn` and `overlapping`, both
// without a lock. Ko Min = E005, Ko Aung = E004.
let t: SeededApp;
let reads: SalaryReads;
const { employees } = FIXTURE_IDS;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  reads = t.app.get(SalaryReads);
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only
  await t.prisma.employee_salaries.deleteMany({});
});

describe('add-salaries-pay-tab · SalaryReads', () => {
  it('Scenario: Salary as of a date — Ko Min 350,000 and Ko Aung 250,000 on 2026-10-20; a gap is null', async () => {
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-14',
    });
    await buildSalary(t.prisma, { employee: 'E005', amount: 350_000, from: '2026-10-15' });
    await buildSalary(t.prisma, { employee: 'E004', amount: 250_000, from: '2026-09-01' });
    const found = await reads.effectiveOn(t.prisma, {
      employee_ids: [employees.E005, employees.E004, employees.E008],
      date: '2026-10-20',
    });
    expect(found.get(employees.E005)?.basic_salary_amount).toBe(350_000n);
    expect(found.get(employees.E004)?.basic_salary_amount).toBe(250_000n);
    expect(found.get(employees.E008)).toBeNull();
  });

  it('Scenario: Rows of a period — October for Ko Min, a withdrawn row left out, ordered, no lock', async () => {
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-14',
    });
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 350_000,
      from: '2026-10-15',
      to: '2026-10-31',
    });
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 380_000,
      from: '2026-10-20',
      archive: { reason: 'x' },
    });
    await buildSalary(t.prisma, { employee: 'E005', amount: 400_000, from: '2026-11-01' });
    await buildSalary(t.prisma, { employee: 'E004', amount: 250_000, from: '2026-09-01' });
    let rows: Awaited<ReturnType<SalaryReads['overlapping']>> = [];
    const sql = await statementsOf(async () => {
      rows = await reads.overlapping(t.prisma, {
        employee_ids: [employees.E005],
        from: '2026-10-01',
        to: '2026-10-31',
      });
    });
    expect(rows.map((row) => [row.effective_from, row.basic_salary_amount])).toStrictEqual([
      ['2026-09-01', 300_000n],
      ['2026-10-15', 350_000n],
    ]);
    expect(rows[0]?.updated_at).toBeInstanceOf(Date);
    expect(sql.some((one) => /FOR UPDATE|advisory/i.test(one))).toBe(false);
  });

  it('Scenario: More ids than the read ceiling fail loudly; no ids read nothing', async () => {
    const ids = Array.from(
      { length: 1_001 },
      (_, n) => `0199a3f2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`,
    );
    await expect(
      reads.overlapping(t.prisma, { employee_ids: ids, from: '2026-10-01', to: '2026-10-31' }),
    ).rejects.toThrow(/READ_ROW_CEILING/);
    expect(
      await reads.overlapping(t.prisma, { employee_ids: [], from: '2026-10-01', to: '2026-10-31' }),
    ).toStrictEqual([]);
  });
});
