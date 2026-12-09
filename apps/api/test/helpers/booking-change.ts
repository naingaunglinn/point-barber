import { toMmtIsoMillis } from '@point/shared';
import type { Response } from 'supertest';

import {
  E,
  KO_PHYO_PHONE,
  S,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  who,
} from './booking-create.js';
import type { FixturePerson } from './seeded.js';

// add-booking-reschedule-cancel — the world of the reschedule scenarios (spec preamble): the create world of
// add-staff-booking plus BK-SU (Ma Su · Ko Aung · Shop · 05/Oct 2:00 PM · Haircut 10,000) and BK-PHYO (Ko Phyo ·
// Ko Min · Shop · 05/Oct 4:00 PM · Haircut 8,000 + Shave 3,000), both made through `POST /v1/bookings` by Ma Hnin.
// Clock: Monday 05/Oct/2026 10:00 AM MMT.

export { E, S, who };

export interface ChangeWorld extends BookingWorld {
  /** BK-SU's id after `su()` / BK-PHYO's after `phyo()`. */
  su(): Promise<string>;
  phyo(): Promise<string>;
  /** The ids of a booking's items in `sort_order`. */
  itemIds(id: string): Promise<string[]>;
  /** `updated_at` of a booking as `expected_updated_at` takes it. */
  stamp(id: string): Promise<string>;
  /** A request as the person: the path is below `/api`. */
  postAs(person: FixturePerson, path: string, body: object): Promise<Response>;
  getAs(person: FixturePerson, path: string): Promise<Response>;
  /** `POST /v1/bookings/:id/reschedule/preview` with the booking's current `expected_updated_at`. */
  preview(person: FixturePerson, id: string, change: Record<string, unknown>): Promise<Response>;
  /** `POST /v1/bookings/:id/reschedule` with the booking's current `expected_updated_at` (a `change` member overrides it). */
  reschedule(person: FixturePerson, id: string, change: Record<string, unknown>): Promise<Response>;
}

export async function changeWorld(): Promise<ChangeWorld> {
  const w = await bookingWorld();
  const cookies = new Map<FixturePerson, string>();
  const cookie = async (person: FixturePerson): Promise<string> => {
    const known = cookies.get(person);
    if (known !== undefined) return known;
    const { cookie: fresh } = await w.s.signIn(person);
    cookies.set(person, fresh);
    return fresh;
  };
  const make = async (payload: Record<string, unknown>): Promise<string> => {
    const res = await w.book(who.hnin, payload);
    if (res.status !== 201)
      throw new Error(`booking not made: ${res.status} ${JSON.stringify(res.body)}`);
    return String((res.body as { id: string }).id);
  };
  const stamp = async (id: string): Promise<string> => {
    const row = await w.prisma.bookings.findUniqueOrThrow({
      where: { id },
      select: { updated_at: true },
    });
    return toMmtIsoMillis(row.updated_at);
  };
  const postAs: ChangeWorld['postAs'] = async (person, path, body) =>
    w.s.http
      .post(`/api${path}`)
      .set('Cookie', await cookie(person))
      .send(body);
  return {
    ...w,
    su: () => make(bookingBody({ starts_at: '2026-10-05T14:00:00+06:30' })),
    phyo: () =>
      make(
        bookingBody({
          booked_employee_id: E.E005,
          items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
          starts_at: '2026-10-05T16:00:00+06:30',
          phone: KO_PHYO_PHONE,
          customer_name: 'Ko Phyo',
        }),
      ),
    stamp,
    itemIds: async (id) =>
      (
        await w.prisma.booking_items.findMany({
          where: { booking_id: id },
          orderBy: { sort_order: 'asc' },
          select: { id: true },
        })
      ).map((row) => row.id),
    postAs,
    getAs: async (person, path) => w.s.http.get(`/api${path}`).set('Cookie', await cookie(person)),
    preview: async (person, id, change) =>
      postAs(person, `/v1/bookings/${id}/reschedule/preview`, {
        starts_at: '2026-10-05T15:00:00+06:30',
        expected_updated_at: await stamp(id),
        ...change,
      }),
    reschedule: async (person, id, change) =>
      postAs(person, `/v1/bookings/${id}/reschedule`, {
        starts_at: '2026-10-05T15:00:00+06:30',
        expected_updated_at: await stamp(id),
        ...change,
      }),
  };
}
