import { ScopeType, UiLanguage, VisitStatus, visitListPageSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { assignRole } from './helpers/roles.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';
import {
  type BuiltVisit,
  type VisitKey,
  type VisitSpec,
  at,
  buildVisitDay,
  giveVisitsViewer,
  insertVisit,
  lineOf,
} from './helpers/visit-list.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-visit-manager-override tasks 2.1a, 2.1b, 2.2, 2.3a and 2.3b — GET /v1/visits (P4.VIS.01): the access by
// visit code and branch, the business dates, the filters and the search over the rows V1 – V8 of the
// brief's "Fixture additions" (Monday 05/Oct/2026, 11:00 AM). API-PERM-02 / 03 / 06 · P4-RULE-20 ·
// D-PLT-15 · P4-RULE-01 · P3-RULE-01.
const { branches, employees, services } = FIXTURE_IDS;
const B3 = branches.B3;
const HNIN = 'E002';
const ZAW = 'E003';
const AUNG = 'E004';
const MIN = 'E005';
const HTET = 'E006';
const ADMIN = 'E001';

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let day: Record<VisitKey, BuiltVisit>;
let keyOf: Map<string, VisitKey>;

beforeAll(async () => {
  s = await seededApp(at('05', '11:00'));
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
  // The names of the people are read in the caller's language.
  await prisma.users.updateMany({
    where: { id: { in: [FIXTURE_IDS.users.E001, FIXTURE_IDS.users.E002, FIXTURE_IDS.users.E003] } },
    data: { ui_language: UiLanguage.EN },
  });
  day = await buildVisitDay(prisma);
  keyOf = new Map(
    (Object.entries(day) as [VisitKey, BuiltVisit][]).map(([key, built]) => [built.visitId, key]),
  );
}, 120_000);
afterAll(() => s.close());

const list = (who: FixturePerson, query = '') => api.get(who, `/visits${query}`);
const page = (body: unknown) => visitListPageSchema.parse(body);
/** The keys V1 – V8 of the items, in the order of the page. */
const keys = (body: unknown): (VisitKey | undefined)[] =>
  page(body).items.map((item) => keyOf.get(item.id));

/** A lone STARTED Haircut of Ko Aung at B3, for the scenarios that need a day of their own. */
const startedAlone = (id: string | undefined, startedAt: Date): VisitSpec => ({
  ...(id === undefined ? {} : { id }),
  branch: B3,
  performer: 'E004',
  startedAt,
  status: VisitStatus.STARTED,
  lines: [lineOf('HAIRCUT', 10_000)],
});

describe('GET /v1/visits — the list needs a visit code and shows the caller branches (task 2.1a)', () => {
  it('Scenario: The branch manager lists her branch — five visits, newest first, total 5', async () => {
    const res = await list(HNIN);
    expect(res.status).toBe(200);
    expect(keys(res.body)).toStrictEqual(['V6', 'V4', 'V3', 'V2', 'V1']);
    expect(page(res.body)).toMatchObject({ next_cursor: null, total: 5 });
    for (const item of page(res.body).items) expect(item.branch_id).toBe(B3);
  });

  it('Scenario: A manager of another branch sees her own branch only', async () => {
    const res = await list(ZAW);
    expect(res.status).toBe(200);
    expect(keys(res.body)).toStrictEqual(['V7']);
    expect(page(res.body)).toMatchObject({ total: 1 });
    expect(page(res.body).items[0]).toMatchObject({
      branch_id: branches.B1,
      receipt_number: 'B1-2026-OCT-00001',
    });
  });

  it('Scenario: A branch outside the scope is an empty page, never an error', async () => {
    const res = await list(ZAW, `?branch_id=${B3}`);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [], next_cursor: null, total: 0 });
  });

  it('Scenario: The company admin sees every branch — 6 = 5 + 1', async () => {
    const res = await list(ADMIN);
    expect(res.status).toBe(200);
    expect(page(res.body).total).toBe(6);
    expect(keys(res.body)).toStrictEqual(['V6', 'V4', 'V3', 'V2', 'V7', 'V1']);
  });

  it('Scenario: A barber has no visit code — 403 forbidden naming visit.view, Ko Aung and Ko Htet', async () => {
    for (const who of [AUNG, HTET, MIN] as const) {
      const res = await list(who);
      expect(res.status, who).toBe(403);
      expect(res.body, who).toMatchObject({
        code: 'forbidden',
        context: { required: 'visit.view' },
      });
    }
  });

  it('Scenario: Any visit code opens the list — a role with visit.delete only, B3 only', async () => {
    await assignRole(prisma, {
      name: 'Visit deleter',
      employeeId: employees.E005,
      codes: ['visit.delete'],
      scope: ScopeType.BRANCHES,
      branchIds: [B3],
    });
    const res = await list(MIN);
    expect(res.status).toBe(200);
    expect(keys(res.body)).toStrictEqual(['V6', 'V4', 'V3', 'V2', 'V1']);
  });

  it('Scenario: The test role "Visits viewer" (visit.view for B3) lists B3 too', async () => {
    await giveVisitsViewer(prisma);
    const res = await list(MIN);
    expect(res.status).toBe(200);
    expect(page(res.body).total).toBe(5);
  });
});

describe('GET /v1/visits — the business dates, today by default (task 2.1a)', () => {
  it('Scenario: No dates means today — the late entry V5 and the open V8 of Sunday are not in it', async () => {
    const res = await list(HNIN);
    expect(keys(res.body)).not.toContain('V5');
    expect(keys(res.body)).not.toContain('V8');
  });

  it('Scenario: Yesterday only — V8 (started 8:50 PM) then V5 (late entry, finished)', async () => {
    const res = await list(HNIN, '?from=2026-10-04&to=2026-10-04');
    expect(res.status).toBe(200);
    expect(keys(res.body)).toStrictEqual(['V8', 'V5']);
    expect(page(res.body).total).toBe(2);
    expect(page(res.body).items[0]).toMatchObject({ status: 2, business_date: '2026-10-04' });
    expect(page(res.body).items[1]).toMatchObject({ status: 3, is_late_entry: true });
  });

  it('Scenario: Both ends are included — 5 + 2 = 7', async () => {
    const res = await list(HNIN, '?from=2026-10-04&to=2026-10-05');
    expect(page(res.body).items).toHaveLength(7);
    expect(page(res.body).total).toBe(7);
  });

  it('Scenario: A visit keeps the date it started on whatever date its sale was finished on', async () => {
    // V5 started on 04/Oct and was recorded on 05/Oct; it is on its start date only.
    expect(keys((await list(HNIN, '?from=2026-10-05&to=2026-10-05')).body)).not.toContain('V5');
    expect(keys((await list(HNIN, '?from=2026-10-04&to=2026-10-04')).body)).toContain('V5');
  });

  it('Scenario: From after to, and a lone from after today, answer 400 on to', async () => {
    for (const query of ['?from=2026-10-06&to=2026-10-05', '?from=2026-10-06']) {
      const res = await list(HNIN, query);
      expect(res.status, query).toBe(400);
      expect(res.body, query).toMatchObject({ code: 'validation', errors: [{ field: 'to' }] });
    }
  });

  it('Scenario: Not a calendar date — 400 on from', async () => {
    const res = await list(HNIN, '?from=2026-02-30');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'from' }] });
  });
});

describe('GET /v1/visits — the filters (task 2.1b)', () => {
  const both = '&from=2026-10-04&to=2026-10-05';

  it('Scenario: Awaiting payment today — V2 with its figures', async () => {
    const res = await list(HNIN, '?awaiting_payment=true');
    expect(keys(res.body)).toStrictEqual(['V2']);
    expect(page(res.body)).toMatchObject({ total: 1 });
    expect(page(res.body).items[0]).toMatchObject({
      status: 2,
      sale_status: 1,
      total_amount: 11_000,
    });
  });

  it('Scenario: Awaiting payment across two days — V2 then V8', async () => {
    const res = await list(HNIN, `?awaiting_payment=true${both}`);
    expect(keys(res.body)).toStrictEqual(['V2', 'V8']);
  });

  it('Scenario: Awaiting payment and an open status do not overlap — empty, total 0', async () => {
    const res = await list(HNIN, '?awaiting_payment=true&status=1');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [], next_cursor: null, total: 0 });
  });

  it('Scenario: awaiting_payment=false drops the awaiting visit', async () => {
    expect(keys((await list(HNIN, '?awaiting_payment=false')).body)).toStrictEqual([
      'V6',
      'V4',
      'V3',
      'V1',
    ]);
  });

  it('Scenario: Finished visits only — V1 and V5 with their receipts', async () => {
    const res = await list(HNIN, `?status=3${both}`);
    expect(keys(res.body)).toStrictEqual(['V1', 'V5']);
    expect(page(res.body).items.map((item) => item.receipt_number)).toStrictEqual([
      'B3-2026-OCT-00001',
      'B3-2026-OCT-00002',
    ]);
  });

  it('Scenario: Two statuses — INCOMPLETE and STARTED', async () => {
    expect(keys((await list(HNIN, '?status=0&status=1')).body)).toStrictEqual(['V6', 'V4', 'V3']);
  });

  it('Scenario: A barber visits include the ones recorded for him — V6 is Ko Aung visit', async () => {
    const res = await list(HNIN, `?performed_by_employee_id=${employees.E004}`);
    expect(keys(res.body)).toStrictEqual(['V6', 'V4', 'V3', 'V1']);
  });

  it('Scenario: The proxy flag — V6 recorded by Ko Min for Ko Aung; the other four', async () => {
    const yes = await list(HNIN, '?proxy=true');
    expect(keys(yes.body)).toStrictEqual(['V6']);
    expect(page(yes.body).items[0]).toMatchObject({
      proxy_reason: 1,
      started_by: { display_name: expect.any(String) },
      performed_by: { id: employees.E004 },
    });
    expect(page(yes.body).items[0]?.started_by.user_id).toBe(FIXTURE_IDS.users.E005);
    expect(keys((await list(HNIN, '?proxy=false')).body)).toStrictEqual(['V4', 'V3', 'V2', 'V1']);
  });

  it('Scenario: The late-entry flag — V5 only, on its start date', async () => {
    const res = await list(HNIN, `?is_late_entry=true${both}`);
    expect(keys(res.body)).toStrictEqual(['V5']);
    expect(page(res.body).items[0]).toMatchObject({ business_date: '2026-10-04' });
  });

  it('Scenario: The location filter keeps the shop visits', async () => {
    expect(page((await list(HNIN, '?location_type=1')).body).total).toBe(5);
    expect(page((await list(HNIN, '?location_type=2')).body).total).toBe(0);
  });

  it('Scenario: A value outside its list answers 400 naming the parameter', async () => {
    for (const [query, field] of [
      ['?status=4', 'status[0]'],
      ['?location_type=3', 'location_type'],
      ['?performed_by_employee_id=abc', 'performed_by_employee_id'],
      ['?booking_id=abc', 'booking_id'],
      ['?awaiting_payment=maybe', 'awaiting_payment'],
    ] as const) {
      const res = await list(HNIN, query);
      expect(res.status, query).toBe(400);
      expect(res.body, query).toMatchObject({ code: 'validation', errors: [{ field }] });
    }
  });

  it('Scenario: An id that matches nothing is an empty page', async () => {
    const res = await list(HNIN, '?booking_id=0199a3f2-7c1e-7b3a-9d4e-0000000000b1');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [], next_cursor: null, total: 0 });
  });
});

describe('GET /v1/visits — the search by receipt number, customer name or phone (task 2.2)', () => {
  const find = async (who: FixturePerson, q: string) =>
    keys((await list(who, `?q=${encodeURIComponent(q)}`)).body);

  it('Scenario: By receipt number, any letter case', async () => {
    expect(await find(HNIN, 'b3-2026-oct-00001')).toStrictEqual(['V1']);
    expect(await find(HNIN, 'B3-2026-OCT-00001')).toStrictEqual(['V1']);
  });

  it('Scenario: By the name of the customer of the sale', async () => {
    expect(await find(HNIN, 'ma su')).toStrictEqual(['V1']);
  });

  it('Scenario: By a full phone number, local or international', async () => {
    expect(await find(HNIN, '09 7712 3456')).toStrictEqual(['V1']);
    expect(await find(HNIN, '+95 977123456')).toStrictEqual(['V1']);
  });

  it('Scenario: By the end of a phone number — 6 digits find it, 5 are a name search and find none', async () => {
    expect(await find(HNIN, '123456')).toStrictEqual(['V1']);
    expect(await find(HNIN, '12345')).toStrictEqual([]);
  });

  it('Scenario: Myanmar digits are read as 0 – 9', async () => {
    expect(await find(HNIN, '၁၂၃၄၅၆')).toStrictEqual(['V1']);
  });

  it('Scenario: Wildcards are plain text — a percent sign and an underscore find nothing', async () => {
    expect(await find(HNIN, '%')).toStrictEqual([]);
    expect(await find(HNIN, 'm_ su')).toStrictEqual([]);
  });

  it('Scenario: Search does not leave the scope — Ko Zaw finds no B3 receipt, total 0', async () => {
    const res = await list(ZAW, '?q=B3-2026-OCT-00001');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [], next_cursor: null, total: 0 });
  });

  it('Scenario: The limit of the text — 255 characters pass, 256 answer 400 on q', async () => {
    expect((await list(HNIN, `?q=${'a'.repeat(255)}`)).status).toBe(200);
    const res = await list(HNIN, `?q=${'a'.repeat(256)}`);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'q' }] });
  });

  it('Scenario: An empty or blank q is no filter', async () => {
    expect(await find(HNIN, '')).toStrictEqual(['V6', 'V4', 'V3', 'V2', 'V1']);
    expect(await find(HNIN, '   ')).toStrictEqual(['V6', 'V4', 'V3', 'V2', 'V1']);
  });
});

describe('GET /v1/visits — ordered, cursor-paged and bounded (task 2.3a)', () => {
  const pair = [
    '0199a3f2-7c1e-7b3a-9d4e-000000000001',
    '0199a3f2-7c1e-7b3a-9d4e-000000000002',
  ] as const;

  /** The ids of every page of the call, following `next_cursor` to the end. */
  async function pagesOf(query: string): Promise<{ ids: string[][]; totals: number[] }> {
    const ids: string[][] = [];
    const totals: number[] = [];
    let cursor: string | null = null;
    do {
      const res: Awaited<ReturnType<typeof list>> = await list(
        HNIN,
        cursor === null ? query : `${query}&cursor=${cursor}`,
      );
      expect(res.status).toBe(200);
      const got = page(res.body);
      ids.push(got.items.map((item) => item.id));
      totals.push(got.total);
      cursor = got.next_cursor;
    } while (cursor !== null);
    return { ids, totals };
  }

  it('Scenario: Oldest first — sort=started_at; any other sort answers 400', async () => {
    expect(keys((await list(HNIN, '?sort=started_at')).body)).toStrictEqual([
      'V1',
      'V2',
      'V3',
      'V4',
      'V6',
    ]);
    const bad = await list(HNIN, '?sort=id');
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ errors: [{ field: 'sort' }] });
  });

  it('Scenario: Three pages of two — 2 + 2 + 1, total 5 on each, the last cursor null', async () => {
    const { ids, totals } = await pagesOf('?limit=2');
    expect(ids.map((one) => one.map((id) => keyOf.get(id)))).toStrictEqual([
      ['V6', 'V4'],
      ['V3', 'V2'],
      ['V1'],
    ]);
    expect(totals).toStrictEqual([5, 5, 5]);
    expect(page((await list(HNIN, '?limit=2')).body).next_cursor).not.toBeNull();
  });

  it('Scenario: Exactly one full page and the same start time — the id breaks the tie', async () => {
    // 03/Oct holds only this pair, both started at 10:05:00 AM (V3 of 05/Oct is on another date).
    for (const id of pair) await insertVisit(prisma, startedAlone(id, at('03', '10:05')));
    const day3 = '?from=2026-10-03&to=2026-10-03';
    const full = page((await list(HNIN, `${day3}&limit=2`)).body);
    expect(full.items.map((item) => item.id)).toStrictEqual([pair[1], pair[0]]);
    expect(full.next_cursor).toBeNull();
    const { ids } = await pagesOf(`${day3}&limit=1`);
    expect(ids).toStrictEqual([[pair[1]], [pair[0]]]);
  });

  it('Scenario: A visit started between two pages does not shift the next page', async () => {
    const built: string[] = [];
    for (const time of ['09:00', '09:10', '09:20'] as const) {
      built.push((await insertVisit(prisma, startedAlone(undefined, at('02', time)))).visitId);
    }
    const day2 = '?from=2026-10-02&to=2026-10-02&limit=2';
    const first = page((await list(HNIN, day2)).body);
    expect(first.items.map((item) => item.id)).toStrictEqual([built[2], built[1]]);
    const late = await insertVisit(prisma, startedAlone(undefined, at('02', '09:30')));
    const second = page((await list(HNIN, `${day2}&cursor=${first.next_cursor}`)).body);
    expect(second.items.map((item) => item.id)).toStrictEqual([built[0]]);
    expect(second.items.map((item) => item.id)).not.toContain(late.visitId);
    expect(second.total).toBe(4);
  });

  it('Scenario: The limit — 100 passes; 101 and 0 answer 400 on limit', async () => {
    expect((await list(HNIN, '?limit=100')).status).toBe(200);
    for (const limit of ['101', '0']) {
      const res = await list(HNIN, `?limit=${limit}`);
      expect(res.status, limit).toBe(400);
      expect(res.body, limit).toMatchObject({ code: 'validation', errors: [{ field: 'limit' }] });
    }
  });

  it('Scenario: A cursor that is not ours — 400 on cursor', async () => {
    const wrong = Buffer.from(JSON.stringify({ s: 'yesterday', i: 'x' })).toString('base64url');
    for (const cursor of ['not-a-cursor', wrong]) {
      const res = await list(HNIN, `?cursor=${cursor}`);
      expect(res.status, cursor).toBe(400);
      expect(res.body, cursor).toMatchObject({ code: 'validation', errors: [{ field: 'cursor' }] });
    }
  });
});

describe('GET /v1/visits — each item names the visit, its people, its sale and its flags (task 2.3b)', () => {
  const item = async (key: VisitKey) => {
    const res = await list(HNIN, '?from=2026-10-04&to=2026-10-05');
    const found = page(res.body).items.find((one) => keyOf.get(one.id) === key);
    if (found === undefined) throw new Error(`${key} is not in the page`);
    return found;
  };

  it('Scenario: A finished visit — V1 with its receipt, customer and times', async () => {
    expect(await item('V1')).toStrictEqual({
      id: day.V1.visitId,
      branch_id: B3,
      business_date: '2026-10-05',
      status: 3,
      performed_by: { id: employees.E004, display_name: 'Ko Aung' },
      started_by: { user_id: FIXTURE_IDS.users.E004, display_name: 'Ko Aung' },
      booking_id: null,
      customer_name: 'Ma Su',
      services_label_mm: expect.any(String),
      services_label_en: 'Haircut',
      started_at: '2026-10-05T09:10:00+06:30',
      completed_at: '2026-10-05T09:35:00+06:30',
      finished_at: '2026-10-05T09:40:00+06:30',
      sale_id: day.V1.saleId,
      sale_status: 2,
      total_amount: 10_000,
      receipt_number: 'B3-2026-OCT-00001',
      is_late_entry: false,
      proxy_reason: null,
      location_type: 1,
    });
  });

  it('Scenario: An open visit awaiting payment — V2 is 8,000 + 3,000 = 11,000, two services', async () => {
    const v2 = await item('V2');
    expect(v2).toMatchObject({
      status: 2,
      sale_status: 1,
      total_amount: 11_000,
      receipt_number: null,
      finished_at: null,
      customer_name: null,
      services_label_en: 'Haircut, Shave',
    });
    const names = await prisma.services.findMany({
      where: { id: { in: [services.HAIRCUT, services.SHAVE] } },
      select: { id: true, name_mm: true },
    });
    const mm = (id: string) => names.find((name) => name.id === id)?.name_mm;
    expect(v2.services_label_mm).toBe(`${mm(services.HAIRCUT)}, ${mm(services.SHAVE)}`);
  });

  it('Scenario: An incomplete visit keeps its figures — V4 is cancelled with 10,000', async () => {
    expect(await item('V4')).toMatchObject({
      status: 0,
      sale_status: 0,
      receipt_number: null,
      total_amount: 10_000,
    });
  });

  it('Scenario: A visit recorded for a colleague — V6 names both people and the reason', async () => {
    expect(await item('V6')).toMatchObject({
      performed_by: { display_name: 'Ko Aung' },
      started_by: { display_name: 'Ko Min' },
      proxy_reason: 1,
    });
  });

  it('Scenario: A removed line is not in the label; no service yet gives null labels and 0', async () => {
    const removed = await insertVisit(prisma, {
      ...startedAlone(undefined, at('01', '09:00')),
      lines: [lineOf('HAIRCUT', 10_000), { ...lineOf('SHAVE', 3_000), removed: true }],
    });
    const empty = await insertVisit(prisma, {
      ...startedAlone(undefined, at('01', '09:30')),
      lines: [],
    });
    const items = page((await list(HNIN, '?from=2026-10-01&to=2026-10-01')).body).items;
    const found = (id: string) => items.find((one) => one.id === id);
    expect(found(removed.visitId)).toMatchObject({
      services_label_en: 'Haircut',
      total_amount: 10_000,
    });
    expect(found(empty.visitId)).toMatchObject({
      services_label_mm: null,
      services_label_en: null,
      total_amount: 0,
    });
  });

  it('Scenario: No member of an item is a payment, commission, discount or refund', async () => {
    const members = Object.keys(await item('V1'));
    const forbidden = members.filter((name) =>
      /payment|commission|discount|refund|collected/.test(name),
    );
    expect(forbidden).toStrictEqual([]);
  });

  it('Scenario: One batch for the lines — the same statements for 1 visit and for 25', async () => {
    await insertVisit(prisma, startedAlone(undefined, new Date('2026-09-29T09:00:00+06:30')));
    for (let n = 0; n < 25; n += 1) {
      const startedAt = new Date(new Date('2026-09-30T09:00:00+06:30').getTime() + n * 60_000);
      await insertVisit(prisma, {
        ...startedAlone(undefined, startedAt),
        lines: [lineOf('HAIRCUT', 10_000), lineOf('SHAVE', 3_000)],
      });
    }
    const call = (date: string) => `?from=${date}&to=${date}&limit=25`;
    const countFor = async (date: string): Promise<number> =>
      (await statementsOf(() => list(HNIN, call(date)))).length;
    await list(HNIN, call('2026-09-29'));
    const one = await countFor('2026-09-29');
    const many = await countFor('2026-09-30');
    expect(page((await list(HNIN, call('2026-09-30'))).body).items).toHaveLength(25);
    expect(many).toBe(one);
  });
});
