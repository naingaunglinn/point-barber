import { BranchStatus, ServiceStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { PublicOptionsCache } from '../src/modules/booking/public/public-options-cache.js';
import { B1, B3, HAIRCUT, KO_AUNG, KO_MIN, MA_THIDA, NOW, SHAVE } from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-public-booking-modal tasks 5.1 · 5.3 (tests first) — P3.PUB.01 (design D4 · FE-BK-05 – 07 · API-PUB-02 ·
// owner PB1 – PB3 ★): the services, the barbers, home service and the four rules of the booking options, found by
// the branch code in any letter case. Monday 05/Oct/2026 10:00:00 AM MMT; the scenario rows are the seeded ones
// (Haircut 8,000 and Ko Aung's own 10,000, Hair colour with five cells), restored after each test that changes one.
const { HAIR_WASH, HAIR_COLOUR } = FIXTURE_IDS.services;

let s: SeededApp;
let prisma: PrismaService;
beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
});
afterAll(() => s.close());
// The options are cached for 60 seconds (design D4); the clock stands still, so every test starts empty.
beforeEach(() => s.app.get(PublicOptionsCache).clear([B1, B3]));

interface Options {
  branch: { code: string; name_en: string | null };
  home_available: boolean;
  transport_fee_amount: number | null;
  categories: { id: string }[];
  services: {
    id: string;
    pricing_mode: number;
    price_amount: number | null;
    duration_minutes: number | null;
    price_varies_by_barber: boolean;
    variants: { label_en: string | null; price_amount: number; duration_minutes: number }[];
  }[];
  barbers: { id: string; service_ids: string[]; home_service_ids: string[] }[];
  rules: Record<string, number>;
}
const read = async (query: string) => {
  const res = await s.raw.get(`/api/v1/public/booking/options?${query}`);
  return { res, body: res.body as Options };
};
const serviceOf = (body: Options, id: string) => body.services.find((row) => row.id === id);

describe('add-public-booking-modal · booking · Public booking endpoints find any ACTIVE branch by its code', () => {
  it('Scenario: A lower-case code from a QR poster — 200 with branch.code B3, and no-store', async () => {
    const { res, body } = await read('branch=b3');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(body.branch).toMatchObject({ code: 'B3', name_en: 'Point 3.0' });
  });

  it('Scenario: A branch hidden from the website is served; an inactive or unknown one is 404 not_found', async () => {
    await prisma.branches.update({ where: { id: B1 }, data: { is_public: false } });
    try {
      expect((await read('branch=B1')).res.status).toBe(200);
      await prisma.branches.update({ where: { id: B1 }, data: { status: BranchStatus.INACTIVE } });
      s.app.get(PublicOptionsCache).clear([B1]);
      const inactive = await read('branch=B1');
      expect([inactive.res.status, inactive.res.body.code]).toStrictEqual([404, 'not_found']);
    } finally {
      await prisma.branches.update({
        where: { id: B1 },
        data: { is_public: true, status: BranchStatus.ACTIVE },
      });
    }
    const unknown = await read('branch=B9');
    expect([unknown.res.status, unknown.res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('add-public-booking-modal · booking · The options list the services the modal can book', () => {
  it('Scenario: Point 3.0 at the shop — Haircut 8,000 / 30 min varying by barber, Shave 3,000, Hair wash 2,000, Hair colour with five cells', async () => {
    const { body } = await read('branch=B3&location_type=1');
    expect(serviceOf(body, HAIRCUT)).toMatchObject({
      price_amount: 8_000,
      duration_minutes: 30,
      price_varies_by_barber: true,
    });
    expect(serviceOf(body, SHAVE)).toMatchObject({
      price_amount: 3_000,
      duration_minutes: 15,
      price_varies_by_barber: false,
    });
    expect(serviceOf(body, HAIR_WASH)).toMatchObject({
      price_amount: 2_000,
      duration_minutes: 10,
      price_varies_by_barber: false,
    });
    const colour = serviceOf(body, HAIR_COLOUR);
    expect(colour).toMatchObject({ pricing_mode: 2, price_amount: null });
    expect(
      colour?.variants
        .map((cell) => [cell.label_en, cell.price_amount, cell.duration_minutes])
        .sort(),
    ).toStrictEqual(
      [
        ['Black · Short', 25_000, 90],
        ['Black · Medium', 30_000, 90],
        ['Black · Long', 35_000, 90],
        ['Brown · Short', 28_000, 90],
        ['Brown · Medium', 33_000, 90],
      ].sort(),
    );
    // A cell that is not sold is not listed.
    expect(colour?.variants.some((cell) => cell.label_en === 'Brown · Long')).toBe(false);
  });

  it('Scenario: Point 1.0 does not sell Hair colour — Haircut 6,000, Shave 3,000, Hair wash 2,000', async () => {
    const { body } = await read('branch=B1');
    expect(serviceOf(body, HAIR_COLOUR)).toBeUndefined();
    expect(serviceOf(body, HAIRCUT)?.price_amount).toBe(6_000);
    expect(serviceOf(body, SHAVE)?.price_amount).toBe(3_000);
    expect(serviceOf(body, HAIR_WASH)?.price_amount).toBe(2_000);
  });

  it('Scenario: A switched-off service — Shave is not listed', async () => {
    await prisma.services.update({
      where: { id: SHAVE },
      data: { status: ServiceStatus.INACTIVE },
    });
    try {
      expect(serviceOf((await read('branch=B3')).body, SHAVE)).toBeUndefined();
    } finally {
      await prisma.services.update({
        where: { id: SHAVE },
        data: { status: ServiceStatus.ACTIVE },
      });
    }
  });

  it('lists the categories that hold a listed service', async () => {
    const { body } = await read('branch=B3');
    expect(body.categories.length).toBeGreaterThan(0);
    expect(new Set(body.services.map((row) => row.id)).size).toBe(body.services.length);
  });
});

describe('add-public-booking-modal · booking · The options list the barbers who can work on a date of the window', () => {
  it('Scenario: The barbers of Point 3.0 — Ko Aung and Ko Min with the four services; Ma Thida is not listed', async () => {
    const { body } = await read('branch=B3');
    const ids = body.barbers.map((barber) => barber.id).sort();
    expect(ids).toStrictEqual([KO_AUNG, KO_MIN].sort());
    expect(ids).not.toContain(MA_THIDA);
    for (const barber of body.barbers) {
      expect(new Set(barber.service_ids)).toStrictEqual(
        new Set([HAIRCUT, SHAVE, HAIR_WASH, HAIR_COLOUR]),
      );
    }
  });

  it('Scenario: A public profile — specialty only for the barber whose public_profile is on; no phone, e-mail or user id', async () => {
    await prisma.employees.update({
      where: { id: KO_AUNG },
      data: { public_profile: true, public_specialty_mm: 'ဆံပင်ညှပ်', public_specialty_en: 'Cuts' },
    });
    try {
      const { body } = await read('branch=B3');
      const aung = body.barbers.find((barber) => barber.id === KO_AUNG);
      const min = body.barbers.find((barber) => barber.id === KO_MIN);
      expect(aung).toMatchObject({ public_specialty_en: 'Cuts' });
      expect(min).toMatchObject({
        photo_url: null,
        public_specialty_mm: null,
        public_specialty_en: null,
      });
      for (const barber of body.barbers) {
        for (const member of ['phone', 'email', 'user_id'])
          expect(barber).not.toHaveProperty(member);
      }
    } finally {
      await prisma.employees.update({
        where: { id: KO_AUNG },
        data: { public_profile: false, public_specialty_mm: null, public_specialty_en: null },
      });
    }
  });
});

describe('add-public-booking-modal · booking · The options tell whether home service is offered and its transport fee', () => {
  it('Scenario: No home service at the branch — home_available false and no fee at the shop', async () => {
    const { body } = await read('branch=B1&location_type=1');
    expect(body.home_available).toBe(false);
    expect(body.transport_fee_amount).toBeNull();
  });

  it('Scenario: Ko Aung cuts hair at home — home_available, the fee 6,000 and his home_service_ids', async () => {
    const rows = await prisma.employee_service_eligibilities.findMany({
      where: { employee_id: KO_AUNG, branch_id: B3, service_id: HAIRCUT, archived_at: null },
    });
    await prisma.employee_service_eligibilities.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data: { home_allowed: true },
    });
    const { cookie } = await s.signIn('E001');
    const put = await s.http
      .put('/api/v1/settings/home_service.transport_fee_amount')
      .set('Cookie', cookie)
      .send({ value: 6_000, branch_id: B3 });
    expect(put.status).toBe(200);
    try {
      const { body } = await read('branch=B3&location_type=2');
      expect(body.home_available).toBe(true);
      expect(body.transport_fee_amount).toBe(6_000);
      expect(serviceOf(body, HAIRCUT)?.price_amount).toBe(8_000);
      expect(body.barbers.find((barber) => barber.id === KO_AUNG)?.home_service_ids).toStrictEqual([
        HAIRCUT,
      ]);
      expect(body.barbers.find((barber) => barber.id === KO_MIN)?.home_service_ids).toStrictEqual(
        [],
      );
    } finally {
      await prisma.employee_service_eligibilities.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { home_allowed: rows[0]?.home_allowed ?? false },
      });
    }
  });
});

describe('add-public-booking-modal · booking · The options carry the four booking rules of the modal', () => {
  it('Scenario: Default settings — 15, 14, 120 and 5', async () => {
    const { body } = await read('branch=B3');
    expect(body.rules).toStrictEqual({
      slot_interval_minutes: 15,
      advance_window_days: 14,
      customer_change_cutoff_minutes: 120,
      max_services: 5,
    });
  });

  it('Scenario: A changed limit — max_services 3 after the setting and the cache are cleared', async () => {
    const { cookie } = await s.signIn('E001');
    const put = await s.http
      .put('/api/v1/settings/booking.public_max_services')
      .set('Cookie', cookie)
      .send({ value: 3 });
    expect(put.status).toBe(200);
    try {
      expect((await read('branch=B3')).body.rules.max_services).toBe(3);
    } finally {
      await s.http
        .put('/api/v1/settings/booking.public_max_services')
        .set('Cookie', cookie)
        .send({ value: 5 });
    }
  });
});
