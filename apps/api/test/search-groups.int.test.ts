import { randomUUID } from 'node:crypto';

import { type GlobalSearchResult, UiLanguage, globalSearchResultSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { addCustomer, customerHistory, mmt } from './builders/customers.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-global-search tasks 2.1 – 2.5 — the platform-runtime spec "Global search answers four groups to
// any signed-in staff user", "The customers group …", "The bookings group …", "The sales group …" and
// "A caller gets only the groups their codes open" (P1.SYS.04 · API-DATA-09 · D-SRC-01 · P3-RULE-11 ·
// P4-RULE-18 · owners GS-A … GS-D · CG-TEST-05). Monday 05/Oct/2026 11:05 AM MMT. The company holds Ma
// Su with her history of spec-fixtures §2 (the 12/Oct B3 and 08/Oct B1 bookings, the receipts
// `B3-2026-SEP-00001` … `00006` and `B1-2026-OCT-00001`), Daw Mya (INACTIVE), U Ba (archived), Ko Phyo
// (`09 4500 1122`) and Ma Hla (`09 4600 3344`, no visit). The scenarios that rename the booking or take
// codes from a role run last.
const { branches, customers: fixtureCustomers } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T11:05:00+06:30');

let s: SeededApp;
let history: Awaited<ReturnType<typeof customerHistory>>;
const cookies = new Map<FixturePerson, string>();

const who = {
  kyawZin: 'E001',
  hnin: 'E002',
  zaw: 'E003',
  aung: 'E004',
} as const satisfies Record<string, FixturePerson>;

beforeAll(async () => {
  s = await seededApp(NOW);
  history = await customerHistory(s.prisma, ['DAW_MYA', 'U_BA']);
  await addCustomer(s.prisma, 'KO_PHYO', { at: mmt('2026-10-05', '09:10') });
  const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
  await s.prisma.customers.create({
    data: {
      id: randomUUID(),
      company_id: company.id,
      name: 'Ma Hla',
      phone: '09 4600 3344',
      phone_normalized: '+95946003344',
    },
  });
  for (const person of ['E001', 'E002', 'E003', 'E004'] as const) {
    cookies.set(person, (await s.signIn(person)).cookie);
  }
}, 60_000);
afterAll(() => s.close());

const get = (person: FixturePerson, query: string) =>
  s.http.get(`/api/v1/search${query}`).set('Cookie', cookies.get(person) ?? '');

async function search(person: FixturePerson, query: string): Promise<GlobalSearchResult> {
  const res = await get(person, query);
  expect(res.status).toBe(200);
  return globalSearchResultSchema.parse(res.body);
}

const field = z.array(z.object({ field: z.string(), code: z.string() }).loose());
async function refusal(query: string) {
  const res = await get(who.hnin, query);
  expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  return field.parse(res.body.errors)[0];
}

describe('add-global-search · platform-runtime · Global search answers four groups to any signed-in staff user', () => {
  it('Scenario: Four groups every time — and no audit row', async () => {
    const before = await s.prisma.audit_events.count();
    const res = await get(who.hnin, '?q=su');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object).sort()).toStrictEqual([
      'bookings',
      'customers',
      'employees',
      'sales',
    ]);
    expect(await s.prisma.audit_events.count()).toBe(before);
  });

  it('Scenario: Too short and too long — q of 1, 101 and one-after-trimming characters', async () => {
    expect(await refusal('?q=s')).toMatchObject({ field: 'q', code: 'too_small' });
    expect(await refusal(`?q=${'a'.repeat(101)}`)).toMatchObject({ field: 'q', code: 'too_big' });
    expect(await refusal('?q=%20%20s%20%20')).toMatchObject({ field: 'q', code: 'too_small' });
    expect((await get(who.hnin, '')).status).toBe(400);
  });

  it('Scenario: The limit bounds — 10 answers, 11 is too_big, 0 too_small', async () => {
    expect((await get(who.hnin, '?q=su&limit=10')).status).toBe(200);
    const big = await get(who.hnin, '?q=su&limit=11');
    expect(big.body.errors).toStrictEqual([
      { field: 'limit', code: 'too_big', params: { maximum: 10 } },
    ]);
    const small = await get(who.hnin, '?q=su&limit=0');
    expect(small.body.errors).toMatchObject([
      { field: 'limit', code: 'too_small', params: { minimum: 1 } },
    ]);
  });

  it('Scenario: Signed out — 401 unauthenticated', async () => {
    const res = await s.http.get('/api/v1/search?q=su');
    expect([res.status, res.body.code]).toStrictEqual([401, 'unauthenticated']);
  });
});

describe('add-global-search · platform-runtime · The customers group finds ACTIVE customers by name or phone for any customer code', () => {
  const names = async (person: FixturePerson, query: string) =>
    (await search(person, query)).customers.map((hit) => hit.name);

  it('Scenario: A name and a phone — both find Ma Su as { id, name, phone, status }', async () => {
    const expected = [
      { id: fixtureCustomers.MA_SU, name: 'Ma Su', phone: '09 7712 3456', status: 1 },
    ];
    expect((await search(who.hnin, '?q=su')).customers).toStrictEqual(expected);
    expect((await search(who.hnin, '?q=7712%203456')).customers).toStrictEqual(expected);
  });

  it('Scenario: An ending of the phone that starts with 0 — 001122 finds Ko Phyo', async () => {
    expect(await names(who.hnin, '?q=001122')).toStrictEqual(['Ko Phyo']);
  });

  it('Scenario: Wildcard characters are plain text — %% and __ find nothing', async () => {
    for (const q of ['%25%25', '__']) {
      const found = await search(who.hnin, `?q=${q}`);
      expect([found.customers, found.bookings]).toStrictEqual([[], []]);
    }
  });

  it('Scenario: Inactive and archived customers are not found', async () => {
    expect(await names(who.hnin, '?q=daw%20mya')).toStrictEqual([]);
    expect(await names(who.hnin, '?q=09%202600%205566')).toStrictEqual([]);
  });

  it('Scenario: Recently seen first — Ma Su before Ma Hla, limit=1 gives Ma Su only', async () => {
    expect(await names(who.hnin, '?q=ma')).toStrictEqual(['Ma Su', 'Ma Hla']);
    expect(await names(who.hnin, '?q=ma&limit=1')).toStrictEqual(['Ma Su']);
  });

  it('Scenario: A barber with the seed codes — Ko Aung finds Ko Phyo', async () => {
    expect(await names(who.aung, '?q=phyo')).toStrictEqual(['Ko Phyo']);
  });
});

describe('add-global-search · platform-runtime · The bookings group finds today’s and later bookings in the caller’s booking scope', () => {
  const ids = (hits: GlobalSearchResult['bookings']) => hits.map((hit) => hit.id);

  it('Scenario: Ma Su’s upcoming booking at the manager’s branch — September is past, B1 is out of scope', async () => {
    const found = await search(who.hnin, '?q=su');
    expect(found.bookings).toStrictEqual([
      {
        id: history.upcoming.B3,
        starts_at: '2026-10-12T14:00:00+06:30',
        branch_id: branches.B3,
        customer_name: 'Ma Su',
        booked_employee_id: FIXTURE_IDS.employees.E004,
        status: 1,
      },
    ]);
  });

  it('Scenario: Every branch for the admin, earliest first — B1 08/Oct then B3 12/Oct', async () => {
    const found = await search(who.kyawZin, '?q=7712%203456');
    expect(ids(found.bookings)).toStrictEqual([history.upcoming.B1, history.upcoming.B3]);
  });

  it('Scenario: A barber with the seed code sees his branch — the 12/Oct B3 booking only', async () => {
    expect(ids((await search(who.aung, '?q=su')).bookings)).toStrictEqual([history.upcoming.B3]);
  });

  it('Scenario: The group carries no phone', async () => {
    const [hit] = (await search(who.hnin, '?q=su')).bookings;
    expect(Object.keys(hit ?? {}).sort()).toStrictEqual([
      'booked_employee_id',
      'branch_id',
      'customer_name',
      'id',
      'starts_at',
      'status',
    ]);
  });
});

describe('add-global-search · platform-runtime · The sales group finds finished sales by receipt number for sale view holders', () => {
  const numbers = async (person: FixturePerson, query: string) =>
    (await search(person, query)).sales.map((sale) => sale.receipt_number);

  it('Scenario: A month’s prefix gives the five latest — 00006 … 00002, the first at 15,000', async () => {
    const found = await search(who.hnin, '?q=B3-2026-SEP');
    expect(found.sales.map((sale) => sale.receipt_number)).toStrictEqual([
      'B3-2026-SEP-00006',
      'B3-2026-SEP-00005',
      'B3-2026-SEP-00004',
      'B3-2026-SEP-00003',
      'B3-2026-SEP-00002',
    ]);
    expect(found.sales[0]).toMatchObject({
      finished_at: '2026-09-28T10:42:00+06:30',
      total_amount: 15000,
      branch_id: branches.B3,
    });
  });

  it('Scenario: The whole number in small letters — one sale at 10,000', async () => {
    const found = await search(who.hnin, '?q=b3-2026-sep-00004');
    expect(found.sales.map((sale) => [sale.receipt_number, sale.total_amount])).toStrictEqual([
      ['B3-2026-SEP-00004', 10000],
    ]);
  });

  it('Scenario: Only a prefix matches — 00004 finds nothing', async () => {
    expect(await numbers(who.hnin, '?q=00004')).toStrictEqual([]);
  });

  it('Scenario: Another branch’s manager — nothing of B3, B1-2026-OCT-00001 at 6,000', async () => {
    expect(await numbers(who.zaw, '?q=B3-2026-SEP')).toStrictEqual([]);
    const found = await search(who.zaw, '?q=B1-2026');
    expect(found.sales.map((sale) => [sale.receipt_number, sale.total_amount])).toStrictEqual([
      ['B1-2026-OCT-00001', 6000],
    ]);
  });

  it('Scenario: % and _ in q match literally', async () => {
    expect(await numbers(who.kyawZin, '?q=B3-2026-SEP-0000_')).toStrictEqual([]);
    expect(await numbers(who.kyawZin, '?q=%25%25')).toStrictEqual([]);
  });
});

describe('add-global-search · platform-runtime · A caller gets only the groups their codes open', () => {
  it('Scenario: Barber and manager side by side — Ko Aung gets sales = [], Ma Hnin the sale', async () => {
    const aung = await search(who.aung, '?q=B3-2026-SEP-00006');
    const hnin = await search(who.hnin, '?q=B3-2026-SEP-00006');
    expect(aung.sales).toStrictEqual([]);
    expect(hnin.sales.map((sale) => sale.receipt_number)).toStrictEqual(['B3-2026-SEP-00006']);
  });

  it('Scenario: Without an employee code the employees group is [] — Ko Aung, the barber', async () => {
    expect((await search(who.aung, '?q=ko')).employees).toStrictEqual([]);
  });
});

describe('add-global-search · platform-runtime · The employees group finds the employees the caller’s Employees screen shows', () => {
  const E = FIXTURE_IDS.employees;
  // U Kyaw Zin and Ma Hnin read English (the spec's titles); Ko Zaw keeps the default, Myanmar (AD-L10N-03).
  beforeAll(async () => {
    for (const user of [FIXTURE_IDS.users.E001, FIXTURE_IDS.users.E002]) {
      await s.prisma.users.update({ where: { id: user }, data: { ui_language: UiLanguage.EN } });
    }
  });
  const titles = async (person: FixturePerson, query: string) =>
    (await search(person, query)).employees.map((hit) => hit.title);

  it('Scenario: The admin finds every "Ko" — six people, Ko Naing (INACTIVE) included, in name_mm order', async () => {
    const found = (await search(who.kyawZin, '?q=ko&limit=10')).employees;
    expect(found.map((hit) => hit.title).sort()).toStrictEqual(
      ['Ko Zaw', 'Ko Aung', 'Ko Min', 'Ko Htet', 'Ko Thura', 'Ko Naing'].sort(),
    );
    const ordered = await s.prisma.employees.findMany({
      where: { id: { in: found.map((hit) => hit.id) } },
      orderBy: [{ name_mm: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    expect(found.map((hit) => hit.id)).toStrictEqual(ordered.map((row) => row.id));
  });

  it('Scenario: A branch manager finds her branch’s people — Ko Aung and Ko Min, not Ko Naing whose B3 assignment ended', async () => {
    expect((await titles(who.hnin, '?q=ko&limit=10')).sort()).toStrictEqual(['Ko Aung', 'Ko Min']);
  });

  it('Scenario: By the employee code — e004 gives Ko Aung’s hit with the exact shape', async () => {
    expect((await search(who.kyawZin, '?q=e004')).employees).toStrictEqual([
      {
        id: E.E004,
        type: 'employee',
        title: 'Ko Aung',
        subtitle: 'E004',
        branch_id: null,
        link_path: `/employees/${E.E004}`,
      },
    ]);
  });

  it('Scenario: A phone finds the employee as the Employees screen does — the typed digits or a leading 0 read as 95', async () => {
    // The seed stores no employee phone: Ma Hnin gets one, as add-employee-management's search scenario does.
    await s.prisma.employees.update({ where: { id: E.E002 }, data: { phone: '09 7800 0010' } });
    const typed = '09 7800 0010';
    expect(await titles(who.kyawZin, `?q=${encodeURIComponent(typed)}`)).toStrictEqual(['Ma Hnin']);
    expect(await titles(who.kyawZin, `?q=${encodeURIComponent('+95 9 7800 0010')}`)).toStrictEqual([
      'Ma Hnin',
    ]);
    expect(await titles(who.kyawZin, '?q=7800')).toStrictEqual(['Ma Hnin']);
  });

  it('Scenario: The text of the Employees list and the group agree — the same people for the same q and scope', async () => {
    for (const person of [who.kyawZin, who.hnin]) {
      const list = await s.http
        .get('/api/v1/employees?q=ko&limit=100&sort=name_mm')
        .set('Cookie', cookies.get(person) ?? '');
      const listed = z
        .object({ items: z.array(z.object({ id: z.string() })) })
        .parse(list.body)
        .items.map((item) => item.id);
      const grouped = (await search(person, '?q=ko&limit=10')).employees.map((hit) => hit.id);
      expect(grouped).toStrictEqual(listed);
    }
  });

  it('Scenario: The limit bounds the group — limit=1 gives one hit', async () => {
    expect(await search(who.kyawZin, '?q=ko&limit=1').then((r) => r.employees.length)).toBe(1);
  });

  it('Scenario: Wildcard characters are plain text — %% and __ find no employee', async () => {
    for (const q of ['%25%25', '__']) {
      expect((await search(who.kyawZin, `?q=${q}`)).employees).toStrictEqual([]);
    }
  });

  it('Scenario: The title follows the caller’s language — Ko Zaw (Myanmar) gets name_mm, at his own branch only', async () => {
    expect((await titles(who.zaw, '?q=ko&limit=10')).sort()).toStrictEqual(
      ['ကိုဇော်', 'ကိုထက်'].sort(),
    );
  });

  it('Scenario: A barber without an employee code — Ko Aung gets []', async () => {
    expect(await titles(who.aung, '?q=ko')).toStrictEqual([]);
  });
});

describe('add-global-search · platform-runtime · The booking name of a booking made under another name (runs last — it renames a booking)', () => {
  it('Scenario: Mg Mg — both su (the customer’s name) and mg mg (the booking’s) find it', async () => {
    await s.prisma.bookings.update({
      where: { id: history.upcoming.B3 },
      data: { customer_name: 'Mg Mg' },
    });
    for (const q of ['su', 'mg%20mg']) {
      const [hit] = (await search(who.hnin, `?q=${q}`)).bookings;
      expect([hit?.id, hit?.customer_name]).toStrictEqual([history.upcoming.B3, 'Mg Mg']);
    }
  });
});
