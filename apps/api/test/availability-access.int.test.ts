import { randomUUID } from 'node:crypto';

import {
  availabilityDatesSchema,
  availabilityNextSchema,
  availabilitySlotsSchema,
} from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { B1, B3, HAIRCUT, KO_AUNG, KO_MIN, NOW, baseShifts } from './builders/availability.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup tasks 4.8 · 4.9 (tests first) — "Availability lookups are open to staff with the
// branch in read scope" (P2.AVL.01 – 03 · P2-RULE-11 · API-PERM-03 · CG-TEST-05), `Cache-Control: no-store`
// (P2-RULE-10 step 6), and the response shapes (API-DATA-03), clock Monday 05/Oct/2026 10:00:00 AM MMT.
let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(NOW);
  await baseShifts(s.app.get(PrismaService));
});
afterAll(() => s.close());

const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const get = async (who: FixturePerson | null, route: string, query: string) => {
  const request = s.http.get(`/api/v1/availability/${route}?${query}`);
  return who === null ? request : request.set('Cookie', await cookieOf(who));
};
const base = (branch: string = B3) => `branch_id=${branch}&item=${HAIRCUT}`;

describe('access — any staff member with the branch in read scope, no code', () => {
  it('Scenario: a barber without any code — Ko Aung asks for the slots of Haircut for Ko Min', async () => {
    const res = await get('E004', 'slots', `${base()}&employee_id=${KO_MIN}&date=2026-10-06`);
    expect(res.status).toBe(200);
  });

  it('Scenario: a branch outside the read scope — Ko Htet (B1) asks for the B3 strip: 404 not_found, the unknown id’s body', async () => {
    const outside = await get('E006', 'dates', base(B3));
    const unknown = await get('E006', 'dates', base(randomUUID()));
    expect(outside.status).toBe(404);
    expect(outside.body).toMatchObject({ status: 404, code: 'not_found' });
    expect(unknown.status).toBe(404);
    const strip = ({ request_id: _id, instance: _at, ...rest }: Record<string, unknown>) => rest;
    expect(strip(outside.body as Record<string, unknown>)).toStrictEqual(
      strip(unknown.body as Record<string, unknown>),
    );
  });

  it('Scenario: an unknown branch id is 404 not_found for a company-scope caller too, with the same body on all three routes', async () => {
    const unknown = randomUUID();
    const strip = ({ request_id: _id, instance: _at, ...rest }: Record<string, unknown>) => rest;
    const outside = await get('E006', 'dates', base(B3));
    for (const [route, query] of [
      ['dates', base(unknown)],
      ['slots', `${base(unknown)}&date=2026-10-06`],
      ['next', base(unknown)],
    ] as const) {
      const res = await get('E001', route, query);
      expect(res.status).toBe(404);
      expect(strip(res.body as Record<string, unknown>)).toStrictEqual(
        strip(outside.body as Record<string, unknown>),
      );
    }
  });

  it('Scenario: the other two lookups answer 404 for the same branch', async () => {
    const slots = await get('E006', 'slots', `${base(B3)}&date=2026-10-06`);
    const next = await get('E006', 'next', base(B3));
    expect([slots.status, next.status]).toStrictEqual([404, 404]);
  });

  it('Scenario: no session — 401 unauthenticated on the three lookups', async () => {
    for (const [route, query] of [
      ['dates', base()],
      ['slots', `${base()}&date=2026-10-06`],
      ['next', base()],
    ] as const) {
      const res = await get(null, route, query);
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: 'unauthenticated' });
    }
  });

  it('Scenario: U Kyaw Zin (company scope) reads B1 — 200', async () => {
    const res = await get('E001', 'dates', base(B1));
    expect(res.status).toBe(200);
  });

  it('Scenario: Ko Htet reads his own branch B1 — 200', async () => {
    const res = await get('E006', 'dates', base(B1));
    expect(res.status).toBe(200);
  });

  it('Scenario: Cache-Control no-store on the three 200s', async () => {
    for (const [route, query] of [
      ['dates', base()],
      ['slots', `${base()}&date=2026-10-06`],
      ['next', base()],
    ] as const) {
      const res = await get('E004', route, query);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });
});

describe('query validation and the function’s 422s over HTTP', () => {
  it('Scenario: no item and a malformed item are 400 validation', async () => {
    const none = await get('E004', 'dates', `branch_id=${B3}`);
    const bad = await get('E004', 'dates', `branch_id=${B3}&item=haircut`);
    expect([none.status, bad.status]).toStrictEqual([400, 400]);
    expect(none.body).toMatchObject({ code: 'validation' });
  });

  it('Scenario: from after to is refused on `to`', async () => {
    const res = await get('E004', 'dates', `${base()}&from=2026-10-09&to=2026-10-08`);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('"to"');
  });

  it('Scenario: a date past the window is 422 outside_window', async () => {
    const res = await get('E004', 'slots', `${base()}&date=2026-10-20`);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'outside_window' });
  });
});

describe('response shapes (API-DATA-03)', () => {
  it('Scenario: the slots of Haircut for Ko Min on 06/Oct — 47 starts, the first with its block', async () => {
    const res = await get('E004', 'slots', `${base()}&employee_id=${KO_MIN}&date=2026-10-06`);
    const body = availabilitySlotsSchema.parse(res.body);
    expect(body).toMatchObject({
      date: '2026-10-06',
      slot_interval_minutes: 15,
      block_minutes: 30,
      duration_minutes: 30,
      no_eligible_employee: false,
      next_available_at: null,
    });
    expect(body.slots).toHaveLength(47);
    expect(body.slots[0]).toStrictEqual({
      starts_at: '2026-10-06T09:00:00+06:30',
      ends_at: '2026-10-06T09:30:00+06:30',
      block_starts_at: '2026-10-06T09:00:00+06:30',
      block_ends_at: '2026-10-06T09:30:00+06:30',
      employee_ids: [KO_MIN],
    });
    expect(body.slots.at(-1)?.starts_at).toBe('2026-10-06T20:30:00+06:30');
  });

  it('Scenario: the strip of one barber — 15 dates, the first free start of today and tomorrow', async () => {
    const res = await get('E002', 'dates', `${base()}&employee_id=${KO_MIN}`);
    const body = availabilityDatesSchema.parse(res.body);
    expect(body.branch_id).toBe(B3);
    expect(body.no_eligible_employee).toBe(false);
    expect(body.window).toStrictEqual({ from: '2026-10-05', to: '2026-10-19' });
    expect(body.dates).toHaveLength(15);
    expect(body.dates[0]).toStrictEqual({
      date: '2026-10-05',
      state: 'available',
      first_slot_at: '2026-10-05T10:15:00+06:30',
      closure_notice_mm: null,
      closure_notice_en: null,
    });
    expect(body.dates[1]?.first_slot_at).toBe('2026-10-06T09:00:00+06:30');
    expect(body.next_available_at).toBe('2026-10-05T10:15:00+06:30');
  });

  it('Scenario: part of the window — three dates, the window unchanged', async () => {
    const res = await get('E004', 'dates', `${base()}&from=2026-10-10&to=2026-10-12`);
    const body = availabilityDatesSchema.parse(res.body);
    expect(body.dates.map((day) => day.date)).toStrictEqual([
      '2026-10-10',
      '2026-10-11',
      '2026-10-12',
    ]);
    expect(body.window).toStrictEqual({ from: '2026-10-05', to: '2026-10-19' });
  });

  it('Scenario: next — one item per barber, repeatable employee_id, null for a barber who is never a candidate', async () => {
    const all = availabilityNextSchema.parse((await get('E004', 'next', base())).body);
    expect(all.items.map((item) => item.employee_id).sort()).toStrictEqual(
      [KO_AUNG, KO_MIN].sort(),
    );
    expect(all.items.every((item) => item.next_available_at === '2026-10-05T10:15:00+06:30')).toBe(
      true,
    );
    const stranger = randomUUID();
    const some = availabilityNextSchema.parse(
      (await get('E004', 'next', `${base()}&employee_id=${KO_MIN}&employee_id=${stranger}`)).body,
    );
    expect(some.items).toStrictEqual([
      { employee_id: KO_MIN, next_available_at: '2026-10-05T10:15:00+06:30' },
      { employee_id: stranger, next_available_at: null },
    ]);
  });

  it('Scenario: an item with a variant key is read as service:variant', async () => {
    const res = await get(
      'E004',
      'slots',
      `branch_id=${B3}&item=${HAIRCUT}:${randomUUID()}&date=2026-10-06`,
    );
    // Haircut has no options: the variant is ignored and the request still answers.
    expect(res.status).toBe(200);
  });
});
