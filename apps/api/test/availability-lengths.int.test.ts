import { randomUUID } from 'node:crypto';

import { LocationType } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { EmployeePicker } from '../src/modules/people/picker/employee-picker.js';
import {
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_HTET,
  KO_MIN,
  MA_THIDA,
  NOW,
  SHAVE,
  baseShifts,
  closureRow,
} from './builders/availability.js';
import { Changes } from './builders/availability-changes.js';
import { asker, hhmm, problemOf, startTimes } from './helpers/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup tasks 4.3 · 4.4 — candidates (P2-RULE-06 · D-BKG-22), block lengths (P2-RULE-03 ·
// D-SVC-07 · D-SCH-03), the barber's own length (owner AV1) and the pricing per date (owner AV2). Fixture
// `070-eligibility`: Ko Aung and Ko Min × Haircut, Shave, Hair wash at B3 from 2026-09-01, no home work.
let s: SeededApp;
let changes: Changes;
let ask: ReturnType<typeof asker>;

beforeAll(async () => {
  s = await seededApp(NOW);
  changes = new Changes(s, s.app.get(PrismaService));
  ask = asker(s);
  await baseShifts(s.app.get(PrismaService));
});
afterEach(async () => {
  await changes.revert();
});
afterAll(() => s.close());

const sorted = (ids: readonly string[]): string[] => [...ids].sort();

describe('candidates are the active, assigned and eligible barbers', () => {
  it('Scenario: everyone who can do it — Ko Aung and Ko Min, nobody else', async () => {
    const day = await ask.slots('2026-10-06');
    const ten = day.starts.find((start) => hhmm(start.starts_at) === '10:00');
    expect(sorted(ten?.employee_ids ?? [])).toStrictEqual(sorted([KO_AUNG, KO_MIN]));
    const everyone = new Set(day.starts.flatMap((start) => start.employee_ids));
    expect([...everyone].sort()).toStrictEqual(sorted([KO_AUNG, KO_MIN]));
  });

  it('Scenario: employee_ids follow the picker order of P1.EMP.09 (reading 9)', async () => {
    const picked = await s.app
      .get(TransactionRunner)
      .run((tx) => s.app.get(EmployeePicker).list(tx, { branch_id: B3, home: false }, 'all'));
    const order = picked
      .map((employee) => employee.id)
      .filter((id) => [KO_AUNG, KO_MIN].includes(id));
    const day = await ask.slots('2026-10-06');
    expect(day.starts[0]?.employee_ids).toStrictEqual(order);
  });

  it('Scenario: a barber who is not eligible — Ma Thida', async () => {
    const strip = await ask.dates({ employee_ids: [MA_THIDA] });
    expect(strip.no_eligible_employee).toBe(true);
    expect(strip.days).toHaveLength(15);
    expect(strip.days.every((day) => day.state === 'full')).toBe(true);
  });

  it('Scenario: nobody does it at home', async () => {
    const day = await ask.slots('2026-10-06', { location_type: LocationType.HOME });
    expect(day.starts).toStrictEqual([]);
    expect(day.no_eligible_employee).toBe(true);
  });

  it('Scenario: an inactive employee — Ko Min status 0', async () => {
    await changes.employeeInactive(KO_MIN);
    const day = await ask.slots('2026-10-06');
    expect(day.starts.length).toBeGreaterThan(0);
    expect(day.starts.every((start) => start.employee_ids.join() === KO_AUNG)).toBe(true);
  });

  it('Scenario: eligibility that ends inside the window — Ko Min Shave row ends 09/Oct', async () => {
    await changes.eligibilityEnds(KO_MIN, SHAVE, '2026-10-09');
    const items = [{ service_id: HAIRCUT }, { service_id: SHAVE }];
    const nine = await ask.slots('2026-10-09', { items });
    expect(sorted(nine.starts[0]?.employee_ids ?? [])).toStrictEqual(sorted([KO_AUNG, KO_MIN]));
    const ten = await ask.slots('2026-10-10', { items });
    expect(ten.starts[0]?.employee_ids).toStrictEqual([KO_AUNG]);
  });

  it('Scenario: an assignment that ends inside the window — Ko Min until 14/Oct', async () => {
    await changes.assignmentEnds(KO_MIN, B3, '2026-10-14');
    const strip = await ask.dates({ employee_ids: [KO_MIN] });
    const states = strip.days.map((day) => day.state);
    expect(states.slice(0, 10).every((state) => state === 'available')).toBe(true);
    expect(states.slice(10).every((state) => state === 'full')).toBe(true);
    expect(strip.no_eligible_employee).toBe(false);
  });
});

describe('block length sums durations, buffers and home travel', () => {
  it('Scenario: buffers are summed — Haircut 5 + Shave 10', async () => {
    await changes.serviceBuffer(HAIRCUT, 5);
    await changes.serviceBuffer(SHAVE, 10);
    const day = await ask.slots('2026-10-06', {
      items: [{ service_id: HAIRCUT }, { service_id: SHAVE }],
      employee_ids: [KO_MIN],
    });
    expect(day.duration_minutes).toBe(45);
    expect(day.block_minutes).toBe(60);
    const last = day.starts.at(-1);
    expect(hhmm(last?.starts_at ?? NOW)).toBe('20:00');
    expect(hhmm(last?.ends_at ?? NOW)).toBe('20:45');
    expect(hhmm(last?.block_ends_at ?? NOW)).toBe('21:00');
    expect(startTimes(day)).not.toContain('20:15');
  });

  it('Scenario: home travel before and after — block 90, first 9:30 AM, last 8:00 PM, 43 starts', async () => {
    await changes.homeAllowed(KO_AUNG, HAIRCUT);
    const day = await ask.slots('2026-10-06', {
      location_type: LocationType.HOME,
      employee_ids: [KO_AUNG],
    });
    expect(day.block_minutes).toBe(90);
    expect(day.starts).toHaveLength(43);
    expect(startTimes(day)[0]).toBe('09:30');
    expect(startTimes(day).at(-1)).toBe('20:00');
    const two = day.starts.find((start) => hhmm(start.starts_at) === '14:00');
    expect(two && hhmm(two.block_starts_at)).toBe('13:30');
    expect(two && hhmm(two.ends_at)).toBe('14:30');
    expect(two && hhmm(two.block_ends_at)).toBe('15:00');
  });

  it('Scenario: a duration from a price cell — 40 minutes from 06/Oct', async () => {
    await changes.branchCell(40, '2026-10-06');
    const fifth = await ask.slots('2026-10-05', { employee_ids: [KO_MIN] });
    expect(fifth.duration_minutes).toBe(30);
    const sixth = await ask.slots('2026-10-06', { employee_ids: [KO_MIN] });
    expect(sixth.duration_minutes).toBe(40);
    expect(startTimes(sixth).at(-1)).toBe('20:15');
  });

  it('Scenario: the same service twice — 60 minutes, last start 8:00 PM, 45 starts', async () => {
    const day = await ask.slots('2026-10-06', {
      items: [{ service_id: HAIRCUT }, { service_id: HAIRCUT }],
      employee_ids: [KO_MIN],
    });
    expect(day.duration_minutes).toBe(60);
    expect(startTimes(day).at(-1)).toBe('20:00');
    expect(day.starts).toHaveLength(45);
  });
});

describe('each barber is checked with their own length (owner AV1)', () => {
  it('Scenario: a barber with a longer haircut — Ko Aung 40 minutes', async () => {
    await changes.ownCell(KO_AUNG, 40);
    const day = await ask.slots('2026-10-06', { employee_ids: [KO_AUNG] });
    expect(day.duration_minutes).toBe(40);
    expect(day.block_minutes).toBe(40);
    const last = day.starts.at(-1);
    expect(hhmm(last?.starts_at ?? NOW)).toBe('20:15');
    expect(hhmm(last?.ends_at ?? NOW)).toBe('20:55');
  });

  it('Scenario: any barber with different lengths — the branch lengths, 8:30 PM for Ko Min only', async () => {
    await changes.ownCell(KO_AUNG, 40);
    const day = await ask.slots('2026-10-06');
    expect(day.duration_minutes).toBe(30);
    expect(day.block_minutes).toBe(30);
    const byTime = new Map(day.starts.map((start) => [hhmm(start.starts_at), start]));
    expect(byTime.get('20:30')?.employee_ids).toStrictEqual([KO_MIN]);
    expect(sorted(byTime.get('20:15')?.employee_ids ?? [])).toStrictEqual(
      sorted([KO_AUNG, KO_MIN]),
    );
    expect(hhmm(byTime.get('20:15')?.ends_at ?? NOW)).toBe('20:45');
  });
});

describe('the quote prices every item for the barber that day (owner AV2)', () => {
  it('Scenario: a new service priced from next Monday', async () => {
    const kids = await changes.kidsHaircut('2026-10-12');
    const strip = await ask.dates({ items: [{ service_id: kids }], employee_ids: [KO_MIN] });
    const states = strip.days.map((day) => day.state);
    expect(states.slice(0, 7).every((state) => state === 'full')).toBe(true);
    expect(states.slice(7)).toHaveLength(8);
    expect(states.slice(7).every((state) => state === 'available')).toBe(true);
    expect(strip.no_eligible_employee).toBe(false);
  });

  it('Scenario: the slots of a date before the price starts, and of the first priced date', async () => {
    const kids = await changes.kidsHaircut('2026-10-12');
    const before = await problemOf(
      ask.slots('2026-10-06', { items: [{ service_id: kids }], employee_ids: [KO_MIN] }),
    );
    expect(before).toMatchObject({ status: 422, code: 'not_sold_here' });
    expect(before.errors[0]?.field).toBe('item[0]');
    const priced = await ask.slots('2026-10-12', {
      items: [{ service_id: kids }],
      employee_ids: [KO_MIN],
    });
    expect(priced.block_minutes).toBe(25);
    expect(startTimes(priced)[0]).toBe('09:00');
    expect(startTimes(priced).at(-1)).toBe('20:30');
  });

  it('Scenario: pricing comes before the candidate answer', async () => {
    const kids = await changes.kidsHaircut('2026-10-12');
    const unpriced = await problemOf(
      ask.slots('2026-10-06', { items: [{ service_id: kids }], employee_ids: [MA_THIDA] }),
    );
    expect(unpriced.code).toBe('not_sold_here');
    const day = await ask.slots('2026-10-06', { employee_ids: [MA_THIDA] });
    expect(day.starts).toStrictEqual([]);
    expect(day.no_eligible_employee).toBe(true);
  });

  it('Scenario: never priced in the window', async () => {
    const kids = await changes.kidsHaircut(null);
    const problem = await problemOf(ask.dates({ items: [{ service_id: kids }] }));
    expect(problem).toMatchObject({ status: 422, code: 'not_sold_here' });
    expect(problem.errors[0]?.field).toBe('item[0]');
  });

  it('Scenario: a closed date does not count as unpriced for the strip', async () => {
    const kids = await changes.kidsHaircut(null);
    await closureRow(s.prisma, { branch: B3, start: '2026-10-08', end: '2026-10-08' });
    const strip = await ask.dates({
      items: [{ service_id: kids }],
      from: '2026-10-08',
      to: '2026-10-08',
    });
    expect(strip.days.map((day) => day.state)).toStrictEqual(['closed']);
  });

  it('Scenario: the branch lengths fall back to branch_services when only a barber row prices the item', async () => {
    const kids = await changes.kidsHaircut(null);
    await s.prisma.service_prices.create({
      data: {
        id: randomUUID(),
        branch_id: B3,
        service_id: kids,
        location_type: LocationType.BRANCH,
        employee_id: KO_MIN,
        price_amount: 4000n,
        effective_from: new Date('2026-09-01T00:00:00Z'),
      },
    });
    const any = await ask.slots('2026-10-06', { items: [{ service_id: kids }] });
    // Ko Min alone is priced; the branch lengths are the service's own: 20 minutes + 5 buffer.
    expect(any.duration_minutes).toBe(20);
    expect(any.block_minutes).toBe(25);
    expect(any.starts.every((start) => start.employee_ids.join() === KO_MIN)).toBe(true);
  });
});

describe('unqualified — why an asked barber is not a candidate (in-process only, design D3 step 9)', () => {
  it('Scenario: Ma Thida is not eligible — the items she lacks', async () => {
    const day = await ask.slots('2026-10-06', {
      items: [{ service_id: HAIRCUT }, { service_id: SHAVE }],
      employee_ids: [MA_THIDA],
    });
    expect(day.unqualified).toStrictEqual({
      employee_id: MA_THIDA,
      reason: 'not_eligible',
      item_indexes: [0, 1],
    });
  });

  it('Scenario: Ko Min lacks only the Shave item after his Shave row ended', async () => {
    await changes.eligibilityEnds(KO_MIN, SHAVE, '2026-10-09');
    const day = await ask.slots('2026-10-10', {
      items: [{ service_id: HAIRCUT }, { service_id: SHAVE }],
      employee_ids: [KO_MIN],
    });
    expect(day.unqualified).toStrictEqual({
      employee_id: KO_MIN,
      reason: 'not_eligible',
      item_indexes: [1],
    });
  });

  it('Scenario: Ko Htet is assigned to B1, not B3', async () => {
    const day = await ask.slots('2026-10-06', { employee_ids: [KO_HTET] });
    expect(day.unqualified).toStrictEqual({
      employee_id: KO_HTET,
      reason: 'not_assigned_to_branch',
    });
  });

  it('Scenario: an inactive Ko Min', async () => {
    await changes.employeeInactive(KO_MIN);
    const day = await ask.slots('2026-10-06', { employee_ids: [KO_MIN] });
    expect(day.unqualified).toStrictEqual({ employee_id: KO_MIN, reason: 'inactive' });
    expect(day.no_eligible_employee).toBe(true);
  });

  it('Scenario: a qualified barber has no unqualified member', async () => {
    const day = await ask.slots('2026-10-06', { employee_ids: [KO_MIN] });
    expect(day.unqualified).toBeUndefined();
  });
});
