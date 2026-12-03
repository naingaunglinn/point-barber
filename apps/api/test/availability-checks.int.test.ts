import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  B1,
  B3,
  KO_MIN,
  NOW,
  SHAVE,
  U_KYAW_ZIN,
  baseShifts,
  closureRow,
  mmt,
} from './builders/availability.js';
import { Changes } from './builders/availability-changes.js';
import { asker, iso, problemOf } from './helpers/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup task 4.1 — the checks of P2-RULE-10 steps 0 and 4 (design D3 steps 2 – 4 · reading 14):
// items, the advance window (the date-boundary rules, the midnight scenario at the injected clock) and the
// closures. Today is Monday 05/Oct/2026 10:00 AM MMT; Ko Min and Ko Aung work B3 9:00 AM – 9:00 PM.
const { HAIR_COLOUR } = FIXTURE_IDS.services;
const { BLACK_SHORT } = FIXTURE_IDS.hairColour.variants;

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
  s.clock?.set(NOW);
  await changes.revert();
});
afterAll(() => s.close());

const minOnly = { employee_ids: [KO_MIN] };

describe('items are checked as the quote checks them (before the window and the closures)', () => {
  it('Scenario: an option service without its option', async () => {
    const problem = await problemOf(ask.dates({ items: [{ service_id: HAIR_COLOUR }] }));
    expect(problem).toStrictEqual({
      status: 422,
      code: 'variant_required',
      errors: [{ field: 'item[0]', code: 'variant_required' }],
    });
  });

  it('Scenario: two failing items — Shave INACTIVE and Hair colour without a variant', async () => {
    await changes.serviceStatus(SHAVE, 0);
    const problem = await problemOf(
      ask.dates({ items: [{ service_id: SHAVE }, { service_id: HAIR_COLOUR }] }),
    );
    expect(problem.status).toBe(422);
    expect(problem.code).toBe('service_inactive');
    expect(problem.errors).toStrictEqual([
      { field: 'item[0]', code: 'service_inactive' },
      { field: 'item[1]', code: 'variant_required' },
    ]);
  });

  it('Scenario: not sold at the branch — Hair colour at B1', async () => {
    const problem = await problemOf(
      ask.slots('2026-10-06', {
        branch_id: B1,
        items: [{ service_id: HAIR_COLOUR, service_variant_id: BLACK_SHORT }],
        employee_ids: [U_KYAW_ZIN],
      }),
    );
    expect(problem.status).toBe(422);
    expect(problem.code).toBe('not_sold_here');
    expect(problem.errors[0]?.field).toBe('item[0]');
  });

  it('Scenario: items before the window — variant_required, not outside_window', async () => {
    const problem = await problemOf(
      ask.dates({ items: [{ service_id: HAIR_COLOUR }], to: '2026-10-20' }),
    );
    expect(problem.code).toBe('variant_required');
  });

  it('Scenario: an unknown service is not sold here', async () => {
    const problem = await problemOf(
      ask.dates({ items: [{ service_id: '00000000-0000-4000-8000-000000000000' }] }),
    );
    expect(problem.code).toBe('not_sold_here');
  });

  it('Scenario: items before the closure of the date', async () => {
    await closureRow(s.prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    const problem = await problemOf(
      ask.slots('2026-10-12', { items: [{ service_id: HAIR_COLOUR }] }),
    );
    expect(problem.code).toBe('variant_required');
  });
});

describe('the advance window (D-BKG-06 · D-PLT-15)', () => {
  it('Scenario: the default strip has 15 dates', async () => {
    const strip = await ask.dates(minOnly);
    expect(strip.window).toStrictEqual({ from: '2026-10-05', to: '2026-10-19' });
    expect(strip.days).toHaveLength(15);
    expect(strip.days[0]?.date).toBe('2026-10-05');
    expect(strip.days.at(-1)?.date).toBe('2026-10-19');
  });

  it('Scenario: the last date and one day past it', async () => {
    expect((await ask.dates({ ...minOnly, to: '2026-10-19' })).days).toHaveLength(15);
    const past = await problemOf(ask.dates({ ...minOnly, to: '2026-10-20' }));
    expect(past).toMatchObject({ status: 422, code: 'outside_window' });
    const before = await problemOf(ask.dates({ ...minOnly, from: '2026-10-04' }));
    expect(before).toMatchObject({ status: 422, code: 'outside_window' });
  });

  it('Scenario: the slots of the last date and the next one', async () => {
    expect((await ask.slots('2026-10-19', minOnly)).starts).toHaveLength(47);
    const past = await problemOf(ask.slots('2026-10-20', minOnly));
    expect(past).toMatchObject({ status: 422, code: 'outside_window' });
  });

  it('Scenario: a shorter window — advance_window_days 7', async () => {
    await changes.setting('booking.advance_window_days', 7);
    const strip = await ask.dates(minOnly);
    expect(strip.window.to).toBe('2026-10-12');
    expect(strip.days).toHaveLength(8);
  });

  it('Scenario: midnight — 2026-10-20 opens at 00:00 MMT of 06/Oct, not at UTC midnight', async () => {
    s.clock?.set(mmt('2026-10-05', '23:59'));
    expect(await problemOf(ask.slots('2026-10-20', minOnly))).toMatchObject({
      status: 422,
      code: 'outside_window',
    });
    s.clock?.set(new Date('2026-10-06T00:00:00+06:30'));
    expect((await ask.slots('2026-10-20', minOnly)).starts).toHaveLength(47);
    expect(await problemOf(ask.slots('2026-10-05', minOnly))).toMatchObject({
      status: 422,
      code: 'outside_window',
    });
  });

  it('Scenario: 17:30 UTC on 05/Oct is already 06/Oct in Myanmar', async () => {
    s.clock?.set(new Date('2026-10-05T17:30:00Z'));
    expect(await problemOf(ask.slots('2026-10-05', minOnly))).toMatchObject({
      code: 'outside_window',
    });
    expect((await ask.dates(minOnly)).window).toStrictEqual({
      from: '2026-10-06',
      to: '2026-10-20',
    });
  });

  it('Scenario: the window is checked before the closure of the date', async () => {
    await closureRow(s.prisma, { branch: B3, start: '2026-10-20', end: '2026-10-20' });
    expect(await problemOf(ask.slots('2026-10-20', minOnly))).toMatchObject({
      code: 'outside_window',
    });
  });
});

describe('closures (D-WEB-04 · Part 2 §16 #2)', () => {
  it('Scenario: two closed days on the strip, with their notices', async () => {
    await closureRow(s.prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    const strip = await ask.dates(minOnly);
    const byDate = new Map(strip.days.map((day) => [day.date, day]));
    for (const date of ['2026-10-12', '2026-10-13']) {
      expect(byDate.get(date)).toMatchObject({
        state: 'closed',
        first_slot_at: null,
        closure: { notice_mm: 'ပိတ်ရက် (စမ်းသပ်)', notice_en: 'Closed (test)' },
      });
    }
    expect(byDate.get('2026-10-11')?.state).toBe('available');
    expect(byDate.get('2026-10-14')?.state).toBe('available');
  });

  it('Scenario: the slots of a closed day answer date_closed', async () => {
    await closureRow(s.prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    expect(await problemOf(ask.slots('2026-10-12', minOnly))).toMatchObject({
      status: 422,
      code: 'date_closed',
    });
  });

  it('Scenario: an archived closure does not close the date', async () => {
    await closureRow(s.prisma, {
      branch: B3,
      start: '2026-10-12',
      end: '2026-10-13',
      archived: true,
    });
    expect((await ask.slots('2026-10-12', minOnly)).starts).toHaveLength(47);
    const strip = await ask.dates(minOnly);
    expect(strip.days.find((day) => day.date === '2026-10-12')?.state).toBe('available');
  });

  it('Scenario: a closure of another branch does not close B3', async () => {
    await closureRow(s.prisma, { branch: B1, start: '2026-10-12', end: '2026-10-13' });
    expect((await ask.slots('2026-10-12', minOnly)).starts).toHaveLength(47);
  });

  it('Scenario: a closed date is skipped by the next free time', async () => {
    await closureRow(s.prisma, { branch: B3, start: '2026-10-05', end: '2026-10-06' });
    const [item] = await ask.next(minOnly);
    expect(iso(item?.next_available_at ?? null)).toBe('2026-10-07T09:00:00+06:30');
  });
});
