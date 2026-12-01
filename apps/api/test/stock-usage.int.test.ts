import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { clearShifts, openAttendance, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 3.2 — spec "A barber records 'Used up a bottle/box'", "A double tap records one
// usage" and "Usage refuses only archived products and disabled reasons" (P6.STK.05 · P6-RULE-03 / 06 / 12 ·
// SL2 ★ · design D9 · D13): Shampoo 3 → 2 with `low_stock`, two boxes, Pomade below zero with
// `negative_stock`, the quantity and note bounds, an INACTIVE product accepted, archived / disabled reason /
// unknown product refused, a Zawgyi note, the replay, the mismatch, the request in progress, no key. Monday
// 05/Oct/2026 10:00 AM MMT; Ko Aung clocked in at B3 since 9:02 AM; opening stock B3 Pomade 5, Hair colour black
// 3, Shampoo 3. The ledger is append-only, so every test reads the difference it made.
const { branches, products, employees, users, stockAdjustmentReasons } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
// A note typed with a Zawgyi keyboard (detector probability ≥ 0.95).
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';

let s: SeededApp;
let prisma: PrismaService;
let aung: { cookie: string };
let min: { cookie: string };
let kyawZin: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  await openAttendance(prisma, {
    employee: employees.E004,
    branch: branches.B3,
    since: new Date('2026-10-05T09:02:00+06:30'),
  });
  [aung, min, kyawZin] = await Promise.all([s.signIn('E004'), s.signIn('E005'), s.signIn('E001')]);
}, 60_000);
afterAll(() => s.close());

const send = (
  caller: { cookie: string },
  body: object,
  key: string | null = randomUUID(),
): Test => {
  const request = s.http.post('/api/v1/stock-usages').set('Cookie', caller.cookie);
  return (key === null ? request : request.set('Idempotency-Key', key)).send(body);
};
const level = (branch: string, product: string) =>
  prisma.branch_stock_levels.findFirstOrThrow({
    where: { branch_id: branch, product_id: product },
  });
const quantity = async (branch: string, product: string) =>
  (await level(branch, product)).quantity_on_hand;
const movementCount = () => prisma.stock_movements.count();
const usageAudits = (entityId: string) =>
  prisma.audit_events.findMany({ where: { action: 'stock.usage', entity_id: entityId } });
const auditCount = () => prisma.audit_events.count({ where: { action: 'stock.usage' } });

/** Nothing written and no audit row: the counts before and after a refusal. */
async function refused(call: () => Test) {
  const before = { movements: await movementCount(), audits: await auditCount() };
  const res = await call();
  expect({ movements: await movementCount(), audits: await auditCount() }).toStrictEqual(before);
  return res;
}

describe('add-stock-levels-usage · inventory · A barber records "Used up a bottle/box"', () => {
  const K9 = randomUUID();

  it('Scenario: One tap, one bottle — Shampoo 3 → 2, a low-stock warning, one movement, one audit row', async () => {
    const res = await send(aung, { product_id: products.SHAMPOO }, K9);
    expect(res.status).toBe(201);
    expect(res.body.movement).toMatchObject({
      branch_id: branches.B3,
      movement_type: 6,
      quantity_delta: -1,
      balance_after: 2,
      reference: null,
      adjustment_reason: null,
      note: null,
      business_date: '2026-10-05',
      recorded_by: { user_id: users.E004 },
      product: { id: products.SHAMPOO },
    });
    expect(res.body.level).toMatchObject({
      quantity_on_hand: 2,
      effective_threshold: 2,
      state: 'low',
    });
    expect(res.body.warnings).toStrictEqual([
      {
        code: 'low_stock',
        params: {
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          quantity_on_hand: 2,
          threshold: 2,
        },
      },
    ]);
    const stored = await prisma.stock_movements.findUniqueOrThrow({
      where: { id: res.body.movement.id },
    });
    expect(stored).toMatchObject({ client_request_id: K9, recorded_by_user_id: users.E004 });
    const audits = await usageAudits(res.body.movement.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ branch_id: branches.B3, entity_type: 'stock_movements' });
  });

  it('Scenario: Two boxes at once — Hair colour black 3 → 1', async () => {
    const res = await send(aung, { product_id: products.HAIR_COLOUR_BLACK, quantity: 2 });
    expect(res.status).toBe(201);
    expect(res.body.movement.quantity_delta).toBe(-2);
    expect(await quantity(branches.B3, products.HAIR_COLOUR_BLACK)).toBe(1);
    expect(res.body.warnings).toHaveLength(1);
  });

  it('Scenario: Above the threshold, no warning — Pomade 5 → 4; then below zero with a warning (4 − 5 = −1)', async () => {
    const above = await send(aung, { product_id: products.POMADE });
    expect(above.status).toBe(201);
    expect(above.body.level).toMatchObject({ quantity_on_hand: 4, state: 'ok' });
    expect(above.body.warnings).toStrictEqual([]);

    const below = await send(aung, { product_id: products.POMADE, quantity: 5 });
    expect(below.status).toBe(201);
    expect(below.body.level).toMatchObject({ quantity_on_hand: -1, state: 'negative' });
    expect(below.body.warnings).toStrictEqual([
      {
        code: 'negative_stock',
        params: { branch_id: branches.B3, product_id: products.POMADE, quantity_on_hand: -1 },
      },
    ]);
  });

  it('Scenario: A quantity out of range — 100 is too_big (maximum 99), 0 is too_small; nothing is written', async () => {
    const big = await refused(() => send(aung, { product_id: products.SHAMPOO, quantity: 100 }));
    expect(big.status).toBe(400);
    expect(big.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'quantity', code: 'too_big', params: { maximum: 99 } }],
    });
    const zero = await refused(() => send(aung, { product_id: products.SHAMPOO, quantity: 0 }));
    expect(zero.status).toBe(400);
    expect(zero.body).toMatchObject({ errors: [{ field: 'quantity', code: 'too_small' }] });
  });

  it('Scenario: A note at its limit — 500 characters are kept, 501 are refused, a blank one is stored as null', async () => {
    const kept = await send(aung, { product_id: products.SHAMPOO, note: 'n'.repeat(500) });
    expect(kept.status).toBe(201);
    expect(kept.body.movement.note).toBe('n'.repeat(500));
    const long = await refused(() =>
      send(aung, { product_id: products.SHAMPOO, note: 'n'.repeat(501) }),
    );
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ errors: [{ field: 'note' }] });
    const blank = await send(aung, { product_id: products.SHAMPOO, note: '   ' });
    expect(blank.status).toBe(201);
    expect(blank.body.movement.note).toBeNull();
  });

  it('Scenario: A Zawgyi note — 400 zawgyi_text naming the note, nothing written', async () => {
    const res = await refused(() => send(aung, { product_id: products.SHAMPOO, note: ZAWGYI }));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'zawgyi_text',
      errors: [{ field: 'note', code: 'zawgyi_text' }],
    });
  });

  it('a reason that is ACTIVE is stored with the movement', async () => {
    const res = await send(aung, {
      product_id: products.SHAMPOO,
      adjustment_reason_id: stockAdjustmentReasons.DAMAGED,
    });
    expect(res.status).toBe(201);
    expect(res.body.movement.adjustment_reason).toMatchObject({
      id: stockAdjustmentReasons.DAMAGED,
      name_en: 'Damaged',
    });
  });
});

describe('add-stock-levels-usage · inventory · Usage refuses only archived products and disabled reasons', () => {
  const restore = (id: string) =>
    prisma.products.update({ where: { id }, data: { status: 1, archived_at: null } });

  it('Scenario: An INACTIVE product that is not archived is accepted (inactive leftovers)', async () => {
    await prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 0 },
    });
    const res = await send(aung, { product_id: products.HAIR_COLOUR_BLACK });
    await restore(products.HAIR_COLOUR_BLACK);
    expect(res.status).toBe(201);
  });

  it('Scenario: An archived product — 422 product_archived, no movement, no audit row, no level change', async () => {
    const before = await quantity(branches.B3, products.SHAMPOO);
    await prisma.products.update({
      where: { id: products.SHAMPOO },
      data: { archived_at: NOW },
    });
    const res = await refused(() => send(aung, { product_id: products.SHAMPOO }));
    await restore(products.SHAMPOO);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'product_archived' });
    expect(await quantity(branches.B3, products.SHAMPOO)).toBe(before);
  });

  it('Scenario: A disabled reason — 422 reason_inactive; an unknown reason or product — 404', async () => {
    await prisma.stock_adjustment_reasons.update({
      where: { id: stockAdjustmentReasons.LOST },
      data: { status: 0 },
    });
    const disabled = await refused(() =>
      send(aung, {
        product_id: products.SHAMPOO,
        adjustment_reason_id: stockAdjustmentReasons.LOST,
      }),
    );
    await prisma.stock_adjustment_reasons.update({
      where: { id: stockAdjustmentReasons.LOST },
      data: { status: 1 },
    });
    expect(disabled.status).toBe(422);
    expect(disabled.body).toMatchObject({ code: 'reason_inactive' });

    const reason = await refused(() =>
      send(aung, { product_id: products.SHAMPOO, adjustment_reason_id: randomUUID() }),
    );
    expect(reason.status).toBe(404);
    const product = await refused(() => send(aung, { product_id: randomUUID() }));
    expect(product.status).toBe(404);
    expect(product.body).toMatchObject({ code: 'not_found' });
  });
});

describe('add-stock-levels-usage · inventory · A double tap records one usage', () => {
  const body = { product_id: products.SHAMPOO };

  it('Scenario: The retry after a lost reply — 200, Idempotent-Replayed, the same movement, nothing written', async () => {
    const key = randomUUID();
    const first = await send(aung, body, key);
    expect(first.status).toBe(201);
    const stock = await quantity(branches.B3, products.SHAMPOO);
    const again = await refused(() => send(aung, body, key));
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.movement.id).toBe(first.body.movement.id);
    expect(again.body.level.quantity_on_hand).toBe(stock);
    // The branch the first request resolved, sent again, is the same request.
    const sent = await send(aung, { ...body, branch_id: branches.B3 }, key);
    expect(sent.status).toBe(200);
    expect(await usageAudits(first.body.movement.id)).toHaveLength(1);
  });

  it('Scenario: The same key for another product, another quantity, another branch or another user — 422 idempotency_mismatch', async () => {
    const key = randomUUID();
    const first = await send(kyawZin, { ...body, branch_id: branches.B3 }, key);
    expect(first.status).toBe(201);
    const mismatches = [
      await refused(() =>
        send(kyawZin, { product_id: products.POMADE, branch_id: branches.B3 }, key),
      ),
      await refused(() => send(kyawZin, { ...body, quantity: 2, branch_id: branches.B3 }, key)),
      await refused(() => send(kyawZin, { ...body, branch_id: branches.B2 }, key)),
      await refused(() => send(min, { ...body, branch_id: branches.B3 }, key)),
    ];
    for (const res of mismatches) {
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ code: 'idempotency_mismatch' });
    }
  });

  it('Scenario: A repeat while the first is in progress — 409 idempotency_in_progress; later the retry replays', async () => {
    const key = randomUUID();
    let hold!: () => void;
    const held = new Promise<void>((release) => {
      hold = release;
    });
    let locked!: () => void;
    const taken = new Promise<void>((done) => {
      locked = done;
    });
    // Another connection holds the key's try-lock, as a request still running would.
    const running = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`idem:${key}`}, 0))`;
      locked();
      await held;
    });
    await taken;
    const res = await refused(() => send(aung, body, key));
    hold();
    await running;
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'idempotency_in_progress' });
    expect((await send(aung, body, key)).status).toBe(201);
  });

  it('Scenario: No key — 400 idempotency_key_required', async () => {
    const res = await refused(() => send(aung, body, null));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'idempotency_key_required' });
  });
});
