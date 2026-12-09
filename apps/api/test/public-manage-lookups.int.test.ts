import { createHash } from 'node:crypto';

import {
  BookingStatus,
  moneyFromWire,
  publicAvailabilityDatesSchema,
  publicAvailabilitySlotsSchema,
  toMmtIsoMillis,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CaptchaVerifier } from '../src/modules/booking/public/captcha-verifier.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import { NOW } from './builders/availability.js';
import { type BookingSpec, bookingAt } from './builders/bookings.js';
import { T2, T3, type BookingWorld, bookingWorld } from './helpers/booking-create.js';
import { FakeCaptcha } from './helpers/captcha.js';
import { storeSetting } from './helpers/settings.js';

// add-public-booking-manage tasks 2.1 · 2.3 (tests first — the cutoff is a date-boundary rule, CG-TEST-03) — P3.PUB.08 /
// 09: the link offers the reschedule dates and times of its booking with the booking left out, and refuses with 422
// `change_cutoff_passed` from `starts_at − cutoff` on (owner MG-A = A: the reads refuse too), after the state (409) and
// before the items cap (P3-RULE-06 · P3-RULE-09 · P3-RULE-10 · D-BKG-12 · owner #1 · API-PUB-02 · API-LIM-01). BK-HLA = Ma
// Hla · B3 · Ko Min · Shop · 05/Oct/2026 3:00 – 3:30 PM · Haircut 8,000 · token T2; BK-SU = Ma Su · Ko Aung · 2:00 – 2:30 PM.
// Monday 05/Oct/2026, 10:00 AM MMT unless a scenario moves the clock.
const { branches, employees, services } = FIXTURE_IDS;
const SSR_KEY = 's'.repeat(16);
const fake = new FakeCaptcha();
let w: BookingWorld;

beforeAll(async () => {
  w = await bookingWorld(undefined, { overrides: [{ provide: CaptchaVerifier, useValue: fake }] });
}, 120_000);
afterEach(async () => {
  w.s.app.get(RateLimiter).reset();
  await storeSetting(w.s, 'booking.customer_change_cutoff_minutes', 120);
  await w.reset();
});
afterAll(() => w.close());

const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);
const slots = (token: string, query = 'date=2026-10-05') =>
  w.s.http.get(`/api/v1/public/bookings/${token}/availability/slots?${query}`);
const dates = (token: string, query = '') =>
  w.s.http.get(`/api/v1/public/bookings/${token}/availability/dates?${query}`);
const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** BK-HLA through the website create, with the clock at `now`. */
async function bkHla(now = NOW) {
  w.s.clock?.set(now);
  const res = await w.s.http.post('/api/v1/public/bookings').send({
    captcha_token: 'cf-ok',
    manage_token: T2,
    branch: 'B3',
    location_type: 1,
    employee_id: employees.E005,
    starts_at: '2026-10-05T15:00:00+06:30',
    items: [{ service_id: services.HAIRCUT }],
    name: 'Ma Hla',
    phone: '09 4600 3344',
    expected_total_amount: 8_000,
  });
  expect(res.status).toBe(201);
  w.s.clock?.set(NOW);
}

/** BK-SU: Ma Su with Ko Aung, Haircut 10,000, 2:00 – 2:30 PM. */
function bkSu(): Promise<string> {
  return bookingAt(w.prisma, {
    branch: branches.B3,
    startsAt: at('14:00:00'),
    employee: 'E004',
    status: BookingStatus.BOOKED,
    items: [{ service: services.HAIRCUT, price: moneyFromWire(10_000), minutes: 30 }],
  });
}

/** A stored booking of another status read by `token` (the builder's own hash is replaced). */
async function stored(
  token: string,
  spec: Partial<BookingSpec> & { readonly status: BookingStatus },
): Promise<string> {
  const id = await bookingAt(w.prisma, {
    branch: branches.B3,
    startsAt: at('15:00:00'),
    employee: 'E005',
    channel: 1,
    items: [{ service: services.HAIRCUT, price: moneyFromWire(8_000), minutes: 30 }],
    ...spec,
  });
  await w.prisma.bookings.update({ where: { id }, data: { manage_token_hash: sha(token) } });
  return id;
}

const startsOf = (body: { slots: { starts_at: string }[] }) => body.slots.map((s) => s.starts_at);

describe('add-public-booking-manage · booking · The link offers the reschedule dates and times of its booking with the booking left out', () => {
  it('Scenario: Ma Hla’s own time is free for her — 3:00 PM with Ko Min, no block member, no-store', async () => {
    await bkHla();
    const res = await slots(T2);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = publicAvailabilitySlotsSchema.parse(res.body);
    const own = body.slots.find((slot) => slot.starts_at === '2026-10-05T15:00:00+06:30');
    expect(own?.employee_ids).toStrictEqual([employees.E005]);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('block_starts_at');
    expect(text).not.toContain('buffer_minutes');
  });

  it('Scenario: The date strip has no block member and shows 05/Oct as available', async () => {
    await bkHla();
    const res = await dates(T2);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = publicAvailabilityDatesSchema.parse(res.body);
    expect(body.dates[0]).toMatchObject({ date: '2026-10-05', state: 'available' });
    expect(JSON.stringify(res.body)).not.toContain('block_');
  });

  it('Scenario: Another barber — Ko Aung with BK-SU at 2:00 – 2:30 PM: 2:15 PM is not offered and 2:30 PM is', async () => {
    await bkHla();
    await bkSu();
    const res = await slots(T2, `date=2026-10-05&employee_id=${employees.E004}`);
    expect(res.status).toBe(200);
    const starts = startsOf(res.body);
    expect(starts).not.toContain('2026-10-05T14:15:00+06:30');
    expect(starts).toContain('2026-10-05T14:30:00+06:30');
  });

  it('Scenario: Only the kept haircut is timed at its snapshot length', async () => {
    await bkHla();
    const item = await w.prisma.booking_items.findFirstOrThrow({ select: { id: true } });
    const res = await slots(T2, `date=2026-10-06&keep=${item.id}`);
    expect([res.status, res.body.duration_minutes]).toStrictEqual([200, 30]);
  });

  it('Scenario: An item sent alone is timed by the quote — Shave 15 minutes', async () => {
    await bkHla();
    const res = await slots(T2, `date=2026-10-06&item=${services.SHAVE}`);
    expect([res.status, res.body.duration_minutes]).toStrictEqual([200, 15]);
  });
});

describe('add-public-booking-manage · booking · An unknown link learns nothing and the item lists have bounds', () => {
  it('Scenario: An unknown link — 43 × Z answers 404 not_found on both lookups, with no instance', async () => {
    const unknown = 'Z'.repeat(43);
    for (const res of [await dates(unknown), await slots(unknown)]) {
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
      expect(res.body).not.toHaveProperty('instance');
      expect(JSON.stringify(res.body)).not.toContain(unknown);
    }
  });

  it('Scenario: A malformed and an unknown token — bodies identical apart from request_id', async () => {
    const short = await slots('abc');
    const unknown = await slots('Z'.repeat(43));
    expect([short.status, unknown.status]).toStrictEqual([404, 404]);
    const strip = (body: Record<string, unknown>) => ({ ...body, request_id: undefined });
    expect(strip(short.body)).toStrictEqual(strip(unknown.body));
  });

  it('Scenario: Too many items — one keep and five item values answer 422 too_many_services', async () => {
    await bkHla();
    const item = await w.prisma.booking_items.findFirstOrThrow({ select: { id: true } });
    const five = Array.from({ length: 5 }, () => `item=${services.HAIRCUT}`).join('&');
    const res = await slots(T2, `date=2026-10-05&keep=${item.id}&${five}`);
    expect([res.status, res.body.code]).toStrictEqual([422, 'too_many_services']);
    const dateRes = await dates(T2, `keep=${item.id}&${five}`);
    expect([dateRes.status, dateRes.body.code]).toStrictEqual([422, 'too_many_services']);
  });

  it('Scenario: Five items are within the cap — keep plus four item values answer 200', async () => {
    await bkHla();
    const item = await w.prisma.booking_items.findFirstOrThrow({ select: { id: true } });
    const four = Array.from({ length: 4 }, () => `item=${services.HAIRCUT}`).join('&');
    expect((await slots(T2, `date=2026-10-05&keep=${item.id}&${four}`)).status).toBe(200);
  });

  it('Scenario: 101 item values answer 400 validation, before the cap', async () => {
    await bkHla();
    const many = Array.from({ length: 101 }, () => `item=${services.HAIRCUT}`).join('&');
    const res = await slots(T2, `date=2026-10-05&${many}`);
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });
});

describe('add-public-booking-manage · booking · Changes through the link stop at the cutoff, reads included (owner MG-A)', () => {
  it('Scenario: One second before — BK-HLA (3:00 PM) at 12:59:59 PM: slots and dates answer 200', async () => {
    await bkHla();
    w.s.clock?.set(at('12:59:59'));
    expect((await slots(T2)).status).toBe(200);
    expect((await dates(T2)).status).toBe(200);
  });

  it('Scenario: At the deadline — 1:00:00 PM and 1:00:01 PM answer 422 change_cutoff_passed, the booking unchanged', async () => {
    await bkHla();
    const before = await w.prisma.bookings.findFirstOrThrow({
      select: { id: true, updated_at: true, starts_at: true },
    });
    for (const time of ['13:00:00', '13:00:01']) {
      w.s.clock?.set(at(time));
      for (const res of [await slots(T2), await dates(T2)]) {
        expect([res.status, res.body.code]).toStrictEqual([422, 'change_cutoff_passed']);
      }
    }
    const after = await w.prisma.bookings.findUniqueOrThrow({
      where: { id: before.id },
      select: { updated_at: true, starts_at: true },
    });
    expect(after).toStrictEqual({ updated_at: before.updated_at, starts_at: before.starts_at });
  });

  it('Scenario: Another cutoff — 30 minutes: 2:29 PM answers 200 and 2:30 PM 422', async () => {
    await bkHla();
    await storeSetting(w.s, 'booking.customer_change_cutoff_minutes', 30);
    w.s.clock?.set(at('14:29:00'));
    expect((await slots(T2)).status).toBe(200);
    w.s.clock?.set(at('14:30:00'));
    expect((await slots(T2)).body.code).toBe('change_cutoff_passed');
  });

  it('Scenario: The state comes first — a STARTED booking past the cutoff answers 409 invalid_transition, not 422', async () => {
    await stored(T3, { status: BookingStatus.STARTED });
    w.s.clock?.set(at('14:00:00'));
    for (const res of [await slots(T3), await dates(T3)]) {
      expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
      expect(res.body.context).toMatchObject({ status: BookingStatus.STARTED });
    }
  });

  it('Scenario: The cutoff comes before the items cap — six items after the deadline answer 422 change_cutoff_passed', async () => {
    await bkHla();
    w.s.clock?.set(at('13:00:00'));
    const six = Array.from({ length: 6 }, () => `item=${services.HAIRCUT}`).join('&');
    expect((await slots(T2, `date=2026-10-05&${six}`)).body.code).toBe('change_cutoff_passed');
  });

  it('Scenario: Staff after the cutoff — Ma Hnin reschedules BK-HLA through P3.BKG.08 at 2:00 PM and gets 200', async () => {
    await bkHla();
    w.s.clock?.set(at('14:00:00'));
    const row = await w.prisma.bookings.findFirstOrThrow({
      select: { id: true, updated_at: true },
    });
    const { cookie } = await w.s.signIn('E002');
    const res = await w.s.http
      .post(`/api/v1/bookings/${row.id}/reschedule`)
      .set('Cookie', cookie)
      .send({
        starts_at: '2026-10-05T15:30:00+06:30',
        expected_updated_at: toMmtIsoMillis(row.updated_at),
      });
    expect(res.status).toBe(200);
    expect(res.body.starts_at).toBe('2026-10-05T15:30:00+06:30');
  });
});

describe('add-public-booking-manage · booking · The lookups are limited per address, the web server’s key included (owner PB-D)', () => {
  it('Scenario: 120 a minute on the availability bucket — the 121st is 429 rate_limited, with and without the SSR key', async () => {
    const unknown = 'Z'.repeat(43);
    for (let i = 0; i < 120; i += 1) {
      const res = await w.s.raw
        .get(`/api/v1/public/bookings/${unknown}/availability/dates`)
        .set('X-Internal-Key', SSR_KEY);
      expect(res.status).toBe(404);
    }
    const refused = await w.s.raw
      .get(`/api/v1/public/bookings/${unknown}/availability/slots?date=2026-10-05`)
      .set('X-Internal-Key', SSR_KEY);
    expect([refused.status, refused.body.code]).toStrictEqual([429, 'rate_limited']);
    const plain = await w.s.raw.get(`/api/v1/public/bookings/${unknown}/availability/dates`);
    expect(plain.status).toBe(429);
  });
});
