import { EmployeeStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { businessDaysBetween } from '../src/common/business-days.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { Eligibility } from '../src/modules/catalog/index.js';
import { Assignments } from '../src/modules/people/index.js';
import {
  B3,
  HAIRCUT,
  HAIR_WASH,
  KO_AUNG,
  KO_HTET,
  KO_MIN,
  MA_THIDA,
  NOW,
  SHAVE,
} from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup task 3.3 — `Eligibility.eligibleByDate` (catalog) and `Assignments.activeAssignedByDate`
// (people): the candidates of P2-RULE-10 step 1 over a range, with the same definitions as `isEligible` and
// `isActiveAndAssigned` (P2-RULE-06 · D-EMP-05 · D-BKG-22). Fixture `070-eligibility`: Ko Aung and Ko Min ×
// Haircut, Shave, Hair wash at B3 from 2026-09-01, `home_allowed` false.
const { employees } = FIXTURE_IDS;

let s: SeededApp;
let prisma: PrismaService;
let eligibility: Eligibility;
let assignments: Assignments;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  eligibility = s.app.get(Eligibility);
  assignments = s.app.get(Assignments);
});
afterAll(() => s.close());

describe('Eligibility.eligibleByDate', () => {
  const range = { branch_id: B3, from: '2026-10-05', to: '2026-10-11' };

  it('Scenario: a Shave row ending 2026-10-09 — Ko Min is eligible for Haircut + Shave through that date', async () => {
    const row = { employee_id: KO_MIN, branch_id: B3, service_id: SHAVE };
    await prisma.employee_service_eligibilities.updateMany({
      where: row,
      data: { effective_to: new Date('2026-10-09T00:00:00Z') },
    });
    try {
      const days = await eligibility.eligibleByDate(prisma, {
        ...range,
        service_ids: [HAIRCUT, SHAVE],
        home: false,
      });
      expect(days.get('2026-10-09')?.eligible).toStrictEqual([KO_AUNG, KO_MIN].sort());
      expect(days.get('2026-10-10')?.eligible).toStrictEqual([KO_AUNG]);
      // Ko Min still holds Haircut on 10/Oct: the services each employee holds name the missing item.
      expect([...(days.get('2026-10-10')?.services.get(KO_MIN) ?? [])]).toStrictEqual([HAIRCUT]);
    } finally {
      await prisma.employee_service_eligibilities.updateMany({
        where: row,
        data: { effective_to: null },
      });
    }
  });

  it('Scenario: home_allowed — nobody does Haircut at home until a row allows it', async () => {
    const none = await eligibility.eligibleByDate(prisma, {
      ...range,
      service_ids: [HAIRCUT],
      home: true,
    });
    expect([...none.values()].every((day) => day.eligible.length === 0)).toBe(true);
    await prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: KO_AUNG, branch_id: B3, service_id: HAIRCUT },
      data: { home_allowed: true },
    });
    try {
      const days = await eligibility.eligibleByDate(prisma, {
        ...range,
        service_ids: [HAIRCUT],
        home: true,
      });
      expect(days.get('2026-10-06')?.eligible).toStrictEqual([KO_AUNG]);
    } finally {
      await prisma.employee_service_eligibilities.updateMany({
        where: { employee_id: KO_AUNG, branch_id: B3, service_id: HAIRCUT },
        data: { home_allowed: false },
      });
    }
  });

  it('Scenario: employee_ids narrows the answer; Ma Thida has no row', async () => {
    const days = await eligibility.eligibleByDate(prisma, {
      ...range,
      service_ids: [HAIRCUT],
      home: false,
      employee_ids: [KO_MIN, MA_THIDA],
    });
    expect(days.get('2026-10-06')?.eligible).toStrictEqual([KO_MIN]);
    expect(days.get('2026-10-06')?.services.has(MA_THIDA)).toBe(false);
  });

  it('Scenario: the same answer as isEligible for every (employee, service, date)', async () => {
    const services = [HAIRCUT, SHAVE, HAIR_WASH];
    const people = [KO_AUNG, KO_MIN, MA_THIDA, KO_HTET, employees.E007, employees.E009];
    const dates = businessDaysBetween(range.from, range.to);
    for (const service of services) {
      const days = await eligibility.eligibleByDate(prisma, {
        ...range,
        service_ids: [service],
        home: false,
      });
      for (const date of dates) {
        for (const employee of people) {
          const expected = await eligibility.isEligible(prisma, {
            employee_id: employee,
            branch_id: B3,
            service_id: service,
            date,
          });
          expect(days.get(date)?.eligible.includes(employee)).toBe(expected);
        }
      }
    }
  });
});

describe('Assignments.activeAssignedByDate', () => {
  const range = { branch_id: B3, from: '2026-10-05', to: '2026-10-16' };

  it('Scenario: Ko Min assignment ending 2026-10-14 — assigned through that date', async () => {
    await prisma.employee_branches.updateMany({
      where: { employee_id: KO_MIN, branch_id: B3 },
      data: { effective_to: new Date('2026-10-14T00:00:00Z') },
    });
    try {
      const days = await assignments.activeAssignedByDate(prisma, range);
      expect(days.size).toBe(12);
      expect(days.get('2026-10-14')).toContain(KO_MIN);
      expect(days.get('2026-10-15')).not.toContain(KO_MIN);
      expect(days.get('2026-10-15')).toContain(KO_AUNG);
    } finally {
      await prisma.employee_branches.updateMany({
        where: { employee_id: KO_MIN, branch_id: B3 },
        data: { effective_to: null },
      });
    }
  });

  it('Scenario: an INACTIVE employee is never listed; Ko Htet (B1) is not assigned to B3', async () => {
    await prisma.employees.update({
      where: { id: KO_MIN },
      data: { status: EmployeeStatus.INACTIVE },
    });
    try {
      const days = await assignments.activeAssignedByDate(prisma, range);
      for (const ids of days.values()) {
        expect(ids).not.toContain(KO_MIN);
        expect(ids).not.toContain(KO_HTET);
        expect(ids).not.toContain(employees.E009);
      }
      expect(days.get('2026-10-06')).toContain(KO_AUNG);
    } finally {
      await prisma.employees.update({
        where: { id: KO_MIN },
        data: { status: EmployeeStatus.ACTIVE },
      });
    }
  });

  it('Scenario: employee_ids narrows the answer, ids come sorted', async () => {
    const days = await assignments.activeAssignedByDate(prisma, {
      ...range,
      employee_ids: [KO_MIN, KO_AUNG],
    });
    expect(days.get('2026-10-06')).toStrictEqual([KO_AUNG, KO_MIN].sort());
    const same = await assignments.isActiveAndAssigned(prisma, {
      employee_id: KO_AUNG,
      branch_id: B3,
      date: '2026-10-06',
    });
    expect(same).toBe(true);
  });
});
