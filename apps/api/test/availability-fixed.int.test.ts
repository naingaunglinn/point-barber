import { LocationType } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_MIN,
  NOW,
  SHAVE,
  baseShifts,
  bookingRow,
  closureRow,
  mmt,
} from './builders/availability.js';
import { Changes } from './builders/availability-changes.js';
import { asker, hhmm, problemOf, startTimes } from './helpers/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup task 4.7 (tests first) — the in-process function with a kept item's fixed length, the
// booking's own travel, `offers` (P3-RULE-04 step 6 · P3-RULE-05 · P3-RULE-06 · D-BKG-12 · D-BKG-19) on the
// scenario rows of design D10, clock Monday 05/Oct/2026 10:00:00 AM MMT.
let s: SeededApp;
let prisma: PrismaService;
let changes: Changes;
let ask: ReturnType<typeof asker>;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  changes = new Changes(s, prisma);
  ask = asker(s);
  await baseShifts(prisma);
});
afterEach(async () => {
  await changes.revert();
});
afterAll(() => s.close());

const kept = (service: string, duration: number, buffer = 0) => ({
  service_id: service,
  fixed: { duration_minutes: duration, buffer_minutes: buffer },
});

describe('fixed items and the booking’s own travel', () => {
  it('Scenario: a time-only move needs exactly the old length — 8:30 PM offered with the fixed 30 minutes', async () => {
    await changes.branchCell(40, '2026-10-06');
    const booking = await bookingRow(prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-07',
      start: '14:00',
      end: '14:30',
      items: [{ service: HAIRCUT, price: 8000n, minutes: 30 }],
    });
    const fixed = await ask.slots('2026-10-07', {
      items: [kept(HAIRCUT, 30)],
      employee_ids: [KO_MIN],
      exclude_booking_id: booking,
    });
    expect(fixed.starts).toHaveLength(47);
    expect(startTimes(fixed).at(-1)).toBe('20:30');
    expect(hhmm(fixed.starts.at(-1)?.block_ends_at ?? NOW)).toBe('21:00');
    expect(fixed.duration_minutes).toBe(30);
    // The booking's own block takes no time, so 2:00 PM is offered too.
    expect(startTimes(fixed)).toContain('14:00');
    const quoted = await ask.slots('2026-10-07', {
      employee_ids: [KO_MIN],
      exclude_booking_id: booking,
    });
    expect(startTimes(quoted).at(-1)).toBe('20:15');
    expect(startTimes(quoted)).not.toContain('20:30');
    expect(quoted.duration_minutes).toBe(40);
  });

  it('Scenario: the booking’s own travel — 9:30 AM and block 90 against 9:45 AM and block 120', async () => {
    await changes.homeAllowed(KO_AUNG, HAIRCUT);
    await changes.setting('home_service.travel_minutes', 45);
    await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-07',
      start: '14:00',
      end: '14:30',
      block: { start: '13:30', end: '15:00' },
      location: LocationType.HOME,
      items: [{ service: HAIRCUT, price: 8000n, minutes: 30 }],
    });
    const own = await ask.slots('2026-10-08', {
      location_type: LocationType.HOME,
      items: [kept(HAIRCUT, 30)],
      employee_ids: [KO_AUNG],
      travel_minutes: 30,
    });
    expect(startTimes(own)[0]).toBe('09:30');
    expect(own.block_minutes).toBe(90);
    const setting = await ask.slots('2026-10-08', {
      location_type: LocationType.HOME,
      items: [kept(HAIRCUT, 30)],
      employee_ids: [KO_AUNG],
    });
    expect(startTimes(setting)[0]).toBe('09:45');
    expect(setting.block_minutes).toBe(120);
  });

  it('Scenario: a service switched off since the booking — fixed Shave offers 48 starts, quoted Shave is 422', async () => {
    await changes.serviceStatus(SHAVE, 0);
    const fixed = await ask.slots('2026-10-08', {
      items: [kept(SHAVE, 15)],
      employee_ids: [KO_MIN],
    });
    expect(fixed.starts).toHaveLength(48);
    expect(startTimes(fixed)[0]).toBe('09:00');
    expect(startTimes(fixed).at(-1)).toBe('20:45');
    const quoted = await problemOf(
      ask.slots('2026-10-08', { items: [{ service_id: SHAVE }], employee_ids: [KO_MIN] }),
    );
    expect(quoted).toMatchObject({ status: 422, code: 'service_inactive' });
  });

  it('Scenario: a kept item still needs eligibility — no start and no_eligible_employee on 10/Oct', async () => {
    await changes.eligibilityEnds(KO_MIN, SHAVE, '2026-10-09');
    const day = await ask.slots('2026-10-10', {
      items: [kept(SHAVE, 15)],
      employee_ids: [KO_MIN],
    });
    expect(day.starts).toStrictEqual([]);
    expect(day.no_eligible_employee).toBe(true);
    expect(day.unqualified).toStrictEqual({
      employee_id: KO_MIN,
      reason: 'not_eligible',
      item_indexes: [0],
    });
  });

  it('Scenario: kept and quoted items together — lengths add, refusals name the request position', async () => {
    const both = await ask.slots('2026-10-08', {
      items: [kept(HAIRCUT, 30, 5), { service_id: SHAVE }],
      employee_ids: [KO_MIN],
    });
    expect(both.duration_minutes).toBe(45);
    expect(both.block_minutes).toBe(50);
    await changes.serviceStatus(SHAVE, 0);
    const refused = await problemOf(
      ask.slots('2026-10-08', {
        items: [kept(HAIRCUT, 30, 5), { service_id: SHAVE }],
        employee_ids: [KO_MIN],
      }),
    );
    expect(refused.errors).toStrictEqual([{ field: 'item[1]', code: 'service_inactive' }]);
  });

  it('Scenario: only kept items — no quote is asked for and the strip still answers', async () => {
    const strip = await ask.dates({ items: [kept(HAIRCUT, 30)], employee_ids: [KO_MIN] });
    expect(strip.days).toHaveLength(15);
    expect(strip.days.every((day) => day.state === 'available')).toBe(true);
  });
});

describe('offers — the in-process check agrees with the slot list (P3-RULE-04 step 6)', () => {
  it('Scenario: 2:45 PM is offered, 2:30 PM and 2:50 PM are not', async () => {
    await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-06',
      start: '14:00',
      end: '14:30',
      block: { start: '14:00', end: '14:35' },
      items: [{ service: HAIRCUT, price: 10000n, minutes: 30, buffer: 5 }],
    });
    const at = (time: string) => mmt('2026-10-06', time);
    expect(await ask.offers(KO_AUNG, at('14:45'))).toBe(true);
    expect(await ask.offers(KO_AUNG, at('14:30'))).toBe(false);
    expect(await ask.offers(KO_AUNG, at('14:50'))).toBe(false);
    const slots = startTimes(await ask.slots('2026-10-06', { employee_ids: [KO_AUNG] }));
    expect(slots).toContain('14:45');
    expect(slots).not.toContain('14:30');
    expect(slots).not.toContain('14:50');
  });

  it('Scenario: offers is membership of the slots, start by start, for a barber', async () => {
    const day = await ask.slots('2026-10-06', { employee_ids: [KO_MIN] });
    for (const start of day.starts.slice(0, 6)) {
      expect(await ask.offers(KO_MIN, start.starts_at)).toBe(true);
    }
    expect(await ask.offers(KO_MIN, mmt('2026-10-06', '08:45'))).toBe(false);
    expect(await ask.offers(KO_MIN, mmt('2026-10-06', '20:45'))).toBe(false);
  });

  it('Scenario: the 422s are the slot list’s — a closed date and a date past the window', async () => {
    await closureRow(prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    const closed = await problemOf(ask.offers(KO_MIN, mmt('2026-10-12', '10:00')));
    expect(closed).toMatchObject({ status: 422, code: 'date_closed' });
    const outside = await problemOf(ask.offers(KO_MIN, mmt('2026-10-20', '10:00')));
    expect(outside).toMatchObject({ status: 422, code: 'outside_window' });
  });

  it('Scenario: a barber who is not a candidate is never offered', async () => {
    await changes.eligibilityEnds(KO_MIN, HAIRCUT, '2026-10-05');
    expect(await ask.offers(KO_MIN, mmt('2026-10-06', '10:00'))).toBe(false);
  });
});
