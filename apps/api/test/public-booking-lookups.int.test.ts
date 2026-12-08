import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  B3,
  HAIRCUT,
  HAIR_WASH,
  KO_AUNG,
  KO_MIN,
  NOW,
  SHAVE,
  baseShifts,
  closureRow,
} from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-public-booking-modal tasks 5.5 · 5.6 (tests first) — P3.PUB.02 – 05 (design D5 · P2-RULE-10 · D-BKG-23 ·
// API-PUB-02 · P3-RULE-05): the public lookups on #33's `Availability` and the public quote, clock Monday 05/Oct/2026
// 10:00:00 AM MMT, base shifts of spec-fixtures §10.2, B3 closed 12 – 13/Oct.
const { HAIR_COLOUR } = FIXTURE_IDS.services;
const BLOCK_MEMBERS = ['block_starts_at', 'block_ends_at', 'block_minutes', 'buffer_minutes'];

let s: SeededApp;
beforeAll(async () => {
  s = await seededApp(NOW);
  const prisma = s.app.get(PrismaService);
  await baseShifts(prisma);
  await closureRow(prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
}, 60_000);
afterAll(() => s.close());

const lookup = (route: string, query: string) =>
  s.raw.get(`/api/v1/public/booking/availability/${route}?branch=B3&${query}`);
const item = `item=${HAIRCUT}`;

describe('add-public-booking-modal · booking · The public lookups are the one availability function without block fields', () => {
  it('Scenario: The first free time today — 10:15 AM for both barbers, no block member, no-store', async () => {
    const res = await lookup('slots', `${item}&date=2026-10-05`);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as { slots: { starts_at: string; employee_ids: string[] }[] };
    expect(body.slots[0]?.starts_at).toBe('2026-10-05T10:15:00+06:30');
    expect(new Set(body.slots[0]?.employee_ids)).toStrictEqual(new Set([KO_AUNG, KO_MIN]));
    for (const member of BLOCK_MEMBERS) expect(JSON.stringify(res.body)).not.toContain(member);
  });

  it('Scenario: One barber asked for — only his starts', async () => {
    const res = await lookup('slots', `${item}&date=2026-10-06&employee_id=${KO_MIN}`);
    expect(res.status).toBe(200);
    for (const slot of (res.body as { slots: { employee_ids: string[] }[] }).slots) {
      expect(slot.employee_ids).toStrictEqual([KO_MIN]);
    }
  });

  it('Scenario: The date strip shows the closure and no block member', async () => {
    const res = await lookup('dates', item);
    expect(res.status).toBe(200);
    const body = res.body as {
      window: { from: string; to: string };
      dates: { date: string; state: string; closure_notice_en: string | null }[];
    };
    expect(body.window).toStrictEqual({ from: '2026-10-05', to: '2026-10-19' });
    expect(body.dates.find((day) => day.date === '2026-10-12')).toMatchObject({
      state: 'closed',
      closure_notice_en: 'Closed (test)',
    });
    expect(body.dates.find((day) => day.date === '2026-10-06')?.state).toBe('available');
    for (const member of BLOCK_MEMBERS) expect(JSON.stringify(res.body)).not.toContain(member);
  });

  it('Scenario: Each barber’s next free time', async () => {
    const res = await lookup('next', `${item}&employee_id=${KO_AUNG}&employee_id=${KO_MIN}`);
    expect(res.status).toBe(200);
    expect(
      (res.body as { items: { employee_id: string }[] }).items.map((row) => row.employee_id),
    ).toStrictEqual([KO_AUNG, KO_MIN]);
  });

  it('Scenario: A closed date is 422 date_closed and a date outside the window is 422 outside_window', async () => {
    const closed = await lookup('slots', `${item}&date=2026-10-12`);
    expect([closed.status, closed.body.code]).toStrictEqual([422, 'date_closed']);
    const outside = await lookup('slots', `${item}&date=2026-10-20`);
    expect([outside.status, outside.body.code]).toStrictEqual([422, 'outside_window']);
  });

  it('Scenario: Six services — 422 too_many_services; 101 employee_id values — 400 validation', async () => {
    const six = [HAIRCUT, SHAVE, HAIR_WASH, HAIRCUT, SHAVE, HAIR_WASH].map((id) => `item=${id}`);
    for (const route of ['dates', 'slots', 'next']) {
      const res = await lookup(route, `${six.join('&')}&date=2026-10-06`);
      expect([res.status, res.body.code]).toStrictEqual([422, 'too_many_services']);
    }
    const ids = Array.from({ length: 101 }, () => `employee_id=${randomUUID()}`).join('&');
    const many = await lookup('next', `${item}&${ids}`);
    expect([many.status, many.body.code]).toStrictEqual([400, 'validation']);
  });

  it('Scenario: An unknown branch — 404 not_found', async () => {
    const res = await s.raw.get(
      `/api/v1/public/booking/availability/dates?branch=B9&${item}`,
    );
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('add-public-booking-modal · booking · The public quote prices the review step with the barber’s price and the transport fee', () => {
  const quote = (body: object) => s.raw.post('/api/v1/public/booking/quote').send(body);
  const base = { branch: 'b3', location_type: 1, date: '2026-10-05' };

  it('Scenario: Ko Aung’s own Haircut price — 10,000', async () => {
    const res = await quote({ ...base, employee_id: KO_AUNG, items: [{ service_id: HAIRCUT }] });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({ complete: true, total_amount: 10_000 });
  });

  it('Scenario: No barber chosen — the branch price 8,000', async () => {
    const res = await quote({ ...base, items: [{ service_id: HAIRCUT }] });
    expect(res.body).toMatchObject({ complete: true, total_amount: 8_000, duration_minutes: 30 });
  });

  it('Scenario: Ko Min with Haircut and Shave — 11,000 (8,000 + 3,000) in 45 minutes', async () => {
    const res = await quote({
      ...base,
      employee_id: KO_MIN,
      items: [{ service_id: HAIRCUT }, { service_id: SHAVE }],
    });
    expect(res.body).toMatchObject({ total_amount: 11_000, duration_minutes: 45 });
  });

  it('Scenario: At home — 8,000 + 6,000 = 14,000', async () => {
    const { cookie } = await s.signIn('E001');
    const put = await s.http
      .put('/api/v1/settings/home_service.transport_fee_amount')
      .set('Cookie', cookie)
      .send({ value: 6_000, branch_id: B3 });
    expect(put.status).toBe(200);
    const res = await quote({ ...base, location_type: 2, items: [{ service_id: HAIRCUT }] });
    expect(res.body).toMatchObject({ transport_fee_amount: 6_000, total_amount: 14_000 });
  });

  it('Scenario: Hair colour without a variant is not sold — variant_required, complete false', async () => {
    const res = await quote({ ...base, items: [{ service_id: HAIR_COLOUR }] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ complete: false });
    expect((res.body as { items: unknown[] }).items[0]).toMatchObject({
      sold: false,
      reason: 'variant_required',
    });
  });

  it('Scenario: Six items — 422 too_many_services', async () => {
    const res = await quote({
      ...base,
      items: Array.from({ length: 6 }, () => ({ service_id: SHAVE })),
    });
    expect([res.status, res.body.code]).toStrictEqual([422, 'too_many_services']);
  });
});
