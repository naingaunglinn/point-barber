import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { type ConfigRows, configRows } from './builders/config-warnings.js';
import { B3, EMP, HAIRCUT, HAIR_WASH, eligibilityTools, item } from './helpers/eligibility.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-booking-config-warnings task 3.2 (tests first) — P2.ELG.02: an un-tick lists the BOOKED bookings of that
// employee and service from the start date on at this branch; a lost `home_allowed` lists the HOME ones (owner BW3 ·
// reading 6 · design D5). Monday 05/Oct/2026 at 10:00 AM MMT; rows of design D9.
const NOW = new Date('2026-10-05T10:00:00+06:30');
const CODE = 'not_eligible_with_bookings';

let s: SeededApp;
let tools: ReturnType<typeof eligibilityTools>;
let rows: ConfigRows;
beforeAll(async () => {
  s = await seededApp(NOW);
  tools = eligibilityTools(s);
  // The helper reads the fixture rows lazily (a Prisma query runs when first awaited): pin them now, before a scenario
  // changes any, or the first reset would restore the changed rows as "the fixture".
  await tools.reset();
  rows = await configRows(s.prisma);
}, 60_000);
afterAll(() => s.close());
afterEach(() => tools.reset());

const warningsOf = async (body: object) => {
  const res = await tools.set('E001', B3, body);
  expect(res.status).toBe(200);
  return (
    res.body as {
      warnings: { code: string; params: { count: number }; items: Record<string, unknown>[] }[];
    }
  ).warnings;
};

describe('add-booking-config-warnings · services-pricing · An un-tick lists the bookings of that employee and service', () => {
  it('Scenario: Ko Min × Haircut un-ticked from 06/Oct — BW-07 with its service; BK-PHYO (05/Oct) is not listed', async () => {
    const warnings = await warningsOf({
      effective_from: '2026-10-06',
      items: [item(EMP.E005, HAIRCUT, false)],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ code: CODE, params: { count: 1 } });
    expect(warnings[0]?.items).toStrictEqual([
      {
        booking_id: rows.D07,
        employee_id: EMP.E005,
        branch_id: B3,
        starts_at: '2026-10-07T14:00:00+06:30',
        ends_at: '2026-10-07T14:30:00+06:30',
        service_id: HAIRCUT,
      },
    ]);
  });

  it('Scenario: Ko Aung × Haircut loses home_allowed from 06/Oct — only the HOME booking BW-HOME', async () => {
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: EMP.E004, service_id: HAIRCUT, branch_id: B3, archived_at: null },
      data: { home_allowed: true },
    });
    const warnings = await warningsOf({
      effective_from: '2026-10-06',
      items: [item(EMP.E004, HAIRCUT, true, false)],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.items.map((row) => row['booking_id'])).toStrictEqual([rows.HOME]);
  });

  it('Scenario: A tick, or a pair that was never ticked — no warning', async () => {
    expect(
      await warningsOf({ effective_from: '2026-10-06', items: [item(EMP.E005, HAIR_WASH, true)] }),
    ).toStrictEqual([]);
    expect(
      await warningsOf({ effective_from: '2026-10-06', items: [item(EMP.E009, HAIRCUT, false)] }),
    ).toStrictEqual([]);
  });

  it('Scenario: another branch’s bookings are never listed — BW-B1 and BW-B2 stay out', async () => {
    const warnings = await warningsOf({
      effective_from: '2026-10-06',
      items: [item(EMP.E005, HAIRCUT, false), item(EMP.E004, HAIRCUT, false)],
    });
    const ids = (warnings[0]?.items ?? []).map((row) => row['booking_id']);
    expect(ids).not.toContain(rows.B1);
    expect(ids).not.toContain(rows.B2);
    expect(ids).toStrictEqual(expect.arrayContaining([rows.D07, rows.HOME]));
  });
});
