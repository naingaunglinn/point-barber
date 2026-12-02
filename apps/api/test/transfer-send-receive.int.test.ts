import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import {
  type Callers,
  NOW,
  type TransferClient,
  assignmentEnds,
  branches,
  employees,
  products,
  signInPeople,
  t1Body,
  t2Body,
  transferClient,
  written,
} from './builders/transfers.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-transfers tasks 3.1 – 3.5 — send P6.TRF.07 and receive P6.TRF.08 (D-STK-03 · P6-RULE-02 / 03 / 09 / 12 ·
// F-P6-06 · research E7 · owner D4 / D5 · TR2 / TR6 ★ · design D3 · D6 · D7): the story of T1 and T2 in order, then
// the refusals and the repeats. Monday 05/Oct/2026; B3 Pomade 5, Hair colour black 3, Shampoo 3 · B1 Pomade 2.
let s: SeededApp;
let c: TransferClient;
let who: Callers;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = transferClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

interface Dto {
  id: string;
  status: number;
  updated_at: string;
  sent_at: string | null;
  received_at: string | null;
  items: {
    id: string;
    quantity_received: number | null;
    difference: number | null;
    difference_reason: string | null;
    flag: string | null;
  }[];
  totals: { sent: number; received: number | null; short: number; over: number };
  received_by: { display_name: string } | null;
  warnings: { code: string; params: Record<string, unknown> }[];
}
const dto = (res: { body: unknown }) => res.body as Dto;
const at = (time: string) => s.clock?.set(new Date(`2026-10-05T${time}+06:30`));
const draft = async (body: object, caller = who.zaw) => {
  const res = await c.post('/stock-transfers', body, caller);
  expect(res.status).toBe(201);
  return dto(res);
};
const send = (t: { id: string; updated_at: string }, caller = who.zaw) =>
  c.post(`/stock-transfers/${t.id}/send`, { expected_updated_at: t.updated_at }, caller);
const receive = (t: Dto, lines: [number, string?][], caller = who.aung) =>
  c.post(
    `/stock-transfers/${t.id}/receive`,
    {
      items: t.items.map((item, i) => ({
        item_id: item.id,
        quantity_received: lines[i]?.[0] ?? 0,
        difference_reason: lines[i]?.[1],
      })),
    },
    caller,
  );
const level = async (branch: string, product: string) =>
  (
    await s.prisma.branch_stock_levels.findFirst({
      where: { branch_id: branch, product_id: product },
    })
  )?.quantity_on_hand ?? 0;
const movements = (itemId: string) =>
  s.prisma.stock_movements.findMany({ where: { stock_transfer_item_id: itemId } });
const audit = (id: string, action: string) =>
  s.prisma.audit_events.count({ where: { entity_id: id, action } });
const problem = (res: { status: number; body: unknown }) => [
  res.status,
  (res.body as { code: string }).code,
];
const ZAWGYI = 'ျမန္မာ';

let t1: Dto;
let t2: Dto;

describe('add-stock-transfers · inventory · Send moves the stock out of the sending branch', () => {
  it('Scenario: T1 leaves B1 — SENT, one TRANSFER_OUT −5 at B1, Pomade −3, a negative_stock warning', async () => {
    t1 = await draft(t1Body());
    at('10:00:00');
    const res = await send(t1);
    expect(res.status).toBe(200);
    expect(dto(res)).toMatchObject({ status: 2, sent_at: '2026-10-05T10:00:00+06:30' });
    expect(dto(res).warnings).toStrictEqual([
      {
        code: 'negative_stock',
        params: { branch_id: branches.B1, product_id: products.POMADE, quantity_on_hand: -3 },
      },
    ]);
    const [out, ...rest] = await movements(t1.items[0]?.id ?? '');
    expect(rest).toHaveLength(0);
    expect(out).toMatchObject({ movement_type: 2, quantity_delta: -5, branch_id: branches.B1 });
    expect(await level(branches.B1, products.POMADE)).toBe(-3);
    expect(await level(branches.B3, products.POMADE)).toBe(5);
    expect(await audit(t1.id, 'transfer.send')).toBe(1);
  });

  it('Scenario: send twice — 200 with the same sent_at, no new movement, no new audit row', async () => {
    at('10:01:00');
    const res = await send(t1);
    expect(dto(res)).toMatchObject({
      status: 2,
      sent_at: '2026-10-05T10:00:00+06:30',
      warnings: [],
    });
    expect(await movements(t1.items[0]?.id ?? '')).toHaveLength(1);
    expect(await level(branches.B1, products.POMADE)).toBe(-3);
    expect(await audit(t1.id, 'transfer.send')).toBe(1);
  });

  it('Scenario: after sending, edit, replace and cancel are 409 with the correction path', async () => {
    const context = { status: 2, correction_path: 'receive_zero_with_reason' };
    const attempts = [
      c.patch(
        `/stock-transfers/${t1.id}`,
        { notes: 'x', expected_updated_at: t1.updated_at },
        who.zaw,
      ),
      c.put(
        `/stock-transfers/${t1.id}/items`,
        {
          items: [{ product_id: products.POMADE, quantity_sent: 1 }],
          expected_updated_at: t1.updated_at,
        },
        who.zaw,
      ),
      c.post(`/stock-transfers/${t1.id}/cancel`, { reason: 'Too late' }, who.zaw),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(problem(res)).toStrictEqual([409, 'invalid_transition']);
      expect(res.body).toMatchObject({ context });
    }
    expect(await level(branches.B1, products.POMADE)).toBe(-3);
  });

  it('Scenario: T2 leaves B3 — Shampoo 1 and a low_stock warning at the threshold 2; an INACTIVE line adds inactive_product', async () => {
    t2 = await draft(t2Body(), who.hnin);
    at('10:05:00');
    const res = await send(t2, who.hnin);
    expect(dto(res).warnings).toStrictEqual([
      {
        code: 'low_stock',
        params: {
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          quantity_on_hand: 1,
          threshold: 2,
        },
      },
    ]);
    expect(await level(branches.B3, products.SHAMPOO)).toBe(1);
    await s.prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 0 },
    });
    try {
      const inactive = await draft(
        t2Body({ items: [{ product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 1 }] }),
        who.hnin,
      );
      expect(dto(await send(inactive, who.hnin)).warnings).toContainEqual({
        code: 'inactive_product',
        params: { product_id: products.HAIR_COLOUR_BLACK },
      });
    } finally {
      await s.prisma.products.update({
        where: { id: products.HAIR_COLOUR_BLACK },
        data: { status: 1 },
      });
    }
  });

  it('Scenario: no token → 400; a stale token → 409 conflict; a cancelled draft → 409 invalid_transition; nothing written', async () => {
    const t = await draft(t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 1 }] }));
    const before = await written(s.prisma);
    const none = await c.post(`/stock-transfers/${t.id}/send`, {}, who.zaw);
    expect(none.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'expected_updated_at' }],
    });
    expect(
      problem(await send({ id: t.id, updated_at: '2026-10-01T00:00:00+06:30' })),
    ).toStrictEqual([409, 'conflict']);
    expect(await written(s.prisma)).toStrictEqual(before);
    await c.post(`/stock-transfers/${t.id}/cancel`, { reason: 'Not needed' }, who.zaw);
    const cancelled = await send(t);
    expect(problem(cancelled)).toStrictEqual([409, 'invalid_transition']);
    expect(cancelled.body).toMatchObject({ context: { status: 0 } });
  });

  it('Scenario: the receiver moved before sending → 422, T stays DRAFT and no movement is written', async () => {
    const t = await draft(t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 1 }] }));
    await assignmentEnds(s.prisma, employees.E004, branches.B3, '2026-10-04');
    try {
      const before = await written(s.prisma);
      expect(problem(await send(t))).toStrictEqual([422, 'receiver_not_at_branch']);
      expect(await written(s.prisma)).toStrictEqual(before);
    } finally {
      await s.prisma.employee_branches.updateMany({
        where: { employee_id: employees.E004, branch_id: branches.B3 },
        data: { effective_to: null },
      });
    }
    expect(dto(await c.get(`/stock-transfers/${t.id}`, who.zaw)).status).toBe(1);
  });

  it('Scenario: two taps at once — both 200 and exactly one TRANSFER_OUT for the line', async () => {
    const t = await draft(
      t2Body({ items: [{ product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 1 }] }),
      who.hnin,
    );
    const answers = await Promise.all([send(t, who.hnin), send(t, who.hnin)]);
    expect(answers.map((res) => res.status)).toStrictEqual([200, 200]);
    expect(await movements(t.items[0]?.id ?? '')).toHaveLength(1);
  });
});

describe('add-stock-transfers · inventory · Receive moves the arrived stock into the receiving branch', () => {
  it('Scenario: four of five without a reason → 400 reason_required at items[0].difference_reason and T1 stays SENT', async () => {
    const res = await receive(t1, [[4]]);
    expect(problem(res)).toStrictEqual([400, 'reason_required']);
    expect(res.body).toMatchObject({
      errors: [{ field: 'items[0].difference_reason', code: 'reason_required' }],
    });
    expect(dto(await c.get(`/stock-transfers/${t1.id}`, who.aung)).status).toBe(2);
  });

  it('Scenario: a line left out → 400 validation on items; a Zawgyi reason → 400 zawgyi_text; both leave it SENT', async () => {
    const two = await draft(
      t2Body({
        items: [
          { product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 1 },
          { product_id: products.SHAMPOO, quantity_sent: 1 },
        ],
      }),
      who.hnin,
    );
    await send(two, who.hnin);
    const sent = dto(await c.get(`/stock-transfers/${two.id}`, who.hnin));
    const partial = await c.post(
      `/stock-transfers/${two.id}/receive`,
      { items: [{ item_id: sent.items[0]?.id, quantity_received: 1 }] },
      who.htet,
    );
    expect(partial.body).toMatchObject({ code: 'validation', errors: [{ field: 'items' }] });
    const zawgyi = await receive(sent, [[0, ZAWGYI], [1]], who.htet);
    expect(zawgyi.body).toMatchObject({
      code: 'zawgyi_text',
      errors: [{ field: 'items[0].difference_reason' }],
    });
    expect(dto(await c.get(`/stock-transfers/${two.id}`, who.hnin)).status).toBe(2);
  });

  it('Scenario: four of five arrive — RECEIVED, short 1 stays with B1, B3 Pomade 5 + 4 = 9', async () => {
    at('14:30:00');
    const res = await receive(t1, [[4, 'One jar cracked on the way']]);
    expect(res.status).toBe(200);
    expect(dto(res)).toMatchObject({
      status: 3,
      received_at: '2026-10-05T14:30:00+06:30',
      totals: { sent: 5, received: 4, short: 1, over: 0 },
    });
    expect(dto(res).warnings).toStrictEqual([
      { code: 'short_received', params: { item_id: t1.items[0]?.id, short: 1 } },
    ]);
    expect(dto(res).items[0]).toMatchObject({
      quantity_received: 4,
      difference: -1,
      flag: 'short',
    });
    const into = (await movements(t1.items[0]?.id ?? '')).filter((m) => m.movement_type === 3);
    expect(into).toMatchObject([{ quantity_delta: 4, branch_id: branches.B3 }]);
    expect(await level(branches.B3, products.POMADE)).toBe(9);
    expect(await level(branches.B1, products.POMADE)).toBe(-3);
    const row = await s.prisma.audit_events.findFirstOrThrow({
      where: { entity_id: t1.id, action: 'transfer.receive' },
    });
    expect(row.branch_id).toBe(branches.B3);
    expect(row.after_data).toMatchObject({
      items: [{ quantity_received: 4, difference_reason: 'One jar cracked on the way' }],
    });
  });

  it('Scenario: the same tap again → 200, B3 Pomade stays 9; another count → 409; a draft → 409 with its status', async () => {
    at('14:31:00');
    expect(dto(await receive(t1, [[4]])).received_at).toBe('2026-10-05T14:30:00+06:30');
    expect(await level(branches.B3, products.POMADE)).toBe(9);
    expect(await audit(t1.id, 'transfer.receive')).toBe(1);
    const other = await receive(t1, [[5]], who.hnin);
    expect(problem(other)).toStrictEqual([409, 'invalid_transition']);
    expect(other.body).toMatchObject({ context: { status: 3 } });
    const d = await draft(t1Body());
    const early = await receive(d, [[1]]);
    expect(problem(early)).toStrictEqual([409, 'invalid_transition']);
    expect(early.body).toMatchObject({ context: { status: 1 } });
  });

  it('Scenario: three Shampoo arrive at B1 — over 1 with a reason, B1 Shampoo 0 + 3 = 3', async () => {
    at('16:00:00');
    const sent = dto(await c.get(`/stock-transfers/${t2.id}`, who.htet));
    const res = await receive(sent, [[3, 'One more bottle was packed']], who.htet);
    expect(dto(res)).toMatchObject({
      status: 3,
      totals: { sent: 2, received: 3, short: 0, over: 1 },
      received_by: { display_name: 'Ko Htet' },
    });
    expect(dto(res).items[0]).toMatchObject({ difference: 1, flag: 'over' });
    expect(dto(res).warnings).toContainEqual({
      code: 'over_received',
      params: { item_id: sent.items[0]?.id, over: 1 },
    });
    expect(await level(branches.B1, products.SHAMPOO)).toBe(3);
  });

  it('Scenario: nothing arrived — short 5 with a reason, no TRANSFER_IN, B3 stock unchanged; a reason on a matching line is null', async () => {
    const zero = await draft(
      t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 2 }] }),
    );
    await send(zero);
    const b3 = await level(branches.B3, products.POMADE);
    const sent = dto(await c.get(`/stock-transfers/${zero.id}`, who.zaw));
    const res = await receive(sent, [[0, 'Box left on the bus']]);
    expect(dto(res).totals).toMatchObject({ short: 2, received: 0 });
    expect(
      (await movements(sent.items[0]?.id ?? '')).filter((m) => m.movement_type === 3),
    ).toHaveLength(0);
    expect(await level(branches.B3, products.POMADE)).toBe(b3);
    const match = await draft(
      t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 1 }] }),
    );
    await send(match);
    const second = dto(await c.get(`/stock-transfers/${match.id}`, who.zaw));
    expect(
      dto(await receive(second, [[1, 'No difference']])).items[0]?.difference_reason,
    ).toBeNull();
  });

  it('Scenario: two receives at once — both 200 and exactly one TRANSFER_IN for the line', async () => {
    const t = await draft(t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 1 }] }));
    await send(t);
    const sent = dto(await c.get(`/stock-transfers/${t.id}`, who.zaw));
    const answers = await Promise.all([receive(sent, [[1]]), receive(sent, [[1]], who.hnin)]);
    expect(answers.map((res) => res.status)).toStrictEqual([200, 200]);
    expect(
      (await movements(sent.items[0]?.id ?? '')).filter((m) => m.movement_type === 3),
    ).toHaveLength(1);
  });
});

// Task 3.6 — the lock order under load (P6-RULE-02 · design D3): sends and receives in both directions on the same
// level rows at once never deadlock (SQLSTATE 40P01) and leave every cached quantity equal to its ledger. The
// #56 usage route and the in-transit reads (P6.STK.01 `incoming_quantity`, #55 `in_transit_quantity`) are not on
// `main` yet; they join this test with their parts.
describe('add-stock-transfers · inventory · The soak: sends and receives on the same level rows', () => {
  it('Scenario: 30 mixed sends and receives finish without a deadlock and keep the cache equal to the ledger', async () => {
    const drafts = await Promise.all(
      Array.from({ length: 10 }, async (_, i) =>
        i % 2 === 0
          ? draft(
              t1Body({
                items: [
                  { product_id: products.POMADE, quantity_sent: 1 },
                  { product_id: products.SHAMPOO, quantity_sent: 1 },
                ],
              }),
            )
          : draft(
              t2Body({
                items: [
                  { product_id: products.SHAMPOO, quantity_sent: 1 },
                  { product_id: products.POMADE, quantity_sent: 1 },
                ],
              }),
              who.hnin,
            ),
      ),
    );
    const sends = await Promise.all(
      drafts.map((t, i) => send(t, i % 2 === 0 ? who.zaw : who.hnin)),
    );
    expect(sends.map((res) => res.status)).toStrictEqual(Array(10).fill(200));
    const detail = await Promise.all(
      drafts.map((t) => c.get(`/stock-transfers/${t.id}`, who.kyawZin)),
    );
    const mixed = await Promise.all([
      ...detail.slice(0, 5).map((res) => receive(dto(res), [[1], [1]], who.kyawZin)),
      ...detail.slice(5).map((res) => receive(dto(res), [[1], [1]], who.kyawZin)),
      ...Array.from({ length: 10 }, (_, i) =>
        draft(t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 1 }] })).then((t) =>
          send(t, i % 2 === 0 ? who.zaw : who.kyawZin),
        ),
      ),
    ]);
    expect(mixed.map((res) => res.status)).toStrictEqual(Array(20).fill(200));
    const sums = await s.prisma.$queryRaw<{ cached: number; ledger: number }[]>`
      SELECT l.quantity_on_hand AS cached,
             (SELECT coalesce(sum(m.quantity_delta), 0)::int FROM stock_movements m
              WHERE m.branch_id = l.branch_id AND m.product_id = l.product_id) AS ledger
      FROM branch_stock_levels l`;
    expect(sums.filter((row) => row.cached !== row.ledger)).toStrictEqual([]);
  }, 60_000);
});

// Task 3.6 — the in-transit reads with T1 SENT. Both assertions need a part that is not on this branch's base:
// TODO #40 (add-stock-levels-usage task 4.2): `StockLevels.list` is still a `notBuilt` stub, so P6.STK.01 cannot answer
// B3 Pomade 5 with `incoming_quantity` 5; TODO #133 (add-product-catalogue, P6.PRD.06): the archive route (409
// `product_has_stock` with `in_transit_quantity` 5) is on `main` but not yet in this stack. Listed under
// Departures; each becomes a live test once its part is merged into the base.
describe('add-stock-transfers · inventory · Send moves the stock out — T1 is still in transit', () => {
  it.skip('Scenario: In transit, not at B3 yet — B3 Pomade quantity_on_hand 5 and incoming_quantity 5 (needs StockLevels, P6.STK.01)', () => {});
  it.skip('Scenario: The product is still in transit — archiving Pomade is 409 product_has_stock with in_transit_quantity 5 (needs P6.PRD.06)', () => {});
});
