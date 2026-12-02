import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 3.4 — spec "A manager records a manual adjustment with a reason" (P6.STK.07 ·
// P6-RULE-07 · D-STK-05 · owner D9 · design D10): −1 Damaged, 0 / ±100,001 refused, another branch and a
// barber 403, the repeat and its mismatch, a disabled reason, an archived product, a new pair at B2. Monday
// 05/Oct/2026 10:00 AM MMT; opening stock B3 Pomade 5, Hair colour black 3, Shampoo 3; B1 Pomade 2.
const { branches, products, stockAdjustmentReasons: reasons } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';

let s: SeededApp;
let prisma: PrismaService;
let hnin: { cookie: string };
let aung: { cookie: string };
let kyawZin: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  [hnin, aung, kyawZin] = await Promise.all([s.signIn('E002'), s.signIn('E004'), s.signIn('E001')]);
}, 60_000);
afterAll(() => s.close());

const adjust = (
  caller: { cookie: string },
  body: Record<string, unknown>,
  key: string | null = randomUUID(),
): Test => {
  const request = s.http.post('/api/v1/stock-adjustments').set('Cookie', caller.cookie);
  return (key === null ? request : request.set('Idempotency-Key', key)).send({
    branch_id: branches.B3,
    product_id: products.POMADE,
    quantity_delta: -1,
    reason_id: reasons.DAMAGED,
    ...body,
  });
};
const quantity = async (branch: string, product: string): Promise<number | null> =>
  (
    await prisma.branch_stock_levels.findFirst({
      where: { branch_id: branch, product_id: product },
    })
  )?.quantity_on_hand ?? null;
const movements = () => prisma.stock_movements.count();
const audits = (entityId?: string) =>
  prisma.audit_events.count({
    where: { action: 'stock.adjust', ...(entityId === undefined ? {} : { entity_id: entityId }) },
  });

/** Nothing written and no audit row: the counts before and after a refusal. */
async function refused(call: () => Test) {
  const before = { movements: await movements(), audits: await audits() };
  const res = await call();
  expect({ movements: await movements(), audits: await audits() }).toStrictEqual(before);
  return res;
}

describe('add-stock-levels-usage · inventory · A manager records a manual adjustment with a reason', () => {
  const K11 = randomUUID();

  it('Scenario: A broken jar — Pomade at B3 −1 with Damaged: 201, type 8, Pomade 5 → 4, one audit row', async () => {
    const res = await adjust(hnin, { note: 'Dropped on the floor' }, K11);
    expect(res.status).toBe(201);
    expect(res.body.movement).toMatchObject({
      movement_type: 8,
      quantity_delta: -1,
      balance_after: 4,
      note: 'Dropped on the floor',
      adjustment_reason: { id: reasons.DAMAGED, name_en: 'Damaged' },
      reference: null,
    });
    expect(res.body.level).toMatchObject({ quantity_on_hand: 4, state: 'ok' });
    expect(res.body.warnings).toStrictEqual([]);
    expect(await quantity(branches.B3, products.POMADE)).toBe(4);
    expect(await audits(res.body.movement.id)).toBe(1);
  });

  it('Scenario: The repeat — 200 with Idempotent-Replayed, the same movement, nothing written', async () => {
    const first = await prisma.stock_movements.findUniqueOrThrow({
      where: { client_request_id: K11 },
    });
    const res = await refused(() => adjust(hnin, { note: 'Dropped on the floor' }, K11));
    expect(res.status).toBe(200);
    expect(res.headers['idempotent-replayed']).toBe('true');
    expect(res.body.movement.id).toBe(first.id);
    expect(await quantity(branches.B3, products.POMADE)).toBe(4);
  });

  it('Scenario: The same key with another quantity, product, reason, branch or user — 422 idempotency_mismatch', async () => {
    const cases: [Record<string, unknown>, { cookie: string }][] = [
      [{ quantity_delta: -2 }, hnin],
      [{ product_id: products.SHAMPOO }, hnin],
      [{ reason_id: reasons.LOST }, hnin],
      [{ branch_id: branches.B2 }, kyawZin],
      [{}, kyawZin],
    ];
    for (const [body, caller] of cases) {
      const res = await refused(() => adjust(caller, body, K11));
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect(res.body).toMatchObject({ code: 'idempotency_mismatch' });
    }
  });

  it('Scenario: Zero is refused — 400 on quantity_delta; the bounds are ±100,000', async () => {
    const zero = await refused(() => adjust(hnin, { quantity_delta: 0 }));
    expect(zero.status).toBe(400);
    expect(zero.body).toMatchObject({ errors: [{ field: 'quantity_delta' }] });
    const over = await refused(() => adjust(hnin, { quantity_delta: 100_001 }));
    expect(over.body).toMatchObject({
      errors: [{ field: 'quantity_delta', code: 'too_big', params: { maximum: 100_000 } }],
    });
    const under = await refused(() => adjust(hnin, { quantity_delta: -100_001 }));
    expect(under.body).toMatchObject({
      errors: [{ field: 'quantity_delta', code: 'too_small', params: { minimum: -100_000 } }],
    });
    const edge = await adjust(hnin, {
      product_id: products.HAIR_COLOUR_BLACK,
      quantity_delta: 100_000,
    });
    expect(edge.status).toBe(201);
    expect(await quantity(branches.B3, products.HAIR_COLOUR_BLACK)).toBe(100_003);
  });

  it('Scenario: Another branch and a barber — 403 forbidden naming stock.adjust, nothing written', async () => {
    const other = await refused(() => adjust(hnin, { branch_id: branches.B1 }));
    expect(other.status).toBe(403);
    expect(other.body).toMatchObject({ code: 'forbidden', context: { required: 'stock.adjust' } });
    const barber = await refused(() => adjust(aung, {}));
    expect(barber.status).toBe(403);
    expect(barber.body).toMatchObject({ code: 'forbidden', context: { required: 'stock.adjust' } });
  });

  it('Scenario: The first movement of a pair — U Kyaw Zin +4 Shampoo at B2 with Entry error creates the row', async () => {
    expect(await quantity(branches.B2, products.SHAMPOO)).toBeNull();
    const res = await adjust(kyawZin, {
      branch_id: branches.B2,
      product_id: products.SHAMPOO,
      quantity_delta: 4,
      reason_id: reasons.ENTRY_ERROR,
    });
    expect(res.status).toBe(201);
    expect(await quantity(branches.B2, products.SHAMPOO)).toBe(4);
  });

  it('Stock never blocks work — below zero is accepted with a negative_stock warning', async () => {
    const res = await adjust(hnin, { quantity_delta: -7 });
    expect(res.status).toBe(201);
    expect(res.body.level).toMatchObject({ quantity_on_hand: -3, state: 'negative' });
    expect(res.body.warnings).toMatchObject([{ code: 'negative_stock' }]);
  });

  it('Scenario: A disabled reason, an archived product, an unknown reason or product — nothing written', async () => {
    await prisma.stock_adjustment_reasons.update({
      where: { id: reasons.LOST },
      data: { status: 0 },
    });
    const disabled = await refused(() => adjust(hnin, { reason_id: reasons.LOST }));
    await prisma.stock_adjustment_reasons.update({
      where: { id: reasons.LOST },
      data: { status: 1 },
    });
    expect(disabled.status).toBe(422);
    expect(disabled.body).toMatchObject({ code: 'reason_inactive' });

    await prisma.products.update({ where: { id: products.SHAMPOO }, data: { archived_at: NOW } });
    const archived = await refused(() => adjust(hnin, { product_id: products.SHAMPOO }));
    await prisma.products.update({ where: { id: products.SHAMPOO }, data: { archived_at: null } });
    expect(archived.status).toBe(422);
    expect(archived.body).toMatchObject({ code: 'product_archived' });

    expect((await refused(() => adjust(hnin, { reason_id: randomUUID() }))).status).toBe(404);
    expect((await refused(() => adjust(hnin, { product_id: randomUUID() }))).status).toBe(404);
  });

  it('Scenario: A note at 1,000 characters is kept, 1,001 refused, a Zawgyi note refused, a blank one stored as null', async () => {
    const kept = await adjust(hnin, { note: 'n'.repeat(1000) });
    expect(kept.status).toBe(201);
    const long = await refused(() => adjust(hnin, { note: 'n'.repeat(1001) }));
    expect(long.body).toMatchObject({ errors: [{ field: 'note' }] });
    const zawgyi = await refused(() => adjust(hnin, { note: ZAWGYI }));
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'note' }] });
    const blank = await adjust(hnin, { note: '  ' });
    expect(blank.body.movement.note).toBeNull();
  });

  it('Scenario: No key — 400 idempotency_key_required', async () => {
    const res = await refused(() => adjust(hnin, {}, null));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'idempotency_key_required' });
  });
});
