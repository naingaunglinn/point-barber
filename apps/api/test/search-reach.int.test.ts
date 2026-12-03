import { type GlobalSearchResult, globalSearchResultSchema } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { customerHistory } from './builders/customers.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-global-search task 2.1 / 2.4 — the reach of the groups when a role holds no code (P3-RULE-11 ·
// D-SRC-01 · CG-TEST-05), one deny-path scenario per group. The Barber role loses its customer and booking
// codes, so a barber's bookings group falls back to his own bookings and the customers group is empty. The
// scenarios change the seed role, so they live in their own database.
const NOW = new Date('2026-10-05T11:05:00+06:30');

let s: SeededApp;
let history: Awaited<ReturnType<typeof customerHistory>>;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(NOW);
  history = await customerHistory(s.prisma, []);
  for (const person of ['E004', 'E005', 'E006'] as const) {
    cookies.set(person, (await s.signIn(person)).cookie);
  }
  const codes = await s.prisma.permissions.findMany({
    where: { module: { in: ['customer', 'booking'] } },
    select: { id: true },
  });
  const barber = await s.prisma.roles.findFirstOrThrow({
    where: { name_en: 'Barber', archived_at: null },
    select: { id: true },
  });
  // hard-delete: CG-TEST-09 — takes the customer and booking codes from the Barber role for these scenarios
  await s.prisma.role_permissions.deleteMany({
    where: { role_id: barber.id, permission_id: { in: codes.map((code) => code.id) } },
  });
}, 60_000);
afterAll(() => s.close());

async function search(person: FixturePerson, query: string): Promise<GlobalSearchResult> {
  const res = await s.http
    .get(`/api/v1/search${query}`)
    .set('Cookie', cookies.get(person) ?? '');
  expect(res.status).toBe(200);
  return globalSearchResultSchema.parse(res.body);
}

describe('add-global-search · platform-runtime · Without a booking code only one’s own bookings', () => {
  it('Scenario: Ko Htet (B1) finds the 08/Oct B1 booking he is booked for; Ko Min (B3) finds none', async () => {
    const htet = await search('E006', '?q=su');
    expect(htet.bookings.map((hit) => hit.id)).toStrictEqual([history.upcoming.B1]);
    expect((await search('E005', '?q=su')).bookings).toStrictEqual([]);
  });

  it('Scenario: Ko Aung keeps his own 12/Oct booking although he holds no code', async () => {
    expect((await search('E004', '?q=su')).bookings.map((hit) => hit.id)).toStrictEqual([
      history.upcoming.B3,
    ]);
  });
});

describe('add-global-search · platform-runtime · The customers group finds … for any customer code', () => {
  it('Scenario: No customer code — customers = [] for a Barber role without codes', async () => {
    expect((await search('E004', '?q=su')).customers).toStrictEqual([]);
  });
});
