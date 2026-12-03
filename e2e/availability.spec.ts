import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { meClock, readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import { PEOPLE, type Session, apiAs, sessionOf } from './helpers/walkin.js';

// add-availability-lookup group 5 (5.1 · 5.2) — the three staff lookups P2.AVL.01 – 03 through Caddy
// (CG-TEST-06 · API-PERM-03 · P2-RULE-10 step 0). The stack runs on the real clock, so no time of day is asserted:
// "today" is the Myanmar date of `/me` → `system.server_time` (D-PLT-15). Ma Hnin saves a weekly pattern for
// Ko Min (P2.PAT.02 of add-schedule-patterns) with B3 9:00 AM – 9:00 PM on every day from tomorrow, which
// generates his shifts at once; Ko Aung (a barber with no code) calls the lookups; Ko Htet (B1) cannot read B3.
// Code requests in this file: 3 (Ma Hnin, Ko Aung, Ko Htet), verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const HTET = 'htet@point.test';
// The fixture ids of docs/plan/spec-fixtures.md (@point/shared/testing cannot be loaded by Playwright — helpers/json.ts).
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const HAIRCUT = '0199a3f2-0000-7000-8005-000000000001';
const HAIR_COLOUR = '0199a3f2-0000-7000-8005-000000000004';

let hninApi: APIRequestContext;
let aungApi: APIRequestContext;
let htetApi: APIRequestContext;
let today: string;
let tomorrow: string;

const strip = z.object({
  window: z.object({ from: z.string(), to: z.string() }),
  dates: z.array(z.object({ date: z.string(), state: z.enum(['available', 'full', 'closed']) })),
});
const slots = z.object({
  date: z.string(),
  slots: z.array(
    z.object({ starts_at: z.string(), ends_at: z.string(), employee_ids: z.array(z.string()) }),
  ),
});
const next = z.object({
  items: z.array(z.object({ employee_id: z.string(), next_available_at: z.string().nullable() })),
});
const problem = z.object({ code: z.string() });

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  const sessions: Session[] = [
    await sessionOf(playwright, PEOPLE.hnin),
    await sessionOf(playwright, PEOPLE.aung),
    await sessionOf(playwright, HTET),
  ];
  const [hnin, aung, htet] = sessions;
  if (hnin === undefined || aung === undefined || htet === undefined) throw new Error('no session');
  hninApi = await apiAs(playwright, hnin);
  aungApi = await apiAs(playwright, aung);
  htetApi = await apiAs(playwright, htet);
  const me = await readJson(meClock, await aungApi.get('/api/v1/me'));
  // server_time is written in +06:30, so its date part is the Myanmar calendar date (D-PLT-15).
  today = me.system.server_time.slice(0, 10);
  tomorrow = utcDateOf(new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000));
});
test.afterAll(async () => {
  await hninApi.dispose();
  await aungApi.dispose();
  await htetApi.dispose();
});

const lookup = (api: APIRequestContext, route: string, query: string) =>
  api.get(`/api/v1/availability/${route}?branch_id=${B3}&${query}`);

test.describe('5.1 Ko Aung calls the three lookups for Haircut at B3', () => {
  test('Ma Hnin saves Ko Min’s weekly pattern from tomorrow: B3 9:00 AM – 9:00 PM every day', async () => {
    const days = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
      day_of_week: day,
      segments: [{ branch_id: B3, start_time: '09:00', end_time: '21:00' }],
    }));
    const saved = await hninApi.put(`/api/v1/employees/${KO_MIN}/schedule-pattern`, {
      headers: APP_HEADERS,
      data: { effective_from: tomorrow, days },
    });
    expect(saved.status()).toBe(200);
  });

  test('the strip — 15 dates from the server’s today, no-store', async () => {
    const res = await lookup(aungApi, 'dates', `item=${HAIRCUT}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe('no-store');
    const body = await readJson(strip, res);
    expect(body.dates).toHaveLength(15);
    expect(body.dates[0]?.date).toBe(today);
    expect(body.window.from).toBe(today);
  });

  test('the slots of tomorrow — a non-empty list, no-store', async () => {
    const res = await lookup(aungApi, 'slots', `item=${HAIRCUT}&date=${tomorrow}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe('no-store');
    const body = await readJson(slots, res);
    expect(body.date).toBe(tomorrow);
    expect(body.slots.length).toBeGreaterThan(0);
    expect(body.slots.some((slot) => slot.employee_ids.includes(KO_MIN))).toBe(true);
  });

  test('next — Ko Min is among the barbers, no-store', async () => {
    const res = await lookup(aungApi, 'next', `item=${HAIRCUT}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe('no-store');
    const body = await readJson(next, res);
    const minItem = body.items.find((item) => item.employee_id === KO_MIN);
    expect(minItem).toBeDefined();
    expect(minItem?.next_available_at).not.toBeNull();
  });
});

test.describe('5.2 Scope and items', () => {
  test('Ko Htet (B1) gets 404 for the B3 strip', async () => {
    const res = await lookup(htetApi, 'dates', `item=${HAIRCUT}`);
    expect(res.status()).toBe(404);
    expect((await readJson(problem, res)).code).toBe('not_found');
  });

  test('Hair colour without a variant answers 422 variant_required', async () => {
    const res = await lookup(aungApi, 'dates', `item=${HAIR_COLOUR}`);
    expect(res.status()).toBe(422);
    expect((await readJson(problem, res)).code).toBe('variant_required');
  });
});
