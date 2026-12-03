import { Prisma } from '../src/generated/prisma/client.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PostRequests } from '../src/modules/inventory/index.js';
import {
  type Callers,
  NOW,
  type PurchaseClient,
  archivedSupplier,
  branches,
  line,
  onHand,
  p1Body,
  p2Body,
  p3Body,
  products,
  purchaseClient,
  signInPeople,
  suppliers,
  written,
} from './builders/purchases.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-purchases tasks 2.1 – 2.9 — the draft writes (P6.PUR.02 · 04 · 05 · 06 · 08 · P6-RULE-08 · P6-RULE-12 ·
// owner OPEN-40 (c) · PU2 ★), on P1 – P3 of the story and the clock `2026-10-05T10:00:00+06:30` moved as the
// scenarios name (9:00 AM, 9:15 AM …). A refusal writes nothing: the snapshot of `written()` is compared.
let s: SeededApp;
let c: PurchaseClient;
let who: Callers;

const at = (instant: string) => {
  if (s.clock === undefined) throw new Error('the test application has no fixed clock');
  s.clock.set(new Date(instant));
};
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

type Body = Record<string, unknown> & {
  id: string;
  items: { id: string; quantity: number; line_total_amount: number }[];
};
const create = async (body: object, caller = who.hnin, status = 201) => {
  const res = await c.post('/purchases', body, caller);
  expect(res.status).toBe(status);
  return res.body as Body;
};
const auditRows = (id: string, action?: string) =>
  s.prisma.audit_events.findMany({
    where: { entity_id: id, ...(action === undefined ? {} : { action }) },
    orderBy: { occurred_at: 'asc' },
  });

describe('add-purchases · inventory · Create a draft purchase', () => {
  it('P1 is drafted at 9:00 AM: DRAFT, 85,000, nothing moves, one audit row at B3', async () => {
    at('2026-10-05T09:00:00+06:30');
    const res = await c.post('/purchases', p1Body(), who.hnin);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 1,
      business_date: '2026-10-05',
      total_amount: 85_000,
      supplier: { id: suppliers.SHWE_HLA, name: 'Shwe Hla Trading' },
      invoice_reference: 'INV-0042',
      notes: 'Monthly order',
      created_by: { display_name: expect.any(String) },
      post_requested: null,
      warnings: [],
      actions: { can_edit: true, can_request_post: true, can_post: false, can_cancel: true },
      totals_by_branch: [{ branch_id: branches.B3, line_count: 2, quantity: 13, amount: 85_000 }],
    });
    const items = (res.body as Body).items;
    expect(items.map((item) => item.line_total_amount)).toStrictEqual([45_000, 40_000]);
    expect(await onHand(s.prisma, branches.B3, products.HAIR_COLOUR_BLACK)).toBe(3);
    expect(await onHand(s.prisma, branches.B3, products.SHAMPOO)).toBe(3);
    const rows = await auditRows((res.body as Body).id);
    expect(rows.map((row) => [row.action, row.branch_id, row.entity_type])).toStrictEqual([
      ['purchase.create', branches.B3, 'purchases'],
    ]);
    expect(
      await s.prisma.stock_movements.count({ where: { purchase_item_id: { not: null } } }),
    ).toBe(0);
  });

  it('P2 spans three branches: the audit row has no single branch; a free sample line totals 0', async () => {
    at('2026-10-05T10:30:00+06:30');
    const p2 = await create(p2Body(), who.kyawZin);
    expect(p2.total_amount).toBe(85_000);
    // The lines come back by branch code (B1, B2, B3, B3 — design D8), so the free sample at B2 is second.
    expect(p2.items.map((item) => item.line_total_amount)).toStrictEqual([
      30_000, 0, 30_000, 25_000,
    ]);
    expect((await auditRows(p2.id, 'purchase.create')).map((row) => row.branch_id)).toStrictEqual([
      null,
    ]);
  });

  it('P3 without a supplier is 201 with supplier null and the September warning', async () => {
    at('2026-10-05T10:00:00+06:30');
    const p3 = await create(p3Body(), who.zaw);
    expect(p3).toMatchObject({
      supplier: null,
      business_date: '2026-09-30',
      warnings: [{ code: 'previous_month_pnl', params: { date: '2026-09-30' } }],
    });
  });

  it('no lines: 400 validation for the Admin, nothing created; a branch-scope manager meets the guard first (P1-RULE-11)', async () => {
    const before = await written(s.prisma);
    const res = await c.post('/purchases', p1Body({ items: [] }), who.kyawZin);
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([400, 'validation']);
    // An empty branch list is reachable at company scope only: Ma Hnin gets the guard's 403 before the schema's 400.
    const manager = await c.post('/purchases', p1Body({ items: [] }), who.hnin);
    expect([manager.status, (manager.body as { code: string }).code]).toStrictEqual([
      403,
      'out_of_scope',
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('the quantity limits: 1 and 100,000 are 201; 0 and 100,001 are 400 at items[0].quantity', async () => {
    for (const quantity of [1, 100_000])
      await create(p1Body({ items: [line(branches.B3, products.POMADE, quantity, 1)] }));
    for (const quantity of [0, 100_001]) {
      const res = await c.post(
        '/purchases',
        p1Body({ items: [line(branches.B3, products.POMADE, quantity, 1)] }),
        who.hnin,
      );
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ errors: [{ field: 'items[0].quantity' }] });
    }
  });

  it('a negative cost is 400 at items[0].unit_cost_amount; a total above the wire limit too', async () => {
    const negative = await c.post(
      '/purchases',
      p1Body({ items: [line(branches.B3, products.POMADE, 1, -1)] }),
      who.hnin,
    );
    expect(negative.body).toMatchObject({ errors: [{ field: 'items[0].unit_cost_amount' }] });
    const huge = await c.post(
      '/purchases',
      p1Body({ items: [line(branches.B3, products.POMADE, 2, Number.MAX_SAFE_INTEGER)] }),
      who.hnin,
    );
    expect([huge.status, huge.body]).toMatchObject([
      400,
      { errors: [{ field: 'items[0].unit_cost_amount' }] },
    ]);
  });

  it('the same product twice at one branch is 409 duplicate_line; at two branches it is 201', async () => {
    at('2026-10-05T11:00:00+06:30');
    const before = await written(s.prisma);
    const twice = await c.post(
      '/purchases',
      p1Body({
        items: [
          line(branches.B3, products.SHAMPOO, 1, 5_000),
          line(branches.B3, products.SHAMPOO, 2, 5_000),
        ],
      }),
      who.hnin,
    );
    expect([twice.status, twice.body]).toMatchObject([
      409,
      { code: 'duplicate_line', context: { branch_id: branches.B3, product_id: products.SHAMPOO } },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
    await create(
      p2Body({
        items: [
          line(branches.B1, products.POMADE, 5, 6_000),
          line(branches.B3, products.POMADE, 5, 6_000),
        ],
      }),
      who.kyawZin,
    );
  });

  it('an INACTIVE product is 422 product_inactive, an archived one 422 product_archived', async () => {
    const before = await written(s.prisma);
    await s.prisma.products.update({ where: { id: products.SHAMPOO }, data: { status: 0 } });
    const inactive = await c.post('/purchases', p1Body(), who.hnin);
    await s.prisma.products.update({
      where: { id: products.SHAMPOO },
      data: { status: 1, archived_at: new Date('2026-10-01T09:00:00+06:30') },
    });
    const archived = await c.post('/purchases', p1Body(), who.hnin);
    await s.prisma.products.update({
      where: { id: products.SHAMPOO },
      data: { archived_at: null },
    });
    expect([inactive.status, (inactive.body as { code: string }).code]).toStrictEqual([
      422,
      'product_inactive',
    ]);
    expect([archived.status, (archived.body as { code: string }).code]).toStrictEqual([
      422,
      'product_archived',
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('an archived supplier is 422 supplier_inactive; an unknown supplier, product or branch is 404', async () => {
    const before = await written(s.prisma);
    const golden = await archivedSupplier(s.prisma);
    const archived = await c.post('/purchases', p1Body({ supplier_id: golden }), who.hnin);
    expect([archived.status, (archived.body as { code: string }).code]).toStrictEqual([
      422,
      'supplier_inactive',
    ]);
    for (const body of [
      p1Body({ supplier_id: UNKNOWN_ID }),
      p1Body({ items: [line(branches.B3, UNKNOWN_ID, 1, 1)] }),
      p1Body({ items: [line(UNKNOWN_ID, products.SHAMPOO, 1, 1)] }),
    ]) {
      const res = await c.post('/purchases', body, who.kyawZin);
      expect([res.status, (res.body as { code: string }).code]).toStrictEqual([404, 'not_found']);
    }
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('Zawgyi notes are 400 zawgyi_text at notes; nothing is stored', async () => {
    const before = await written(s.prisma);
    const res = await c.post('/purchases', p1Body({ notes: ZAWGYI }), who.hnin);
    expect([res.status, res.body]).toMatchObject([
      400,
      { code: 'zawgyi_text', errors: [{ field: 'notes' }] },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});

describe('add-purchases · inventory · The purchase date is never in the future and an earlier month warns', () => {
  const dated = (purchasedAt: string) =>
    c.post('/purchases', p3Body({ purchased_at: purchasedAt }), who.zaw);

  it('now is allowed, a minute later is 422 date_in_future', async () => {
    at('2026-10-05T10:00:00+06:30');
    expect((await dated('2026-10-05T10:00:00+06:30')).status).toBe(201);
    const future = await dated('2026-10-05T10:01:00+06:30');
    expect([future.status, (future.body as { code: string }).code]).toStrictEqual([
      422,
      'date_in_future',
    ]);
  });

  it('the last second of September warns, the first of October does not, a 2025 date warns', async () => {
    const september = await dated('2026-09-30T23:59:59+06:30');
    expect(september.body).toMatchObject({
      business_date: '2026-09-30',
      warnings: [{ code: 'previous_month_pnl', params: { date: '2026-09-30' } }],
    });
    const october = await dated('2026-10-01T00:00:00+06:30');
    expect([october.status, (october.body as Body).warnings]).toStrictEqual([201, []]);
    const old = await dated('2025-03-02T10:00:00+06:30');
    expect([old.status, (old.body as Body).warnings]).toMatchObject([
      201,
      [{ code: 'previous_month_pnl' }],
    ]);
  });
});

describe('add-purchases · inventory · Edit a draft header with optimistic concurrency', () => {
  let p1: Body;
  beforeAll(async () => {
    at('2026-10-05T09:00:00+06:30');
    p1 = await create(p1Body());
  });

  it('a new invoice reference at 9:20 AM: 200 with the new updated_at and one audit row', async () => {
    at('2026-10-05T09:20:00+06:30');
    const res = await c.patch(
      `/purchases/${p1.id}`,
      { invoice_reference: 'INV-0043', expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect(res.status).toBe(200);
    expect((res.body as Body).invoice_reference).toBe('INV-0043');
    expect(new Date((res.body as Body).updated_at as string).getTime()).toBe(
      new Date('2026-10-05T09:20:00+06:30').getTime(),
    );
    expect((await auditRows(p1.id, 'purchase.update')).map((row) => row.after_data)).toStrictEqual([
      { invoice_reference: 'INV-0043' },
    ]);
    p1 = res.body as Body;
  });

  it('a stale token is 409 conflict; a missing one is 400; neither writes', async () => {
    const before = await written(s.prisma);
    const stale = await c.patch(
      `/purchases/${p1.id}`,
      { notes: 'x', expected_updated_at: '2026-10-05T09:00:00.000+06:30' },
      who.hnin,
    );
    expect([stale.status, (stale.body as { code: string }).code]).toStrictEqual([409, 'conflict']);
    expect((await c.patch(`/purchases/${p1.id}`, { notes: 'x' }, who.hnin)).status).toBe(400);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('a body that changes nothing is 200 and writes nothing, not even an audit row', async () => {
    const before = await written(s.prisma);
    const res = await c.patch(
      `/purchases/${p1.id}`,
      { invoice_reference: 'INV-0043', expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect([res.status, (res.body as Body).updated_at]).toStrictEqual([200, p1.updated_at]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('the supplier can be cleared and an archived one is refused', async () => {
    at('2026-10-05T09:25:00+06:30');
    const golden = await archivedSupplier(s.prisma);
    const refused = await c.patch(
      `/purchases/${p1.id}`,
      { supplier_id: golden, expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect((refused.body as { code: string }).code).toBe('supplier_inactive');
    const cleared = await c.patch(
      `/purchases/${p1.id}`,
      { supplier_id: null, expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect([cleared.status, (cleared.body as Body).supplier]).toStrictEqual([200, null]);
    p1 = cleared.body as Body;
  });

  it('the date edit: 30/Sep warns, a future date is 422', async () => {
    at('2026-10-05T09:30:00+06:30');
    const september = await c.patch(
      `/purchases/${p1.id}`,
      { purchased_at: '2026-09-30T18:00:00+06:30', expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect(september.body).toMatchObject({
      business_date: '2026-09-30',
      warnings: [{ code: 'previous_month_pnl', params: { date: '2026-09-30' } }],
    });
    p1 = september.body as Body;
    const future = await c.patch(
      `/purchases/${p1.id}`,
      { purchased_at: '2026-10-05T09:31:00+06:30', expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect((future.body as { code: string }).code).toBe('date_in_future');
  });
});

describe('add-purchases · inventory · Replace the draft lines by id', () => {
  let p1: Body;
  beforeAll(async () => {
    at('2026-10-05T09:00:00+06:30');
    p1 = await create(p1Body());
  });

  it('Shampoo replaced by Pomade: L2 is deleted, the total is 69,000, one audit row holds every line', async () => {
    at('2026-10-05T09:40:00+06:30');
    const [l1, l2] = p1.items;
    if (l1 === undefined || l2 === undefined) throw new Error('P1 has two lines');
    const res = await c.put(
      `/purchases/${p1.id}/items`,
      {
        items: [
          line(branches.B3, products.HAIR_COLOUR_BLACK, 5, 9_000, { id: l1.id }),
          line(branches.B3, products.POMADE, 4, 6_000),
        ],
        expected_updated_at: p1.updated_at,
      },
      who.hnin,
    );
    expect(res.status).toBe(200);
    expect((res.body as Body).total_amount).toBe(69_000);
    expect((res.body as Body).items.map((item) => item.id)).toContain(l1.id);
    expect((res.body as Body).items.map((item) => item.id)).not.toContain(l2.id);
    expect(await s.prisma.purchase_items.count({ where: { id: l2.id } })).toBe(0);
    const [row] = await auditRows(p1.id, 'purchase.update_items');
    const items = (data: unknown) => (data as { items: { id: string }[] }).items.map((i) => i.id);
    expect(items(row?.before_data)).toStrictEqual([l1.id, l2.id]);
    expect(items(row?.after_data)).toHaveLength(2);
    expect(items(row?.after_data)).toContain(l1.id);
    p1 = res.body as Body;
  });

  it('a quantity changed in place keeps the line id; a swap of products between kept lines is accepted', async () => {
    at('2026-10-05T09:45:00+06:30');
    const [a, b] = p1.items;
    if (a === undefined || b === undefined) throw new Error('two lines');
    const res = await c.put(
      `/purchases/${p1.id}/items`,
      {
        items: [
          line(branches.B3, products.POMADE, 6, 6_000, { id: a.id }),
          line(branches.B3, products.HAIR_COLOUR_BLACK, 5, 9_000, { id: b.id }),
        ],
        expected_updated_at: p1.updated_at,
      },
      who.hnin,
    );
    expect(res.status).toBe(200);
    expect((res.body as Body).items.map((item) => item.id).sort()).toStrictEqual(
      [a.id, b.id].sort(),
    );
    p1 = res.body as Body;
  });

  it('a line of another purchase is 400 at items[0].id; an empty list is 400; a stale token is 409', async () => {
    at('2026-10-05T11:00:00+06:30');
    const other = await create(p2Body(), who.kyawZin);
    at('2026-10-05T09:50:00+06:30');
    const before = await written(s.prisma);
    const foreign = await c.put(
      `/purchases/${p1.id}/items`,
      {
        items: [line(branches.B3, products.POMADE, 1, 1, { id: other.items[0]?.id })],
        expected_updated_at: p1.updated_at,
      },
      who.hnin,
    );
    expect([foreign.status, foreign.body]).toMatchObject([
      400,
      { errors: [{ field: 'items[0].id' }] },
    ]);
    expect(
      (
        await c.put(
          `/purchases/${p1.id}/items`,
          { items: [], expected_updated_at: p1.updated_at },
          who.hnin,
        )
      ).status,
    ).toBe(400);
    const stale = await c.put(
      `/purchases/${p1.id}/items`,
      {
        items: [line(branches.B3, products.POMADE, 1, 1)],
        expected_updated_at: '2026-10-05T09:00:00.000+06:30',
      },
      who.hnin,
    );
    expect([stale.status, (stale.body as { code: string }).code]).toStrictEqual([409, 'conflict']);
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});

describe('add-purchases · inventory · Cancel a draft and the later states', () => {
  it('Ma Hnin cancels a duplicate draft at 9:30 AM; again is 200 with no new audit row; a blank reason is 400', async () => {
    at('2026-10-05T09:00:00+06:30');
    const copy = await create(p1Body());
    at('2026-10-05T09:30:00+06:30');
    const blank = await c.post(`/purchases/${copy.id}/cancel`, { reason: '   ' }, who.hnin);
    expect([blank.status, (blank.body as { code: string }).code]).toStrictEqual([
      400,
      'reason_required',
    ]);
    const res = await c.post(`/purchases/${copy.id}/cancel`, { reason: 'Entered twice' }, who.hnin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 0, actions: { can_edit: false } });
    expect(new Date((res.body as { cancelled_at: string }).cancelled_at).getTime()).toBe(
      new Date('2026-10-05T09:30:00+06:30').getTime(),
    );
    const [row] = await auditRows(copy.id, 'purchase.cancel');
    expect(row?.reason).toBe('Entered twice');
    const again = await c.post(`/purchases/${copy.id}/cancel`, { reason: 'x' }, who.hnin);
    expect(again.status).toBe(200);
    expect(await auditRows(copy.id, 'purchase.cancel')).toHaveLength(1);
    // The cancelled copy answers 409 with context.status 0 to an edit, a replace and a send to admin.
    const edit = await c.patch(
      `/purchases/${copy.id}`,
      { notes: 'x', expected_updated_at: (res.body as Body).updated_at },
      who.hnin,
    );
    const replace = await c.put(
      `/purchases/${copy.id}/items`,
      {
        items: [line(branches.B3, products.POMADE, 1, 1)],
        expected_updated_at: (res.body as Body).updated_at,
      },
      who.hnin,
    );
    const send = await c.post(`/purchases/${copy.id}/request-post`, {}, who.hnin);
    for (const answer of [edit, replace, send]) {
      expect([answer.status, answer.body]).toMatchObject([
        409,
        { code: 'invalid_transition', context: { status: 0 } },
      ]);
    }
  });

  it('a cancel with a Zawgyi reason is 400 zawgyi_text and the draft stays', async () => {
    at('2026-10-05T09:00:00+06:30');
    const draft = await create(p1Body());
    const res = await c.post(`/purchases/${draft.id}/cancel`, { reason: ZAWGYI }, who.hnin);
    expect([res.status, res.body]).toMatchObject([
      400,
      { code: 'zawgyi_text', errors: [{ field: 'reason' }] },
    ]);
    expect((await s.prisma.purchases.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe(
      1,
    );
  });
});

describe('add-purchases · inventory · Send to admin marks the draft without changing it', () => {
  const standing = async (): Promise<string[]> =>
    (
      await s.prisma.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT p.id::text AS id FROM purchases p WHERE ${PostRequests.standingFilter('p')}`,
      )
    ).map((row) => row.id);

  it('P1 sent at 9:15 AM: post_requested is { 9:15, Ma Hnin }, updated_at stays, the filter lists it', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = await create(p1Body());
    at('2026-10-05T09:15:00+06:30');
    const res = await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    expect(res.status).toBe(200);
    const body = res.body as Body & {
      post_requested: { at: string; by: { display_name: string } };
    };
    expect(new Date(body.post_requested.at).getTime()).toBe(
      new Date('2026-10-05T09:15:00+06:30').getTime(),
    );
    expect(body.updated_at).toBe(p1.updated_at);
    expect(await standing()).toContain(p1.id);
    // Again at 9:40 AM: another audit row, the latest request shows.
    at('2026-10-05T09:40:00+06:30');
    const again = await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    expect(new Date((again.body as typeof body).post_requested.at).getTime()).toBe(
      new Date('2026-10-05T09:40:00+06:30').getTime(),
    );
    expect(await auditRows(p1.id, 'purchase.request_post')).toHaveLength(2);
    // An edit at 9:50 AM takes the request back: the draft leaves the filter until it is sent again.
    at('2026-10-05T09:50:00+06:30');
    const edited = await c.patch(
      `/purchases/${p1.id}`,
      { notes: 'Changed', expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect((edited.body as Body).post_requested).toBeNull();
    expect(await standing()).not.toContain(p1.id);
    // A request made in the very instant of the edit is not older than it (the clock is read after the lock).
    const same = await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    expect((same.body as Body).post_requested).not.toBeNull();
    expect(await standing()).toContain(p1.id);
  });

  it('the Admin sends a draft of his own and a CANCELLED one answers 409', async () => {
    at('2026-10-05T10:30:00+06:30');
    const p2 = await create(p2Body(), who.kyawZin);
    expect((await c.post(`/purchases/${p2.id}/request-post`, {}, who.kyawZin)).status).toBe(200);
    await c.post(`/purchases/${p2.id}/cancel`, { reason: 'Entered twice' }, who.kyawZin);
    expect((await c.post(`/purchases/${p2.id}/request-post`, {}, who.kyawZin)).status).toBe(409);
    expect(await standing()).not.toContain(p2.id);
  });
});
