import { createHash } from 'node:crypto';

import { BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';

import { CaptchaVerifier } from '../../src/modules/booking/public/captcha-verifier.js';
import { RateLimiter } from '../../src/modules/platform/index.js';
import { NOW } from '../builders/availability.js';
import { type BookingSpec, bookingAt } from '../builders/bookings.js';
import { T2, type BookingWorld, bookingWorld } from './booking-create.js';
import { FakeCaptcha } from './captcha.js';
import { storeSetting } from './settings.js';

// add-public-booking-manage — the world of the manage-link scenarios (spec preamble · design D7): the create world of
// add-staff-booking with the bot check replaced by a fake, BK-HLA (Ma Hla · B3 · Ko Min · Shop · 05/Oct/2026 3:00 – 3:30 PM ·
// Haircut 8,000 · token T2, made through the website create), BK-SU (Ma Su · Ko Aung · 2:00 – 2:30 PM · Haircut 10,000) and
// the calls of P3.PUB.08 – 12. Clock: Monday 05/Oct/2026 10:00 AM MMT unless a scenario moves it. `reset` also clears the
// address counters and puts the cutoff setting back to 120.
const { branches, employees, services } = FIXTURE_IDS;

export const SSR_KEY = 's'.repeat(16);

/** An instant of Monday 05/Oct/2026 at `time` (`HH:MM:SS`), Myanmar time. */
export const at = (time: string): Date => new Date(`2026-10-05T${time}+06:30`);

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

export interface ManageWorld extends BookingWorld {
  /** The id of a booking made earlier by `bkHla`. */
  hla(): Promise<string>;
  /** BK-HLA through the website create with the clock at `now`; the clock goes back to 10:00 AM. */
  bkHla(now?: Date): Promise<string>;
  /** BK-SU: Ma Su with Ko Aung, Haircut 10,000, 2:00 – 2:30 PM. */
  bkSu(): Promise<string>;
  /** A stored booking of another status read by `token` (the builder's own hash is replaced). */
  stored(
    token: string,
    spec: Partial<BookingSpec> & { readonly status: BookingStatus },
  ): Promise<string>;
  /** Moves the clock to `time` of 05/Oct/2026. */
  clockAt(time: string): void;
  dates(token: string, query?: string): Promise<Response>;
  slots(token: string, query?: string): Promise<Response>;
  preview(token: string, body: object): Promise<Response>;
  reschedule(token: string, body: object): Promise<Response>;
  cancel(token: string, body: object): Promise<Response>;
  read(token: string): Promise<Response>;
  /** `PublicBooking.updated_at` as the page read it. */
  stamp(token: string): Promise<string>;
  /** The id of the first item of the only booking in the database. */
  itemIds(bookingId: string): Promise<string[]>;
  /** `booking.customer_change_cutoff_minutes` as the company setting. */
  setCutoff(minutes: number): Promise<void>;
  /** The id of a cancel reason by its English name. */
  reasonId(nameEn: string): Promise<string>;
}

export async function manageWorld(): Promise<ManageWorld> {
  const fake = new FakeCaptcha();
  const w = await bookingWorld(undefined, {
    overrides: [{ provide: CaptchaVerifier, useValue: fake }],
  });
  const base = `/api/v1/public/bookings`;
  let hlaId = '';
  const world: ManageWorld = {
    ...w,
    hla: () => Promise.resolve(hlaId),
    async bkHla(now = NOW) {
      w.s.clock?.set(now);
      const res = await w.s.http.post(base).send({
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
      if (res.status !== 201)
        throw new Error(`BK-HLA not made: ${res.status} ${JSON.stringify(res.body)}`);
      w.s.clock?.set(NOW);
      const row = await w.prisma.bookings.findFirstOrThrow({
        where: { manage_token_hash: sha(T2) },
      });
      hlaId = row.id;
      return hlaId;
    },
    bkSu: () =>
      bookingAt(w.prisma, {
        branch: branches.B3,
        startsAt: at('14:00:00'),
        employee: 'E004',
        status: BookingStatus.BOOKED,
        items: [{ service: services.HAIRCUT, price: moneyFromWire(10_000), minutes: 30 }],
      }),
    async stored(token, spec) {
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
    },
    clockAt: (time) => w.s.clock?.set(at(time)),
    dates: (token, query = '') => w.s.http.get(`${base}/${token}/availability/dates?${query}`),
    slots: (token, query = 'date=2026-10-05') =>
      w.s.http.get(`${base}/${token}/availability/slots?${query}`),
    preview: (token, body) => w.s.http.post(`${base}/${token}/reschedule/preview`).send(body),
    reschedule: (token, body) => w.s.http.post(`${base}/${token}/reschedule`).send(body),
    cancel: (token, body) => w.s.http.post(`${base}/${token}/cancel`).send(body),
    read: (token) => w.s.http.get(`${base}/${token}`),
    async stamp(token) {
      return String((await w.s.http.get(`${base}/${token}`)).body.updated_at);
    },
    async itemIds(bookingId) {
      const rows = await w.prisma.booking_items.findMany({
        where: { booking_id: bookingId },
        orderBy: { sort_order: 'asc' },
        select: { id: true },
      });
      return rows.map((row) => row.id);
    },
    async setCutoff(minutes) {
      await storeSetting(w.s, 'booking.customer_change_cutoff_minutes', minutes);
    },
    async reasonId(nameEn) {
      return (
        await w.prisma.booking_cancel_reasons.findFirstOrThrow({ where: { name_en: nameEn } })
      ).id;
    },
    async reset() {
      w.s.app.get(RateLimiter).reset();
      await storeSetting(w.s, 'booking.customer_change_cutoff_minutes', 120);
      await w.reset();
    },
  };
  return world;
}
