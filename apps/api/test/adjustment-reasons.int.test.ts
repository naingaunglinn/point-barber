import { randomUUID } from 'node:crypto';

import { REFUND_DAMAGED_REASON_ID, adjustmentReasonSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { manualAdjustMovement } from './builders/inventory.js';
import { PRODUCT, REASON, auditTracker, resetReasons } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 5.4 — inventory "Every staff member lists the active adjustment reasons",
// "Create and rename an adjustment reason", "… disabled or enabled, never deleted", "… reordered as one list"
// and "A new category or adjustment reason without a position is placed last" for P6.RSN.01 – 05 (PC1 ★ ·
// PC8 ★ · D-STK-05 · design D4 / D5 / D7 / D9). The base seed has already written the refund write-off
// reason ပျက်စီး — customer ပြန်ပေး (`sort_order` 1, add-product-lines A1), so the lists carry it beside the
// fixture reasons Damaged (1), Lost (2), Entry error (3); `used_by_setting` is set on the write-off reason only
// (add-product-lines task 2.2 — its own file, adjustment-reasons-in-use.int.test.ts). Monday 05/Oct/2026,
// 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let aung: Caller;
let trail: ReturnType<typeof auditTracker>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  [kyawZin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E004')]);
  trail = auditTracker(t.prisma, 'stock_adjustment_reasons');
});
beforeEach(async () => {
  await trail.mark();
  await resetReasons(t.prisma);
  t.clock?.set(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(async () => {
  await t.close();
});

const EXPIRED = { name_mm: 'သက်တမ်းကုန်', name_en: 'Expired' } as const;
const WRITE_OFF = REFUND_DAMAGED_REASON_ID;
const create = (body: unknown) =>
  t.http
    .post('/api/v1/stock-adjustment-reasons')
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const rename = (id: string, body: unknown) =>
  t.http
    .patch(`/api/v1/stock-adjustment-reasons/${id}`)
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const setStatus = (id: string, body: unknown) =>
  t.http
    .post(`/api/v1/stock-adjustment-reasons/${id}/status`)
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const reorder = (ids: unknown) =>
  t.http.put('/api/v1/stock-adjustment-reasons/order').set('Cookie', kyawZin.cookie).send({ ids });
const list = (caller: Caller, query = '') =>
  t.http.get(`/api/v1/stock-adjustment-reasons${query}`).set('Cookie', caller.cookie);
const row = (id: string) => t.prisma.stock_adjustment_reasons.findUniqueOrThrow({ where: { id } });
const current = async (id: string) => (await row(id)).updated_at.toISOString();
const order = (body: { items: { id: string; sort_order: number }[] }) =>
  body.items.map((r) => [r.id, r.sort_order] as const);

describe('add-product-catalogue · inventory · Every staff member lists the active adjustment reasons', () => {
  it('Scenario: the barber reads the ACTIVE reasons in order — used_by_setting on the write-off reason only', async () => {
    const res = await list(aung);
    expect(res.status).toBe(200);
    expect(order(res.body)).toStrictEqual([
      [REASON.DAMAGED, 1],
      [WRITE_OFF, 1],
      [REASON.LOST, 2],
      [REASON.ENTRY_ERROR, 3],
    ]);
    expect(
      res.body.items.map((item: unknown) => adjustmentReasonSchema.parse(item).used_by_setting),
    ).toStrictEqual([null, 'stock.refund_damaged_reason_id', null, null]);
  });

  it('status=0 lists the disabled rows for the Admin; status=0&status=1 lists both; the default hides disabled', async () => {
    await setStatus(REASON.LOST, { status: 0 });
    expect(order((await list(kyawZin, '?status=0')).body)).toStrictEqual([[REASON.LOST, 2]]);
    expect((await list(kyawZin, '?status=1&status=0')).body.items).toHaveLength(4);
    expect((await list(aung)).body.items.map((r: { id: string }) => r.id)).not.toContain(
      REASON.LOST,
    );
    expect((await list(kyawZin, '?status=2')).status).toBe(400);
  });
});

describe('add-product-catalogue · inventory · Create and rename an adjustment reason', () => {
  it('Scenario: Expired — 201 with status 1 and sort_order 4 (placed last), a Location, one audit row', async () => {
    const res = await create(EXPIRED);
    expect(res.status).toBe(201);
    const reason = adjustmentReasonSchema.parse(res.body);
    expect(reason).toMatchObject({ ...EXPIRED, status: 1, sort_order: 4, used_by_setting: null });
    expect(res.headers.location).toBe(`/api/v1/stock-adjustment-reasons/${reason.id}`);
    expect(await trail.rows()).toMatchObject([
      { action: 'stock_adjustment_reason.create', branch_id: null, before_data: null },
    ]);
  });

  it('a sort_order sent is stored as sent — 2 stays 2, 0 stays 0; a disabled row counts for the next position', async () => {
    expect((await create({ ...EXPIRED, sort_order: 2 })).body).toMatchObject({ sort_order: 2 });
    expect((await create({ name_mm: 'ပျောက်ဆုံး', sort_order: 0 })).body).toMatchObject({
      sort_order: 0,
    });
    await setStatus(REASON.ENTRY_ERROR, { status: 0 });
    expect((await create({ name_mm: 'အခြား' })).body).toMatchObject({ sort_order: 4 });
  });

  it('name_mm 150 characters is 201; 151 is 400 too_big; blank is 400; name_en 151 is 400', async () => {
    expect((await create({ name_mm: 'မ'.repeat(150) })).status).toBe(201);
    const long = await create({ name_mm: 'မ'.repeat(151) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({
      errors: [{ field: 'name_mm', code: 'too_big', params: { maximum: 150 } }],
    });
    expect((await create({ name_mm: '  ' })).status).toBe(400);
    const longEn = await create({ name_mm: 'ပေါင်း', name_en: 'E'.repeat(151) });
    expect(longEn.body).toMatchObject({ errors: [{ field: 'name_en', code: 'too_big' }] });
  });

  it('Scenario: the name of a disabled reason is taken — ပျောက် while Lost is disabled is 409 already_exists', async () => {
    await setStatus(REASON.LOST, { status: 0 });
    const res = await create({ name_mm: 'ပျောက်' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists' });
    expect(await t.prisma.stock_adjustment_reasons.count()).toBe(4);
  });

  it('two connections creating the same name at once — one 201 and one 409 (the index decides)', async () => {
    const [a, b] = await Promise.all([create(EXPIRED), create(EXPIRED)]);
    expect([a.status, b.status].sort()).toStrictEqual([201, 409]);
    expect(
      await t.prisma.stock_adjustment_reasons.count({ where: { name_mm: EXPIRED.name_mm } }),
    ).toBe(1);
  });

  it('Scenario: rename keeps the history — Entry error to "Typing mistake" leaves the movement on its reason id', async () => {
    const movement = await manualAdjustMovement(t.prisma, {
      branch: FIXTURE_IDS.branches.B3,
      product: PRODUCT.POMADE,
      delta: -1,
      reason: REASON.ENTRY_ERROR,
    });
    const res = await rename(REASON.ENTRY_ERROR, {
      name_en: 'Typing mistake',
      expected_updated_at: await current(REASON.ENTRY_ERROR),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: REASON.ENTRY_ERROR, name_en: 'Typing mistake' });
    expect(
      (await t.prisma.stock_movements.findUniqueOrThrow({ where: { id: movement } }))
        .adjustment_reason_id,
    ).toBe(REASON.ENTRY_ERROR);
    expect(await trail.rows()).toMatchObject([
      {
        action: 'stock_adjustment_reason.update',
        before_data: { name_en: 'Entry error' },
        after_data: { name_en: 'Typing mistake' },
      },
    ]);
  });

  it('a rename to a name another reason holds is 409; a stale stamp is 409 conflict; an unchanged body writes nothing', async () => {
    const stamp = await current(REASON.LOST);
    const taken = await rename(REASON.LOST, { name_mm: 'ရိုက်မှား', expected_updated_at: stamp });
    expect(taken.status).toBe(409);
    expect(taken.body).toMatchObject({ code: 'already_exists' });
    expect(
      (await rename(REASON.LOST, { name_en: 'Missing', expected_updated_at: stamp })).status,
    ).toBe(200);
    const stale = await rename(REASON.LOST, { name_en: 'Gone', expected_updated_at: stamp });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'conflict' });
    expect(
      (await rename(REASON.LOST, { expected_updated_at: await current(REASON.LOST) })).status,
    ).toBe(200);
    expect((await rename(REASON.LOST, { name_en: 'Gone' })).status).toBe(400);
    expect((await trail.rows()).map((r) => r.action)).toStrictEqual([
      'stock_adjustment_reason.update',
    ]);
  });

  it('an unknown id and a non-uuid id are 404 on rename and status', async () => {
    const stamp = new Date().toISOString();
    for (const id of [randomUUID(), 'not-a-uuid']) {
      expect((await rename(id, { name_en: 'x', expected_updated_at: stamp })).status).toBe(404);
      expect((await setStatus(id, { status: 0 })).status).toBe(404);
    }
  });
});

describe('add-product-catalogue · inventory · An adjustment reason is disabled or enabled, never deleted', () => {
  it('Scenario: disable Lost — 200 with status 0, the default list drops it; enable it again — 200, status 1, sort_order 2', async () => {
    const off = await setStatus(REASON.LOST, { status: 0 });
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ id: REASON.LOST, status: 0, sort_order: 2 });
    expect((await list(aung)).body.items.map((r: { name_en: string }) => r.name_en)).toStrictEqual([
      'Damaged',
      'Damaged — customer return',
      'Entry error',
    ]);
    t.clock?.set(new Date('2026-10-05T10:01:00+06:30')); // the audit rows are read in time order
    const on = await setStatus(REASON.LOST, { status: 1 });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ status: 1, sort_order: 2 });
    expect(await trail.rows()).toMatchObject([
      { action: 'stock_adjustment_reason.disable', branch_id: null, after_data: { status: 0 } },
      { action: 'stock_adjustment_reason.enable', branch_id: null, after_data: { status: 1 } },
    ]);
  });

  it('the status the reason already has is 200 and writes nothing — no audit row, updated_at kept', async () => {
    const before = await current(REASON.LOST);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const res = await setStatus(REASON.LOST, { status: 1 });
    expect(res.status).toBe(200);
    expect(await current(REASON.LOST)).toBe(before);
    expect(await trail.rows()).toStrictEqual([]);
  });

  it('Scenario: a status outside 0 and 1 is 400 validation on status; nothing changes', async () => {
    for (const body of [{ status: 2 }, { status: -1 }, {}, { status: '0' }]) {
      const res = await setStatus(REASON.LOST, body);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'status' }] });
    }
    expect((await row(REASON.LOST)).status).toBe(1);
  });

  it('there is no route that deletes or archives a reason', async () => {
    const del = await t.http
      .delete(`/api/v1/stock-adjustment-reasons/${REASON.LOST}`)
      .set('Cookie', kyawZin.cookie);
    expect(del.status).toBe(404);
    const archive = await t.http
      .post(`/api/v1/stock-adjustment-reasons/${REASON.LOST}/archive`)
      .set('Cookie', kyawZin.cookie);
    expect(archive.status).toBe(404);
    expect(await t.prisma.stock_adjustment_reasons.count()).toBe(4);
  });
});

describe('add-product-catalogue · inventory · The adjustment reasons are reordered as one list', () => {
  const ids = (...parts: string[]) => parts;

  it('Scenario: Entry error first — with Lost disabled and every id sent: 200, 1 … 4 in the order sent', async () => {
    await setStatus(REASON.LOST, { status: 0 });
    t.clock?.set(new Date('2026-10-05T10:01:00+06:30')); // the audit rows are read in time order
    const res = await reorder(ids(REASON.ENTRY_ERROR, REASON.DAMAGED, WRITE_OFF, REASON.LOST));
    expect(res.status).toBe(200);
    expect(order(res.body)).toStrictEqual([
      [REASON.ENTRY_ERROR, 1],
      [REASON.DAMAGED, 2],
      [WRITE_OFF, 3],
      [REASON.LOST, 4],
    ]);
    expect((await row(REASON.LOST)).status).toBe(0);
    expect(await trail.rows()).toMatchObject([
      {
        action: 'stock_adjustment_reason.disable',
      },
      {
        action: 'stock_adjustment_reason.reorder',
        branch_id: null,
        after_data: { ids: [REASON.ENTRY_ERROR, REASON.DAMAGED, WRITE_OFF, REASON.LOST] },
      },
    ]);
  });

  it('Scenario: the disabled reason, the write-off reason, a repeated or an unknown id is left out — 400 validation on ids, nothing changes', async () => {
    await setStatus(REASON.LOST, { status: 0 });
    const all = [REASON.ENTRY_ERROR, REASON.DAMAGED, WRITE_OFF, REASON.LOST];
    for (const bad of [
      all.filter((id) => id !== REASON.LOST),
      all.filter((id) => id !== WRITE_OFF),
      [...all, REASON.DAMAGED],
      [...all.slice(1), randomUUID()],
    ]) {
      const res = await reorder(bad);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'ids' }] });
    }
    expect((await row(REASON.ENTRY_ERROR)).sort_order).toBe(3);
    expect(await t.prisma.stock_adjustment_reasons.count()).toBe(4);
  });

  it('an order that is already stored answers 200 and writes no second audit row; an empty list is 400', async () => {
    const stored = ids(REASON.DAMAGED, WRITE_OFF, REASON.LOST, REASON.ENTRY_ERROR);
    expect((await reorder(stored)).status).toBe(200);
    const same = await reorder(stored);
    expect(same.status).toBe(200);
    expect(order(same.body)).toStrictEqual([
      [REASON.DAMAGED, 1],
      [WRITE_OFF, 2],
      [REASON.LOST, 3],
      [REASON.ENTRY_ERROR, 4],
    ]);
    expect((await trail.rows()).map((r) => r.action)).toStrictEqual([
      'stock_adjustment_reason.reorder',
    ]);
    expect((await reorder([])).status).toBe(400);
  });
});
