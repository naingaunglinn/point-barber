import { EmployeeStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import {
  type Callers,
  NOW,
  type TransferClient,
  branches,
  employees,
  products,
  signInPeople,
  t1Body,
  t2Body,
  transferClient,
  written,
} from './builders/transfers.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-transfers tasks 2.1 – 2.7 — the draft writes P6.TRF.03 / 05 / 06 / 09 (Part 6 §12 · P6-RULE-09 / 12 ·
// owner OPEN-40 (c) · TR5 ★ · design D3 · D5): create, header edit with `expected_updated_at`, replace by id with the
// full audit diff, cancel with a reason, and the answer for a CANCELLED draft. Monday 05/Oct/2026 10:00 AM MMT.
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
  items: {
    id: string;
    product: { id: string };
    quantity_sent: number;
    quantity_received: number | null;
  }[];
  receiver_employee: { id: string; display_name: string } | null;
  receiver_type: number;
  notes: string | null;
  cancelled_at: string | null;
  can_receive: boolean;
  actions: { can_edit: boolean; can_send: boolean; can_cancel: boolean };
}
const dto = (res: { body: unknown }) => res.body as Dto;
const draft = async (body: object = t1Body(), caller = who.zaw) => {
  const res = await c.post('/stock-transfers', body, caller);
  expect(res.status).toBe(201);
  return dto(res);
};
const audit = (entityId: string, action: string) =>
  s.prisma.audit_events.findMany({ where: { entity_id: entityId, action } });
const level = async (branch: string, product: string) =>
  (
    await s.prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branch, product_id: product },
    })
  ).quantity_on_hand;
const refused = (res: { status: number; body: unknown }, status: number, code: string) =>
  expect([res.status, (res.body as { code: string }).code]).toStrictEqual([status, code]);
const ZAWGYI = 'ျမန္မာ';

describe('add-stock-transfers · inventory · Create a draft transfer', () => {
  it('Scenario: T1 is drafted — 201 DRAFT, one line, no stock moved, one audit row at B1', async () => {
    s.clock?.set(new Date('2026-10-05T09:30:00+06:30'));
    const t1 = await draft();
    expect(t1).toMatchObject({
      status: 1,
      notes: 'For the weekend',
      can_receive: false,
      actions: { can_edit: true, can_send: true, can_cancel: true },
      receiver_employee: { id: employees.E004, display_name: 'Ko Aung' },
    });
    expect(t1.items).toMatchObject([
      { product: { id: products.POMADE }, quantity_sent: 5, quantity_received: null },
    ]);
    expect(await level(branches.B1, products.POMADE)).toBe(2);
    const rows = await audit(t1.id, 'transfer.create');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.branch_id).toBe(branches.B1);
    s.clock?.set(NOW);
  });

  it.each([
    ['no line', { items: [] }, { field: 'items', code: 'too_small' }],
    [
      'quantity 0',
      { items: [{ product_id: products.POMADE, quantity_sent: 0 }] },
      { field: 'items[0].quantity_sent', code: 'too_small', params: { minimum: 1 } },
    ],
    [
      'type 2 with a receiver',
      { receiver_type: 2 },
      { field: 'receiver_employee_id', code: 'invalid_value' },
    ],
    [
      'type 1 without a receiver',
      { receiver_employee_id: null },
      { field: 'receiver_employee_id', code: 'invalid_value' },
    ],
  ])('Scenario: %s → 400 validation, nothing created', async (_name, over, error) => {
    const before = await written(s.prisma);
    const res = await c.post('/stock-transfers', t1Body(over), who.zaw);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [error] });
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('Scenario: B1 to B1 → 422 same_branch', async () => {
    refused(
      await c.post('/stock-transfers', t1Body({ to_branch_id: branches.B1 }), who.zaw),
      422,
      'same_branch',
    );
  });

  it('Scenario: a barber of another branch, and an inactive employee → 422 receiver_not_at_branch', async () => {
    refused(
      await c.post('/stock-transfers', t1Body({ receiver_employee_id: employees.E006 }), who.zaw),
      422,
      'receiver_not_at_branch',
    );
    await s.prisma.employees.update({
      where: { id: employees.E005 },
      data: { status: EmployeeStatus.INACTIVE },
    });
    try {
      refused(
        await c.post('/stock-transfers', t1Body({ receiver_employee_id: employees.E005 }), who.zaw),
        422,
        'receiver_not_at_branch',
      );
    } finally {
      await s.prisma.employees.update({
        where: { id: employees.E005 },
        data: { status: EmployeeStatus.ACTIVE },
      });
    }
  });

  it('Scenario: Pomade twice → 409 duplicate_line; unknown product, branch or employee → 404', async () => {
    const twice = {
      items: [
        { product_id: products.POMADE, quantity_sent: 2 },
        { product_id: products.POMADE, quantity_sent: 3 },
      ],
    };
    const res = await c.post('/stock-transfers', t1Body(twice), who.zaw);
    refused(res, 409, 'duplicate_line');
    expect(res.body).toMatchObject({ context: { product_id: products.POMADE } });
    for (const over of [
      { items: [{ product_id: UNKNOWN_ID, quantity_sent: 1 }] },
      { to_branch_id: UNKNOWN_ID },
      { receiver_employee_id: UNKNOWN_ID },
    ]) {
      refused(await c.post('/stock-transfers', t1Body(over), who.kyawZin), 404, 'not_found');
    }
  });

  it('Scenario: an archived product → 422; an INACTIVE one → 201', async () => {
    await s.prisma.products.update({
      where: { id: products.SHAMPOO },
      data: { archived_at: new Date('2026-10-03T09:00:00+06:30') },
    });
    try {
      refused(await c.post('/stock-transfers', t2Body(), who.hnin), 422, 'product_archived');
    } finally {
      await s.prisma.products.update({
        where: { id: products.SHAMPOO },
        data: { archived_at: null },
      });
    }
    await s.prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 0 },
    });
    try {
      const body = t2Body({
        items: [{ product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 3 }],
      });
      expect((await c.post('/stock-transfers', body, who.hnin)).status).toBe(201);
    } finally {
      await s.prisma.products.update({
        where: { id: products.HAIR_COLOUR_BLACK },
        data: { status: 1 },
      });
    }
  });

  it('Zawgyi in the notes → 400 zawgyi_text and nothing stored', async () => {
    const res = await c.post('/stock-transfers', t1Body({ notes: ZAWGYI }), who.zaw);
    refused(res, 400, 'zawgyi_text');
    expect(res.body).toMatchObject({ errors: [{ field: 'notes', code: 'zawgyi_text' }] });
  });
});

describe('add-stock-transfers · inventory · Edit a draft header with optimistic concurrency', () => {
  it('Scenario: name another receiver → 200 and a later updated_at; a stale token → 409 conflict', async () => {
    const t1 = await draft();
    s.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const res = await c.patch(
      `/stock-transfers/${t1.id}`,
      { receiver_employee_id: employees.E005, expected_updated_at: t1.updated_at },
      who.zaw,
    );
    expect(res.status).toBe(200);
    expect(dto(res)).toMatchObject({ receiver_employee: { display_name: 'Ko Min' } });
    expect(dto(res).updated_at > t1.updated_at).toBe(true);
    const stale = await c.patch(
      `/stock-transfers/${t1.id}`,
      { receiver_employee_id: employees.E004, expected_updated_at: t1.updated_at },
      who.zaw,
    );
    refused(stale, 409, 'conflict');
    expect(
      dto(await c.get(`/stock-transfers/${t1.id}`, who.zaw)).receiver_employee?.display_name,
    ).toBe('Ko Min');
    expect((await audit(t1.id, 'transfer.update')).length).toBe(1);
    s.clock?.set(NOW);
  });

  it('Scenario: the token is required; a name is refused for all staff; switching to type 2 clears the receiver', async () => {
    const t1 = await draft();
    const missing = await c.patch(`/stock-transfers/${t1.id}`, { notes: 'x' }, who.zaw);
    expect(missing.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'expected_updated_at' }],
    });
    const to = await c.patch(
      `/stock-transfers/${t1.id}`,
      { to_branch_id: branches.B1, expected_updated_at: t1.updated_at },
      who.zaw,
    );
    refused(to, 422, 'same_branch');
    s.clock?.set(new Date('2026-10-05T10:06:00+06:30'));
    const all = await c.patch(
      `/stock-transfers/${t1.id}`,
      { receiver_type: 2, expected_updated_at: t1.updated_at },
      who.zaw,
    );
    expect(dto(all)).toMatchObject({ receiver_type: 2, receiver_employee: null });
    s.clock?.set(NOW);
  });

  it('Scenario: notes only does not re-check the receiver, and a change of nothing writes nothing', async () => {
    const t1 = await draft();
    await s.prisma.employees.update({
      where: { id: employees.E004 },
      data: { status: EmployeeStatus.INACTIVE },
    });
    try {
      s.clock?.set(new Date('2026-10-05T10:07:00+06:30'));
      const notes = await c.patch(
        `/stock-transfers/${t1.id}`,
        { notes: 'Box at the desk', expected_updated_at: t1.updated_at },
        who.zaw,
      );
      expect([notes.status, dto(notes).notes]).toStrictEqual([200, 'Box at the desk']);
      const same = await c.patch(
        `/stock-transfers/${t1.id}`,
        { notes: 'Box at the desk', expected_updated_at: dto(notes).updated_at },
        who.zaw,
      );
      expect(dto(same).updated_at).toBe(dto(notes).updated_at);
      expect(await audit(t1.id, 'transfer.update')).toHaveLength(1);
    } finally {
      await s.prisma.employees.update({
        where: { id: employees.E004 },
        data: { status: EmployeeStatus.ACTIVE },
      });
      s.clock?.set(NOW);
    }
  });
});

describe('add-stock-transfers · inventory · Replace the draft lines by id', () => {
  it('Scenario: Pomade replaced by Hair colour black — L1 is deleted and the audit row holds the lines before and after', async () => {
    const t = await draft(
      t2Body({ items: [{ product_id: products.POMADE, quantity_sent: 2 }] }),
      who.hnin,
    );
    const l1 = t.items[0]?.id ?? '';
    const res = await c.put(
      `/stock-transfers/${t.id}/items`,
      {
        items: [{ product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 1 }],
        expected_updated_at: t.updated_at,
      },
      who.hnin,
    );
    expect(res.status).toBe(200);
    expect(dto(res).items).toMatchObject([
      { product: { id: products.HAIR_COLOUR_BLACK }, quantity_sent: 1 },
    ]);
    expect(await s.prisma.stock_transfer_items.findUnique({ where: { id: l1 } })).toBeNull();
    const [row] = await audit(t.id, 'transfer.update_items');
    expect(row?.before_data).toMatchObject({
      items: [{ id: l1, product_id: products.POMADE, quantity_sent: 2 }],
    });
    expect(row?.after_data).toMatchObject({
      items: [{ product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 1 }],
    });
  });

  it('Scenario: a quantity changed in place keeps its id; a foreign id, no line and a stale token are refused', async () => {
    const t1 = await draft();
    const l1 = t1.items[0]?.id ?? '';
    s.clock?.set(new Date('2026-10-05T10:08:00+06:30'));
    const ok = await c.put(
      `/stock-transfers/${t1.id}/items`,
      {
        items: [{ id: l1, product_id: products.POMADE, quantity_sent: 4 }],
        expected_updated_at: t1.updated_at,
      },
      who.zaw,
    );
    expect(dto(ok).items).toMatchObject([{ id: l1, quantity_sent: 4 }]);
    const foreign = await c.put(
      `/stock-transfers/${t1.id}/items`,
      {
        items: [{ id: UNKNOWN_ID, product_id: products.POMADE, quantity_sent: 4 }],
        expected_updated_at: dto(ok).updated_at,
      },
      who.zaw,
    );
    expect(foreign.body).toMatchObject({ code: 'validation', errors: [{ field: 'items[0].id' }] });
    const none = await c.put(
      `/stock-transfers/${t1.id}/items`,
      { items: [], expected_updated_at: dto(ok).updated_at },
      who.zaw,
    );
    expect(none.status).toBe(400);
    const stale = await c.put(
      `/stock-transfers/${t1.id}/items`,
      {
        items: [{ id: l1, product_id: products.POMADE, quantity_sent: 3 }],
        expected_updated_at: t1.updated_at,
      },
      who.zaw,
    );
    refused(stale, 409, 'conflict');
    s.clock?.set(NOW);
  });
});

describe('add-stock-transfers · inventory · Replace the draft lines by id — products swapped between kept lines', () => {
  it('Scenario: L1 Pomade and L2 Shampoo swap products — 200, both ids kept, no unique violation', async () => {
    const t = await draft(
      t1Body({
        items: [
          { product_id: products.POMADE, quantity_sent: 2 },
          { product_id: products.SHAMPOO, quantity_sent: 3 },
        ],
      }),
    );
    const [l1, l2] = [...t.items].sort((a, b) => a.id.localeCompare(b.id));
    expect([l1, l2].every((line) => line !== undefined)).toBe(true);
    const swapped = await c.put(
      `/stock-transfers/${t.id}/items`,
      {
        items: [
          { id: l1?.id, product_id: l2?.product.id, quantity_sent: 2 },
          { id: l2?.id, product_id: l1?.product.id, quantity_sent: 3 },
        ],
        expected_updated_at: t.updated_at,
      },
      who.zaw,
    );
    expect(swapped.status).toBe(200);
    const byId = new Map(dto(swapped).items.map((line) => [line.id, line]));
    expect(byId.get(l1?.id ?? '')).toMatchObject({
      product: { id: l2?.product.id },
      quantity_sent: 2,
    });
    expect(byId.get(l2?.id ?? '')).toMatchObject({
      product: { id: l1?.product.id },
      quantity_sent: 3,
    });
    expect(byId.size).toBe(2);
  });
});

describe('add-stock-transfers · inventory · Cancel a draft with a reason', () => {
  it('Scenario: Ko Zaw cancels a wrong draft — 200 CANCELLED with the reason in the audit row; again → 200 and no new row', async () => {
    const t = await draft(
      t1Body({ to_branch_id: branches.B2, receiver_type: 2, receiver_employee_id: null }),
    );
    const res = await c.post(
      `/stock-transfers/${t.id}/cancel`,
      { reason: 'Wrong branch' },
      who.zaw,
    );
    expect(dto(res)).toMatchObject({ status: 0, cancelled_at: '2026-10-05T10:00:00+06:30' });
    const [row] = await audit(t.id, 'transfer.cancel');
    expect(row?.reason).toBe('Wrong branch');
    expect(row?.branch_id).toBe(branches.B1);
    expect(
      (await c.post(`/stock-transfers/${t.id}/cancel`, { reason: 'Again' }, who.zaw)).status,
    ).toBe(200);
    expect(await audit(t.id, 'transfer.cancel')).toHaveLength(1);
    expect(await s.prisma.stock_transfer_items.count({ where: { stock_transfer_id: t.id } })).toBe(
      1,
    );
  });

  it('Scenario: a blank reason → 400 reason_required; Zawgyi → 400 zawgyi_text; a cancelled draft is not edited', async () => {
    const t = await draft();
    refused(
      await c.post(`/stock-transfers/${t.id}/cancel`, { reason: '  ' }, who.zaw),
      400,
      'reason_required',
    );
    refused(
      await c.post(`/stock-transfers/${t.id}/cancel`, { reason: ZAWGYI }, who.zaw),
      400,
      'zawgyi_text',
    );
    expect(dto(await c.get(`/stock-transfers/${t.id}`, who.zaw)).status).toBe(1);
    await c.post(`/stock-transfers/${t.id}/cancel`, { reason: 'Not needed' }, who.zaw);
    const edit = await c.patch(
      `/stock-transfers/${t.id}`,
      { notes: 'x', expected_updated_at: t.updated_at },
      who.zaw,
    );
    refused(edit, 409, 'invalid_transition');
    expect(edit.body).toMatchObject({ context: { status: 0 } });
    expect((edit.body as { context: object }).context).not.toHaveProperty('correction_path');
  });
});
