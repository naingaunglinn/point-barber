import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Callers,
  NOW,
  type PurchaseClient,
  branches,
  p1Body,
  p2Body,
  p3Body,
  productPurchaseCategory,
  purchaseClient,
  signInPeople,
  suppliers,
  written,
} from './builders/purchases.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-purchases tasks 4.1 – 4.4 — the two purchase reads (P6.PUR.01 · P6.PUR.03 · P6-RULE-01 · P6-RULE-08 ·
// API-PERM-03 · API-DATA-05 · owner D3 · PU10 ★) on P1 – P3 of the story and the clock `2026-10-05T10:00:00+06:30`
// moved as the scenarios name. A read writes nothing. The posted-state reads come last: they post P2.

interface ListItem {
  id: string;
  status: number;
  branch_ids: string[];
  line_count: number;
  total_amount: number | null;
  partial_view: boolean;
  business_date: string;
  post_requested_at: string | null;
  posted_at: string | null;
  supplier: { id: string; name: string } | null;
  invoice_reference: string | null;
  created_by: { display_name: string };
}
interface Page {
  items: ListItem[];
  next_cursor: string | null;
  total: number;
}
interface Detail {
  id: string;
  updated_at: string;
  status: number;
  items: { branch_id: string; line_total_amount: number; product: { id: string } }[];
  totals_by_branch: {
    branch_id: string;
    line_count: number;
    quantity: number;
    amount: number;
    expense_id: string | null;
  }[];
  other_branches: { branch_id: string; line_count: number }[];
  partial_view: boolean;
  total_amount: number | null;
  actions: Record<string, boolean>;
  post_requested: { at: string; by: { display_name: string } } | null;
  posted_at: string | null;
  posted_by: { display_name: string } | null;
  warnings: unknown[];
}

let s: SeededApp;
let c: PurchaseClient;
let who: Callers;
let p1: string;
let p2: string;
let p3: string;
let copy: string;

const at = (instant: string) => s.clock?.set(new Date(instant));
const codeOf = (res: { body: unknown }) => (res.body as { code: string }).code;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await productPurchaseCategory(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
  const created = async (body: object, caller: { cookie: string }) =>
    ((await c.post('/purchases', body, caller)).body as { id: string; updated_at: string }).id;
  at('2026-10-05T09:00:00+06:30');
  p1 = await created(p1Body(), who.hnin);
  at('2026-10-05T09:15:00+06:30');
  await c.post(`/purchases/${p1}/request-post`, {}, who.hnin);
  at('2026-10-05T09:30:00+06:30');
  copy = await created(p1Body(), who.hnin);
  await c.post(`/purchases/${copy}/cancel`, { reason: 'Entered twice' }, who.hnin);
  at('2026-10-05T10:00:00+06:30');
  p3 = await created(p3Body(), who.zaw);
  at('2026-10-05T10:30:00+06:30');
  p2 = await created(p2Body(), who.kyawZin);
}, 90_000);
afterAll(() => s.close());

const list = async (query: string, caller = who.kyawZin) => {
  const res = await c.get(`/purchases${query}`, caller);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Page;
};
const ids = (page: Page) => page.items.map((item) => item.id);

describe('add-purchases · inventory · The purchases list (P6.PUR.01)', () => {
  it('lists DRAFT and POSTED by default, newest purchase date first; a cancelled one only on request', async () => {
    const page = await list('');
    // P2 05/Oct 10:30 AM · P1 05/Oct 8:30 AM · P3 30/Sep 6:00 PM
    expect(ids(page)).toStrictEqual([p2, p1, p3]);
    expect(page.total).toBe(3);
    expect(page.next_cursor).toBeNull();
    expect(ids(await list('?status=0'))).toStrictEqual([copy]);
    // P1 and its cancelled copy share a purchase date: the later id (the copy) comes first.
    expect(ids(await list('?status=0&status=1'))).toStrictEqual([p2, copy, p1, p3]);
  });

  it('a row carries supplier, invoice, dates, branches, lines, total and the creator', async () => {
    const page = await list('?q=inv-0042');
    expect(page.items).toStrictEqual([
      {
        id: p1,
        status: 1,
        supplier: { id: suppliers.SHWE_HLA, name: 'Shwe Hla Trading' },
        invoice_reference: 'INV-0042',
        purchased_at: '2026-10-05T08:30:00+06:30',
        business_date: '2026-10-05',
        branch_ids: [branches.B3],
        line_count: 2,
        total_amount: 85_000,
        partial_view: false,
        created_by: { user_id: expect.any(String), display_name: expect.any(String) },
        post_requested_at: '2026-10-05T09:15:00+06:30',
        posted_at: null,
      },
    ]);
  });

  it('Waiting to post: P1 with the request time and 85,000; an edit takes it back', async () => {
    const page = await list('?post_requested=true');
    expect(
      page.items.map((item) => [item.id, item.post_requested_at, item.total_amount]),
    ).toStrictEqual([[p1, '2026-10-05T09:15:00+06:30', 85_000]]);
    // post_requested=false is no filter: every draft is listed.
    expect(await list('?post_requested=false')).toMatchObject({ total: 3 });
  });

  it('q matches the invoice or the supplier name anywhere, any case; a wildcard is text', async () => {
    expect(ids(await list('?q=SHWE'))).toStrictEqual([p2, p1]);
    expect(ids(await list('?q=0042'))).toStrictEqual([p1]);
    expect((await list('?q=%25')).total).toBe(0);
    expect((await list('?q=_')).total).toBe(0);
  });

  it('from / to compare the business date: September is P3, 30/Sep', async () => {
    const page = await list('?from=2026-09-01&to=2026-09-30');
    expect(page.items.map((item) => [item.id, item.business_date])).toStrictEqual([
      [p3, '2026-09-30'],
    ]);
    expect(ids(await list('?from=2026-10-01'))).toStrictEqual([p2, p1]);
    expect(ids(await list('?to=2026-09-29'))).toStrictEqual([]);
  });

  it('to before from is 400 validation (end_before_start); an unknown status is 400', async () => {
    const res = await c.get('/purchases?from=2026-10-05&to=2026-10-04', who.kyawZin);
    expect([res.status, codeOf(res)]).toStrictEqual([400, 'validation']);
    expect((await c.get('/purchases?status=7', who.kyawZin)).status).toBe(400);
  });

  it('branch_id and supplier_id keep the purchases with a line at that branch / of that supplier', async () => {
    expect(ids(await list(`?branch_id=${branches.B1}`))).toStrictEqual([p2, p3]);
    expect(ids(await list(`?branch_id=${branches.B2}`))).toStrictEqual([p2]);
    expect(ids(await list(`?supplier_id=${suppliers.SHWE_HLA}`))).toStrictEqual([p2, p1]);
  });

  it('a branch-scope manager sees only the purchases with a line in scope; B2 is an empty page, not an error', async () => {
    // Ko Zaw (B1): P2 and his own P3 — never P1, which has no B1 line.
    expect(ids(await list('', who.zaw))).toStrictEqual([p2, p3]);
    const outside = await list(`?branch_id=${branches.B2}`, who.zaw);
    expect(outside).toStrictEqual({ items: [], next_cursor: null, total: 0 });
    // Ma Hnin (B3): P1 and P2.
    expect(ids(await list('', who.hnin))).toStrictEqual([p2, p1]);
  });

  it('a partly visible purchase: Ko Zaw sees P2 with all its branches, 4 lines and no total', async () => {
    const page = await list('', who.zaw);
    const row = page.items.find((item) => item.id === p2);
    expect(row).toMatchObject({
      branch_ids: [branches.B1, branches.B2, branches.B3].sort(),
      line_count: 4,
      partial_view: true,
      total_amount: null,
    });
    expect(page.items.find((item) => item.id === p3)).toMatchObject({
      partial_view: false,
      total_amount: 18_000,
    });
    // The Admin sees P2 whole.
    expect((await list('')).items.find((item) => item.id === p2)).toMatchObject({
      partial_view: false,
      total_amount: 85_000,
    });
  });

  it('sorts and keyset pages: limit=1 walks every row once, in each sort', async () => {
    const walk = async (sort: string) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let guard = 0; guard < 5; guard += 1) {
        const page: Page = await list(
          `?sort=${sort}&limit=1${cursor === null ? '' : `&cursor=${cursor}`}`,
        );
        expect(page.total).toBe(3);
        seen.push(...ids(page));
        cursor = page.next_cursor;
        if (cursor === null) break;
      }
      return seen;
    };
    expect(await walk('-purchased_at')).toStrictEqual([p2, p1, p3]);
    expect(await walk('purchased_at')).toStrictEqual([p3, p1, p2]);
    // Created: P1 9:00 · P3 10:00 · P2 10:30 — newest first.
    expect(await walk('-created_at')).toStrictEqual([p2, p3, p1]);
  });

  it('limit 101 and a bad cursor are 400; a caller with no purchase code is 403 forbidden with the code', async () => {
    expect((await c.get('/purchases?limit=101', who.kyawZin)).status).toBe(400);
    expect((await c.get('/purchases?cursor=not-a-cursor', who.kyawZin)).status).toBe(400);
    const barber = await c.get('/purchases', who.aung);
    expect([
      barber.status,
      codeOf(barber),
      (barber.body as { context: unknown }).context,
    ]).toStrictEqual([403, 'forbidden', { required: 'purchase.view' }]);
  });

  it('a read writes nothing', async () => {
    const before = await written(s.prisma);
    await list('');
    await c.get(`/purchases/${p1}`, who.kyawZin);
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});

describe('add-purchases · inventory · Read one purchase (P6.PUR.03)', () => {
  const get = async (id: string, caller = who.kyawZin) => {
    const res = await c.get(`/purchases/${id}`, caller);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as Detail;
  };

  it('U Kyaw Zin opens P2: totals per branch B1 / B2 / B3, 85,000 and every action', async () => {
    const p = await get(p2);
    expect(p.totals_by_branch).toStrictEqual([
      { branch_id: branches.B1, line_count: 1, quantity: 5, amount: 30_000, expense_id: null },
      { branch_id: branches.B2, line_count: 1, quantity: 1, amount: 0, expense_id: null },
      { branch_id: branches.B3, line_count: 2, quantity: 10, amount: 55_000, expense_id: null },
    ]);
    expect(p.total_amount).toBe(85_000);
    expect(p.actions).toStrictEqual({
      can_edit: true,
      can_request_post: true,
      can_post: true,
      can_cancel: true,
    });
    expect([p.partial_view, p.other_branches, p.warnings]).toStrictEqual([false, [], []]);
    // The lines are ordered by branch code, then creation.
    expect(p.items.map((item) => item.branch_id)).toStrictEqual([
      branches.B1,
      branches.B2,
      branches.B3,
      branches.B3,
    ]);
  });

  it('Ma Hnin opens her draft: she may edit, send and cancel but not post; the request shows', async () => {
    const p = await get(p1, who.hnin);
    expect(p.actions).toStrictEqual({
      can_edit: true,
      can_request_post: true,
      can_post: false,
      can_cancel: true,
    });
    expect(p.post_requested).toMatchObject({ at: '2026-10-05T09:15:00+06:30' });
    expect(p.post_requested?.by.display_name).not.toBe('');
    expect(p.posted_at).toBeNull();
  });

  it('Ko Zaw opens P2 partly: his B1 line, the others counted, no total, no action', async () => {
    const p = await get(p2, who.zaw);
    expect(p).toMatchObject({
      partial_view: true,
      total_amount: null,
      totals_by_branch: [
        { branch_id: branches.B1, line_count: 1, quantity: 5, amount: 30_000, expense_id: null },
      ],
      actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
    });
    expect(p.items.map((item) => [item.branch_id, item.line_total_amount])).toStrictEqual([
      [branches.B1, 30_000],
    ]);
    expect(p.other_branches).toStrictEqual(
      [
        { branch_id: branches.B2, line_count: 1 },
        { branch_id: branches.B3, line_count: 2 },
      ].sort((a, b) => a.branch_id.localeCompare(b.branch_id)),
    );
  });

  it('Ma Hnin sees P2 at B3 only, with the cost of the B3 lines and no total', async () => {
    const p = await get(p2, who.hnin);
    expect(p.items.map((item) => item.branch_id)).toStrictEqual([branches.B3, branches.B3]);
    expect([p.total_amount, p.totals_by_branch.map((total) => total.amount)]).toStrictEqual([
      null,
      [55_000],
    ]);
  });

  it('no line in scope is 404, an unknown or malformed id is 404, a caller with no code is 403', async () => {
    const outside = await c.get(`/purchases/${p1}`, who.zaw);
    expect([outside.status, codeOf(outside)]).toStrictEqual([404, 'not_found']);
    expect((await c.get('/purchases/not-a-uuid', who.kyawZin)).status).toBe(404);
    expect(
      (await c.get('/purchases/019a0000-0000-7000-8000-000000000000', who.kyawZin)).status,
    ).toBe(404);
    const barber = await c.get(`/purchases/${p1}`, who.aung);
    expect([barber.status, codeOf(barber)]).toStrictEqual([403, 'forbidden']);
    // A cancelled purchase is still readable by its id (status 0).
    expect((await get(copy, who.hnin)).status).toBe(0);
  });

  it('a posted purchase links the expense of each branch, B2 none, and every action is false', async () => {
    at('2026-10-05T11:00:00+06:30');
    const draft = await get(p2);
    const posted = await c.post(
      `/purchases/${p2}/post`,
      { expected_total_amount: 85_000, expected_updated_at: draft.updated_at },
      who.kyawZin,
    );
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    const p = await get(p2);
    const expenses = await s.prisma.expenses.findMany({ where: { purchase_id: p2 } });
    const expenseOf = (branch: string) =>
      expenses.find((row) => row.branch_id === branch)?.id ?? null;
    expect(p.status).toBe(2);
    expect(p.totals_by_branch.map((total) => [total.branch_id, total.expense_id])).toStrictEqual([
      [branches.B1, expenseOf(branches.B1)],
      [branches.B2, null],
      [branches.B3, expenseOf(branches.B3)],
    ]);
    expect(expenseOf(branches.B1)).not.toBeNull();
    expect(p.actions).toStrictEqual({
      can_edit: false,
      can_request_post: false,
      can_post: false,
      can_cancel: false,
    });
    expect(p.posted_at).toBe('2026-10-05T11:00:00+06:30');
    expect(p.posted_by?.display_name).not.toBe('');
    // Ko Zaw's partial view of the posted purchase links his own branch's expense only.
    const partial = await get(p2, who.zaw);
    expect(partial.totals_by_branch).toStrictEqual([
      {
        branch_id: branches.B1,
        line_count: 1,
        quantity: 5,
        amount: 30_000,
        expense_id: expenseOf(branches.B1),
      },
    ]);
  });
});
