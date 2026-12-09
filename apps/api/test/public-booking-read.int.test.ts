import { createHash } from 'node:crypto';

import { BookingCancelActor, BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CaptchaVerifier } from '../src/modules/booking/public/captcha-verifier.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import { NOW } from './builders/availability.js';
import { type BookingSpec, bookingAt, seedCancelReasons } from './builders/bookings.js';
import { T2, T3, T4, type BookingWorld, bookingWorld } from './helpers/booking-create.js';
import { FakeCaptcha } from './helpers/captcha.js';
import { storeSetting } from './helpers/settings.js';

// add-public-booking-modal tasks 7.1 · 7.2 (tests first) — P3.PUB.07: the booking behind a token is read with its public
// shape, an unknown token learns nothing, `can_change` and its deadline follow the cutoff setting, the cancel block names
// the reason used, the link answers for every status and age, and the route is counted even with the web server's key
// (P3-RULE-10 · D-BKG-11 · D-BKG-12 · D-BKG-16 · API-PUB-02 · owner PB-D · PB-F · PB-G · PB-I). BK-HLA = Ma Hla · B3 · Ko Min ·
// Shop · 05/Oct/2026 3:00 – 3:30 PM · Haircut 8,000 · token T2. Monday 05/Oct/2026, 10:00 AM MMT unless a scenario moves it.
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
const get = (token: string) => w.s.http.get(`/api/v1/public/bookings/${token}`);
const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** BK-HLA through the website create, with the clock at `now`. */
async function bkHla(now = NOW, phone = '09 4600 3344') {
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
    phone,
    expected_total_amount: 8_000,
  });
  expect(res.status).toBe(201);
  return res;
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

describe('add-public-booking-modal · booking · The booking behind a token is read with its public shape and an unknown token learns nothing', () => {
  it('Scenario: Ma Hla’s booking at 11:00 AM — branch, barber, service, price, total, start, no-store', async () => {
    await bkHla();
    w.s.clock?.set(at('11:00:00'));
    const res = await get(T2);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      branch: { code: 'B3' },
      employee: { name_en: 'Ko Min' },
      items: [{ service_name_en: 'Haircut', unit_price_amount: 8_000 }],
      total_amount: 8_000,
      starts_at: '2026-10-05T15:00:00+06:30',
      phone_masked: '09•••••344',
    });
  });

  it('Scenario: A malformed and an unknown token — 404 not_found, bodies identical apart from request_id, no instance', async () => {
    const short = await get('abc');
    const unknown = await get('Z'.repeat(43));
    expect([short.status, unknown.status]).toStrictEqual([404, 404]);
    const strip = (body: Record<string, unknown>) => ({ ...body, request_id: undefined });
    expect(strip(short.body)).toStrictEqual(strip(unknown.body));
    expect(short.body.code).toBe('not_found');
    expect(short.body).not.toHaveProperty('instance');
  });

  it('Scenario: The members of a public booking — none of the customer’s name or phone, no customer members', async () => {
    await bkHla();
    const res = await get(T2);
    const text = JSON.stringify(res.body);
    for (const secret of ['Ma Hla', '09 4600 3344', '+95946003344'])
      expect(text).not.toContain(secret);
    for (const member of ['customer', 'customer_name', 'phone', 'created_by', 'block_starts_at']) {
      expect(res.body).not.toHaveProperty(member);
    }
  });

  it('Scenario: A number from abroad — phone_masked is empty', async () => {
    await bkHla(NOW, '+66812345678');
    expect((await get(T2)).body.phone_masked).toBe('');
  });
});

describe('add-public-booking-modal · booking · The public booking says whether and until when it can be changed', () => {
  it('Scenario: Before the deadline — 12:59:59 PM: can_change, deadline 1:00 PM, three reasons with Other requiring a note', async () => {
    await bkHla();
    w.s.clock?.set(at('12:59:59'));
    const res = await get(T2);
    expect(res.body).toMatchObject({
      can_change: true,
      change_deadline_at: '2026-10-05T13:00:00+06:30',
    });
    expect(
      res.body.cancel_reasons.map((r: { name_en: string; requires_note: boolean }) => [
        r.name_en,
        r.requires_note,
      ]),
    ).toStrictEqual([
      ['Customer wants to change', false],
      ['Barber not available', false],
      ['Other', true],
    ]);
  });

  it('Scenario: At the deadline — 1:00:00 PM: can_change false and no cancel_reasons', async () => {
    await bkHla();
    w.s.clock?.set(at('13:00:00'));
    const res = await get(T2);
    expect(res.body.can_change).toBe(false);
    expect(res.body).not.toHaveProperty('cancel_reasons');
  });

  it('Scenario: Booked inside the cutoff — made at 1:30 PM for 3:00 PM, the 201 answer has can_change false', async () => {
    const res = await bkHla(at('13:30:00'));
    expect(res.body.can_change).toBe(false);
  });

  it('Scenario: Zero cutoff — BK-HLA read at 2:59 PM has can_change true', async () => {
    await bkHla();
    await storeSetting(w.s, 'booking.customer_change_cutoff_minutes', 0);
    w.s.clock?.set(at('14:59:00'));
    expect((await get(T2)).body.can_change).toBe(true);
  });

  it('Scenario: Not BOOKED — a STARTED booking has status 2, can_change false and no deadline', async () => {
    await stored(T3, { status: BookingStatus.STARTED });
    const res = await get(T3);
    expect(res.body).toMatchObject({ status: 2, can_change: false, change_deadline_at: null });
  });
});

describe('add-public-booking-modal · booking · The cancel block of a cancelled booking names the reason that was used', () => {
  it('Scenario: Cancelled by staff — actor 2 with "Barber not available" at 11:00 AM, no cancel_reasons', async () => {
    const reasons = await seedCancelReasons(w.prisma);
    await stored(T3, {
      status: BookingStatus.CANCELLED,
      cancel: {
        reason: reasons.BARBER,
        actor: BookingCancelActor.STAFF,
        by: 'E002',
        at: at('11:00:00'),
      },
    });
    const res = await get(T3);
    expect(res.body.status).toBe(0);
    expect(res.body.cancelled).toMatchObject({
      at: '2026-10-05T11:00:00+06:30',
      actor: 2,
      reason_name_en: 'Barber not available',
    });
    expect(res.body).not.toHaveProperty('cancel_reasons');
  });

  it('Scenario: A no-show — cancelled by the timer: actor 3 and "Customer no-show"', async () => {
    const reasons = await seedCancelReasons(w.prisma);
    await stored(T4, {
      status: BookingStatus.CANCELLED,
      cancel: { reason: reasons.NO_SHOW, actor: BookingCancelActor.SYSTEM },
    });
    const res = await get(T4);
    expect(res.body.cancelled).toMatchObject({ actor: 3, reason_name_en: 'Customer no-show' });
    expect(res.body).not.toHaveProperty('cancel_reasons');
  });
});

describe('add-public-booking-modal · booking · The link keeps answering whatever the booking’s status and age', () => {
  it('Scenario: An old, finished booking — COMPLETED on 01/Sep/2026 is 200 with status 3', async () => {
    await stored(T3, {
      status: BookingStatus.COMPLETED,
      startsAt: new Date('2026-09-01T15:00:00+06:30'),
    });
    const res = await get(T3);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(3);
  });
});

describe('add-public-booking-modal · booking · Public reads are limited per address', () => {
  it('Scenario: The token read is counted even with the web server’s key — the 61st is 429', async () => {
    for (let i = 0; i < 60; i += 1) {
      expect((await get('abc').set('X-Internal-Key', SSR_KEY)).status).toBe(404);
    }
    expect((await get('abc').set('X-Internal-Key', SSR_KEY)).status).toBe(429);
  });
});
