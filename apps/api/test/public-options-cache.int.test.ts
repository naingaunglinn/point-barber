import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { BookingOptionsCache } from '../src/modules/platform/index.js';
import { B3, NOW, SHAVE } from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { addPrice } from './helpers/prices.js';
import { FixedClock } from './helpers/test-app.js';

// add-public-booking-modal task 5.4 (tests first) — "The options are cached for 60 seconds per branch and location
// and cleared by revalidation" (API-PUB-03 · owner PB3 ★ · design D4): a price saved at 10:00:10 AM is seen from
// 10:01:01 AM, or from the next read after `BookingOptionsCache.clear([B3])` (#61's port, bound here).
const clock = new FixedClock(NOW);
let s: SeededApp;
let prisma: PrismaService;

beforeAll(async () => {
  s = await seededApp(clock);
  prisma = s.app.get(PrismaService);
}, 60_000);
afterAll(() => s.close());
beforeEach(() => {
  clock.set(NOW);
  s.app.get(BookingOptionsCache).clear([B3]);
});

const shavePrice = async (): Promise<number | null | undefined> => {
  const res = await s.raw.get('/api/v1/public/booking/options?branch=B3');
  const services = (res.body as { services: { id: string; price_amount: number | null }[] })
    .services;
  return services.find((row) => row.id === SHAVE)?.price_amount;
};

describe('add-public-booking-modal · booking · The options are cached for 60 seconds', () => {
  it('Scenario: A price saved meanwhile — 3,000 at 10:00:30 AM, 3,500 at 10:01:01 AM', async () => {
    expect(await shavePrice()).toBe(3_000);
    clock.set(new Date('2026-10-05T10:00:10+06:30'));
    await prisma.service_prices.updateMany({
      where: { branch_id: B3, service_id: SHAVE, employee_id: null, archived_at: null },
      data: { archived_at: new Date('2026-10-05T10:00:10+06:30') },
    });
    await addPrice(prisma, {
      service_id: SHAVE,
      amount: 3_500n,
      duration_minutes: 15,
      from: '2026-10-01',
    });
    clock.set(new Date('2026-10-05T10:00:30+06:30'));
    expect(await shavePrice()).toBe(3_000);
    clock.set(new Date('2026-10-05T10:01:01+06:30'));
    expect(await shavePrice()).toBe(3_500);
  });

  it('Scenario: Cleared by revalidation — the next read shows 3,500 at once', async () => {
    expect(await shavePrice()).toBe(3_500);
    await prisma.service_prices.updateMany({
      where: { branch_id: B3, service_id: SHAVE, employee_id: null, archived_at: null },
      data: { archived_at: new Date('2026-10-05T10:00:10+06:30') },
    });
    await addPrice(prisma, {
      service_id: SHAVE,
      amount: 3_600n,
      duration_minutes: 15,
      from: '2026-10-01',
    });
    clock.set(new Date('2026-10-05T10:00:15+06:30'));
    s.app.get(BookingOptionsCache).clear([B3]);
    clock.set(new Date('2026-10-05T10:00:20+06:30'));
    expect(await shavePrice()).toBe(3_600);
  });

  it('Scenario: Not cached by the browser — Cache-Control no-store', async () => {
    const res = await s.raw.get('/api/v1/public/booking/options?branch=B3');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
