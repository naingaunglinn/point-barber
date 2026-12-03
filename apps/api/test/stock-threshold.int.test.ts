import { randomUUID } from 'node:crypto';

import { toMmtIsoMillis } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 3.5 — spec "A branch's manager overrides the low-stock threshold" (P6.STK.02 ·
// owner D6 · D-STK-06 · API-IDEM-04 · DB branch_stock_levels_threshold_chk · design D4): Pomade at B3 to 6 (low,
// a crossing), back to null (re-armed), a new row at B2, another branch's manager, a stale edit, no
// `expected_updated_at` (no stale check), −1, the same value (no audit row), an archived product. Monday
// 05/Oct/2026 10:00 AM MMT; opening stock B3 Pomade 5 (default threshold 3), Hair colour black 3, Shampoo 3
// (default 2) written at 01/Oct/2026 9:00 AM.
const { branches, products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const OPENING = toMmtIsoMillis(new Date('2026-10-01T09:00:00+06:30'));

let s: SeededApp;
let prisma: PrismaService;
let hnin: { cookie: string };
let zaw: { cookie: string };
let kyawZin: { cookie: string };
let aung: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  [hnin, zaw, kyawZin, aung] = await Promise.all([
    s.signIn('E002'),
    s.signIn('E003'),
    s.signIn('E001'),
    s.signIn('E004'),
  ]);
}, 60_000);
afterAll(() => s.close());

const patch = (
  caller: { cookie: string },
  branch: string,
  product: string,
  body: Record<string, unknown>,
): Test =>
  s.http.patch(`/api/v1/stock-levels/${branch}/${product}`).set('Cookie', caller.cookie).send(body);
const row = (branch: string, product: string) =>
  prisma.branch_stock_levels.findFirst({ where: { branch_id: branch, product_id: product } });
const audits = (entityId?: string) =>
  prisma.audit_events.count({
    where: {
      action: 'stock_level.threshold_update',
      ...(entityId === undefined ? {} : { entity_id: entityId }),
    },
  });

describe("add-stock-levels-usage · inventory · A branch's manager overrides the low-stock threshold", () => {
  it('Scenario: The manager raises Pomade’s threshold to 6 — low (5 ≤ 6), the crossing is flagged, one audit row', async () => {
    const res = await patch(hnin, branches.B3, products.POMADE, {
      low_stock_threshold: 6,
      expected_updated_at: OPENING,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      branch_id: branches.B3,
      quantity_on_hand: 5,
      low_stock_threshold: 6,
      effective_threshold: 6,
      state: 'low',
    });
    expect(res.body.low_stock_notified_at).not.toBeNull();
    const stored = await row(branches.B3, products.POMADE);
    expect(stored?.low_stock_threshold).toBe(6);
    expect(await audits(stored?.id)).toBe(1);
  });

  it('Scenario: Back to the product default — null with the new updated_at: threshold 3, ok, re-armed', async () => {
    const before = await row(branches.B3, products.POMADE);
    const res = await patch(hnin, branches.B3, products.POMADE, {
      low_stock_threshold: null,
      expected_updated_at: toMmtIsoMillis(before?.updated_at ?? NOW),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      low_stock_threshold: null,
      effective_threshold: 3,
      state: 'ok',
      low_stock_notified_at: null,
    });
    expect((await row(branches.B3, products.POMADE))?.low_stock_notified_at).toBeNull();
  });

  it('Scenario: A threshold where no row exists — U Kyaw Zin sets Shampoo at B2 to 1 with expected_updated_at null', async () => {
    expect(await row(branches.B2, products.SHAMPOO)).toBeNull();
    const res = await patch(kyawZin, branches.B2, products.SHAMPOO, {
      low_stock_threshold: 1,
      expected_updated_at: null,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ quantity_on_hand: 0, low_stock_threshold: 1, state: 'low' });
    expect(await row(branches.B2, products.SHAMPOO)).toMatchObject({
      quantity_on_hand: 0,
      low_stock_threshold: 1,
    });
  });

  it('Scenario: Another branch’s manager and a barber — 403 forbidden naming stock.update, the threshold unchanged', async () => {
    const before = await row(branches.B3, products.POMADE);
    for (const caller of [zaw, aung]) {
      const res = await patch(caller, branches.B3, products.POMADE, { low_stock_threshold: 4 });
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'stock.update' } });
    }
    expect(await row(branches.B3, products.POMADE)).toStrictEqual(before);
  });

  it('Scenario: A stale edit — an expected_updated_at older than the row’s: 409 conflict, nothing changed', async () => {
    const before = await row(branches.B3, products.POMADE);
    const stale = await patch(hnin, branches.B3, products.POMADE, {
      low_stock_threshold: 4,
      expected_updated_at: OPENING,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'conflict' });
    // `null` is the stale value of a row that exists, too.
    const nulled = await patch(hnin, branches.B3, products.POMADE, {
      low_stock_threshold: 4,
      expected_updated_at: null,
    });
    expect(nulled.status).toBe(409);
    expect(await row(branches.B3, products.POMADE)).toStrictEqual(before);
  });

  it('Scenario: No expected_updated_at, no stale check — another write changed the row first', async () => {
    await prisma.branch_stock_levels.updateMany({
      where: { branch_id: branches.B3, product_id: products.SHAMPOO },
      data: { updated_at: new Date('2026-10-05T09:30:00+06:30') },
    });
    const res = await patch(hnin, branches.B3, products.SHAMPOO, { low_stock_threshold: 1 });
    expect(res.status).toBe(200);
    expect(res.body.low_stock_threshold).toBe(1);
  });

  it('Scenario: A negative threshold — 400 too_small, minimum 0', async () => {
    const res = await patch(hnin, branches.B3, products.POMADE, { low_stock_threshold: -1 });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toStrictEqual({
      field: 'low_stock_threshold',
      code: 'too_small',
      params: { minimum: 0 },
    });
  });

  it('Scenario: The same value again — 200, the row and the audit log unchanged', async () => {
    const before = await row(branches.B3, products.SHAMPOO);
    const audited = await audits();
    const res = await patch(hnin, branches.B3, products.SHAMPOO, {
      low_stock_threshold: 1,
      expected_updated_at: toMmtIsoMillis(before?.updated_at ?? NOW),
    });
    expect(res.status).toBe(200);
    expect(res.body.low_stock_threshold).toBe(1);
    expect(await row(branches.B3, products.SHAMPOO)).toStrictEqual(before);
    expect(await audits()).toBe(audited);
  });

  it('Scenario: An archived product — 422 product_archived; an unknown product or branch, and a non-id — 404', async () => {
    await prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { archived_at: NOW },
    });
    const archived = await patch(hnin, branches.B3, products.HAIR_COLOUR_BLACK, {
      low_stock_threshold: 1,
    });
    await prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { archived_at: null },
    });
    expect(archived.status).toBe(422);
    expect(archived.body).toMatchObject({ code: 'product_archived' });
    expect((await patch(hnin, branches.B3, randomUUID(), { low_stock_threshold: 1 })).status).toBe(
      404,
    );
    expect(
      (await patch(kyawZin, randomUUID(), products.POMADE, { low_stock_threshold: 1 })).status,
    ).toBe(404);
    expect(
      (await patch(kyawZin, branches.B3, 'not-an-id', { low_stock_threshold: 1 })).status,
    ).toBe(404);
  });
});
