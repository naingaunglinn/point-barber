import { toMmtIsoMillis } from '@point/shared';
import type { Response } from 'supertest';

import { type ShiftRow, shiftsOf } from './schedule-shifts.js';
import type { FixturePerson, SeededApp } from './seeded.js';

// add-schedule-roster — what the single-day write tests share: the four routes as a person calls them
// (one session each, kept for the file), and the shifts of an employee on a date as the scenarios count them.

/** Monday 05/Oct/2026, 11:00 AM Myanmar Time — the clock of every roster scenario. */
export const ROSTER_NOW = new Date('2026-10-05T11:00:00+06:30');

export interface RosterHttp {
  create(who: FixturePerson, body: object): Promise<Response>;
  update(who: FixturePerson, id: string, body: object): Promise<Response>;
  archive(who: FixturePerson, id: string, body?: object): Promise<Response>;
  reset(who: FixturePerson, body: object): Promise<Response>;
}

export function rosterHttp(s: SeededApp): RosterHttp {
  const cookies = new Map<FixturePerson, string>();
  const cookieOf = async (who: FixturePerson): Promise<string> => {
    const known = cookies.get(who);
    if (known !== undefined) return known;
    const { cookie } = await s.signIn(who);
    cookies.set(who, cookie);
    return cookie;
  };
  return {
    create: async (who, body) =>
      s.http
        .post('/api/v1/schedule/shifts')
        .set('Cookie', await cookieOf(who))
        .send(body),
    update: async (who, id, body) =>
      s.http
        .patch(`/api/v1/schedule/shifts/${id}`)
        .set('Cookie', await cookieOf(who))
        .send(body),
    archive: async (who, id, body = {}) =>
      s.http
        .post(`/api/v1/schedule/shifts/${id}/archive`)
        .set('Cookie', await cookieOf(who))
        .send(body),
    reset: async (who, body) =>
      s.http
        .post('/api/v1/schedule/days/reset')
        .set('Cookie', await cookieOf(who))
        .send(body),
  };
}

/** The shifts of the employee dated `date`, archived ones included, by start. */
export async function dayOf(s: SeededApp, employeeId: string, date: string): Promise<ShiftRow[]> {
  return (await shiftsOf(s, employeeId)).filter((row) => row.date === date);
}

/** The `expected_updated_at` a client echoes for a stored shift: its `updated_at` to the millisecond. */
export const stampOf = (row: ShiftRow): string => toMmtIsoMillis(row.updated_at);
