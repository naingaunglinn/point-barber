import { type CalendarBookingDto, calendarBookingsSchema } from '@point/shared';
import type { Response } from 'supertest';

import { CALENDAR_NOW, type CalendarWorld, calendarWorld } from '../builders/calendar-scenario.js';
import { type FixturePerson, type SeededApp, seededApp } from './seeded.js';

// add-booking-calendar tasks 2.3 – 2.5 — the calendar scenario on the seeded application and the feed as a
// person calls it (one session each, kept for the file).

export interface CalendarHttp {
  readonly s: SeededApp;
  readonly world: CalendarWorld;
  /** `GET /api/v1/calendar/bookings?<query>` as the person. */
  feed(who: FixturePerson, query: string): Promise<Response>;
  /** The items of a 200 answer, checked against the shared schema. */
  items(who: FixturePerson, query: string): Promise<CalendarBookingDto[]>;
}

export async function calendarHttp(): Promise<CalendarHttp> {
  const s = await seededApp(CALENDAR_NOW);
  const world = await calendarWorld(s);
  const cookies = new Map<FixturePerson, string>();
  const cookieOf = async (who: FixturePerson): Promise<string> => {
    const known = cookies.get(who);
    if (known !== undefined) return known;
    const { cookie } = await s.signIn(who);
    cookies.set(who, cookie);
    return cookie;
  };
  const feed = async (who: FixturePerson, query: string) =>
    s.http.get(`/api/v1/calendar/bookings?${query}`).set('Cookie', await cookieOf(who));
  return {
    s,
    world,
    feed,
    async items(who, query) {
      const res = await feed(who, query);
      if (res.status !== 200)
        throw new Error(`feed answered ${res.status}: ${JSON.stringify(res.body)}`);
      return calendarBookingsSchema.parse(res.body).items;
    },
  };
}
