import { randomUUID } from 'node:crypto';

import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { addPrice, priceBaseline } from './helpers/prices.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-service-prices tasks 3.1 – 3.4 — the reads of the price page (services-pricing spec "Price management
// needs the three price codes", "The price grid shows the cells effective on a date and every scheduled
// grid", "The Home grid shows the inherited shop price", "Price history lists every row of a cell and is
// never edited" · P2.PRC.01 / 03 · P2-RULE-03 · P2-RULE-11 · API-PERM-03). Monday 05/Oct/2026 10:00 AM MMT:
// Haircut 6,000 / 7,000 / 8,000 and Ko Aung's own 10,000 at B3, all from 2026-09-01; Hair colour at B3.
const { branches, services, hairColour } = FIXTURE_IDS;
const ADMIN = 'E001'; // U Kyaw Zin — company scope, all three price codes
const HNIN = 'E002'; // Ma Hnin — Manager B3: price.view
const ZAW = 'E003'; // Ko Zaw — Manager B1: price.view
const AUNG = 'E004'; // Ko Aung — Barber B3: no price code

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let restore: () => Promise<void>;
let koAung: string;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
  restore = await priceBaseline(prisma);
  koAung = FIXTURE_IDS.employees.E004;
});
afterAll(() => s.close());
afterEach(async () => {
  await restore();
});

const gridPath = (query = '', service = services.HAIRCUT) =>
  `/services/${service}/prices?branch_id=${branches.B3}${query}`;
const historyPath = (query = '') =>
  `/services/${services.HAIRCUT}/prices/history?branch_id=${branches.B3}${query}`;

/** Haircut at B3 as the fixtures leave it: the branch row and Ko Aung's row, both from 2026-09-01. */
async function haircutRows() {
  const rows = await prisma.service_prices.findMany({
    where: { service_id: services.HAIRCUT, branch_id: branches.B3 },
  });
  const own = rows.find((row) => row.employee_id === koAung);
  const branch = rows.find((row) => row.employee_id === null);
  if (own === undefined || branch === undefined) throw new Error('fixture rows missing');
  return { own, branch };
}

describe('the guards of P2.PRC.01 and P2.PRC.03 (task 3.1 · P2-RULE-11 · API-PERM-03)', () => {
  it('Scenario: A manager reads her branch — 200', async () => {
    expect((await api.get(HNIN, gridPath())).status).toBe(200);
    expect((await api.get(HNIN, historyPath())).status).toBe(200);
  });

  it('Scenario: A manager of another branch — 404 not_found', async () => {
    for (const path of [gridPath(), historyPath()]) {
      const res = await api.get(ZAW, path);
      expect([res.status, res.body.code], path).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    }
  });

  it('Scenario: A barber has no price code — 403 forbidden, context.required price.view', async () => {
    for (const path of [gridPath(), historyPath()]) {
      const res = await api.get(AUNG, path);
      expect([res.status, res.body.code, res.body.context], path).toStrictEqual([
        403,
        ErrorCode.FORBIDDEN,
        { required: 'price.view' },
      ]);
    }
  });

  it('the company admin reads every branch; a missing branch_id is 400 validation', async () => {
    expect(
      (await api.get(ADMIN, `/services/${services.HAIRCUT}/prices?branch_id=${branches.B1}`))
        .status,
    ).toBe(200);
    const res = await api.get(ADMIN, `/services/${services.HAIRCUT}/prices`);
    expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
  });
});

describe('P2.PRC.01 — the grid (tasks 3.2 / 3.3)', () => {
  it("Scenario: Today's Haircut grid at B3 — the branch price and Ko Aung's own", async () => {
    const res = await api.get(ADMIN, gridPath());
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      branch_id: branches.B3,
      location_type: 1,
      as_of: '2026-10-05',
      effective_from: '2026-09-01',
      effective_to: null,
      cells: [
        {
          service_variant_id: null,
          employee_id: null,
          price_amount: 8000,
          duration_minutes: null,
          inherited_from_branch: false,
        },
        {
          service_variant_id: null,
          employee_id: koAung,
          price_amount: 10000,
          duration_minutes: null,
          inherited_from_branch: false,
        },
      ],
      scheduled: [],
    });
  });

  it('Scenario: A scheduled grid appears beside the current one; as_of 2026-10-06 reads the new one', async () => {
    const { branch } = await haircutRows();
    await prisma.service_prices.update({
      where: { id: branch.id },
      data: { effective_to: new Date('2026-10-05T00:00:00Z') },
    });
    await addPrice(prisma, { service_id: services.HAIRCUT, amount: 9000n, from: '2026-10-06' });
    const now = (await api.get(ADMIN, gridPath())).body;
    expect(now.cells.map((cell: { price_amount: number }) => cell.price_amount)).toStrictEqual([
      8000, 10000,
    ]);
    expect(now.effective_to).toBe('2026-10-05');
    expect(now.scheduled).toHaveLength(1);
    expect(now.scheduled[0].effective_from).toBe('2026-10-06');
    expect(
      now.scheduled[0].cells.map((cell: { price_amount: number }) => cell.price_amount),
    ).toStrictEqual([9000, 10000]);
    const later = (await api.get(ADMIN, gridPath('&as_of=2026-10-06'))).body;
    expect(later.as_of).toBe('2026-10-06');
    expect(later.effective_from).toBe('2026-10-06');
    expect(later.scheduled).toStrictEqual([]);
    expect(later.cells.map((cell: { price_amount: number }) => cell.price_amount)).toStrictEqual([
      9000, 10000,
    ]);
  });

  it('Scenario: An end-only change is a scheduled grid with no cells', async () => {
    const { branch, own } = await haircutRows();
    for (const row of [branch, own])
      await prisma.service_prices.update({
        where: { id: row.id },
        data: { effective_to: new Date('2026-10-05T00:00:00Z') },
      });
    const body = (await api.get(ADMIN, gridPath())).body;
    expect(body.cells).toHaveLength(2);
    expect(body.scheduled).toStrictEqual([{ effective_from: '2026-10-06', cells: [] }]);
  });

  it('Scenario: An option grid — five cells, no cell for Brown · Long', async () => {
    const res = await api.get(ADMIN, gridPath('', services.HAIR_COLOUR));
    expect(res.status).toBe(200);
    const { variants } = hairColour;
    const byVariant = new Map<string, number>(
      res.body.cells.map((cell: { service_variant_id: string; price_amount: number }) => [
        cell.service_variant_id,
        cell.price_amount,
      ]),
    );
    expect(Object.fromEntries(byVariant)).toStrictEqual({
      [variants.BLACK_SHORT]: 25000,
      [variants.BLACK_MEDIUM]: 30000,
      [variants.BLACK_LONG]: 35000,
      [variants.BROWN_SHORT]: 28000,
      [variants.BROWN_MEDIUM]: 33000,
    });
    for (const cell of res.body.cells) {
      expect([cell.employee_id, cell.duration_minutes, cell.inherited_from_branch]).toStrictEqual([
        null,
        null,
        false,
      ]);
    }
    expect(res.body.effective_from).toBe('2026-09-01');
  });

  it('a price of 0 is a price: the cell stays, with amount 0', async () => {
    await addPrice(prisma, {
      service_id: services.SHAVE,
      amount: 0n,
      from: '2026-10-06',
      branch_id: branches.B3,
    });
    const res = await api.get(ADMIN, gridPath('&as_of=2026-10-06', services.SHAVE));
    expect(res.body.cells.map((cell: { price_amount: number }) => cell.price_amount)).toStrictEqual(
      [0],
    );
  });

  it('archived rows are not part of any grid', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      amount: 9000n,
      from: '2026-10-06',
      archived_at: new Date('2026-10-05T09:00:00Z'),
    });
    const body = (await api.get(ADMIN, gridPath())).body;
    expect(body.scheduled).toStrictEqual([]);
    expect(body.effective_to).toBeNull();
  });

  it('Scenario: Unknown service — 404 not_found (also for an id that is no UUID)', async () => {
    for (const id of [randomUUID(), 'not-a-uuid']) {
      const res = await api.get(ADMIN, `/services/${id}/prices?branch_id=${branches.B3}`);
      expect([res.status, res.body.code], id).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    }
  });

  it('a service not sold at the branch has an empty grid, not an error', async () => {
    const res = await api.get(
      ADMIN,
      `/services/${services.HAIR_COLOUR}/prices?branch_id=${branches.B1}`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      cells: [],
      effective_from: null,
      effective_to: null,
      scheduled: [],
    });
  });
});

describe('P2.PRC.01 — the Home grid (task 3.3)', () => {
  const home = (query = '') => gridPath(`&location_type=2${query}`);

  it("Scenario: No home price yet — the shop price, inherited; Ko Aung's 10,000 is not in it", async () => {
    const res = await api.get(ADMIN, home());
    expect(res.body.location_type).toBe(2);
    expect(res.body.cells).toStrictEqual([
      {
        service_variant_id: null,
        employee_id: null,
        price_amount: 8000,
        duration_minutes: null,
        inherited_from_branch: true,
      },
    ]);
  });

  it('Scenario: A scheduled home price — 8,000 inherited now, 12,000 from 2026-10-06', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      location_type: 2,
      amount: 12000n,
      from: '2026-10-06',
    });
    const body = (await api.get(ADMIN, home())).body;
    expect(body.cells).toMatchObject([{ price_amount: 8000, inherited_from_branch: true }]);
    expect(body.effective_to).toBe('2026-10-05');
    expect(body.scheduled).toMatchObject([
      {
        effective_from: '2026-10-06',
        cells: [{ price_amount: 12000, inherited_from_branch: false }],
      },
    ]);
  });
});

describe('P2.PRC.03 — the history of a cell (task 3.4 · D-SVC-08)', () => {
  /** 9,000 from 2026-10-06 that was written and then withdrawn: its row is archived (D-DAT-05). */
  const withdrawn = () =>
    addPrice(prisma, {
      service_id: services.HAIRCUT,
      amount: 9000n,
      from: '2026-10-06',
      archived_at: new Date('2026-10-05T09:30:00Z'),
    });

  it('Scenario: History after a withdrawn change — the archived 9,000 first, then the two rows of 2026-09-01', async () => {
    const id = await withdrawn();
    const res = await api.get(ADMIN, historyPath());
    expect(res.status).toBe(200);
    expect(
      res.body.items.map((row: { price_amount: number }) => row.price_amount).slice(0, 1),
    ).toStrictEqual([9000]);
    expect(res.body.items).toHaveLength(3);
    expect(res.body.items[0]).toMatchObject({
      id,
      branch_id: branches.B3,
      location_type: 1,
      employee_id: null,
      effective_from: '2026-10-06',
      effective_to: null,
      archived_at: '2026-10-05T16:00:00+06:30',
    });
    expect(
      res.body.items
        .slice(1)
        .map(
          (row: {
            price_amount: number;
            effective_from: string;
            effective_to: null;
            archived_at: null;
          }) => [row.price_amount, row.effective_from, row.effective_to, row.archived_at],
        )
        .sort(),
    ).toStrictEqual([
      [10000, '2026-09-01', null, null],
      [8000, '2026-09-01', null, null],
    ]);
    expect(res.body.next_cursor).toBeNull();
    expect(typeof res.body.items[0].price_amount).toBe('number');
  });

  it("Scenario: One barber's history — only Ko Aung's 10,000 row", async () => {
    await withdrawn();
    const res = await api.get(ADMIN, historyPath(`&employee_id=${koAung}`));
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      employee_id: koAung,
      price_amount: 10000,
      effective_from: '2026-09-01',
    });
  });

  it('a variant filter keeps one option cell; a location filter keeps the Home rows apart', async () => {
    const res = await api.get(
      ADMIN,
      `/services/${services.HAIR_COLOUR}/prices/history?branch_id=${branches.B3}&service_variant_id=${hairColour.variants.BLACK_SHORT}`,
    );
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      service_variant_id: hairColour.variants.BLACK_SHORT,
      price_amount: 25000,
    });
    expect((await api.get(ADMIN, historyPath('&location_type=2'))).body.items).toStrictEqual([]);
  });

  it('Scenario: Paging — limit 1 gives one row and a cursor; the next page holds the following row', async () => {
    await withdrawn();
    const first = await api.get(ADMIN, historyPath('&limit=1'));
    expect(first.body.items).toHaveLength(1);
    expect(first.body.next_cursor).not.toBeNull();
    const seen = [first.body.items[0].id];
    let cursor: string | null = first.body.next_cursor;
    while (cursor !== null) {
      const page = await api.get(ADMIN, historyPath(`&limit=1&cursor=${cursor}`));
      expect(page.body.items).toHaveLength(1);
      seen.push(page.body.items[0].id);
      cursor = page.body.next_cursor;
    }
    expect(new Set(seen).size).toBe(3);
    expect((await api.get(ADMIN, historyPath('&limit=1&cursor=zzz'))).status).toBe(400);
  });

  it('History reads rows only: reading it changes nothing', async () => {
    const before = await prisma.service_prices.count();
    await api.get(ADMIN, historyPath());
    expect(await prisma.service_prices.count()).toBe(before);
  });
});
