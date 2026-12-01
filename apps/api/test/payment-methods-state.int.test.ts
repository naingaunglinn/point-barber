import { randomUUID } from 'node:crypto';

import { PaymentMethodKind } from '@point/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-payment-methods-admin tasks 2.4, 2.6, 2.8 and 2.10 - payments spec "Archive hides a method for good",
// "Restore brings an archived method back", "Reorder sets sort_order 1 to n", "Every write leaves one audit
// row" and the concurrency risk R6 (P4.PMT.04 / 05 / 06 · P4-RULE-19 · P4-RULE-21 · API-IDEM-05 · design D4 ·
// D6 · D8), written before the routes. 05/Oct/2026; rows are written at 10:00:00.123 and the actions run at
// 11:00:00 AM MMT.
type Caller = { readonly cookie: string };
const WROTE = new Date('2026-10-05T10:00:00.123+06:30');
const ACTED = new Date('2026-10-05T11:00:00+06:30');

let t: SeededApp;
let clock: FixedClock;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;

beforeAll(async () => {
  clock = new FixedClock(WROTE);
  t = await startSeededApp({ clock });
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  clock.set(WROTE);
  // hard-delete: CG-TEST-09 — clears the rows a test added
  await t.prisma.payment_methods.deleteMany({ where: { code: { notIn: ['CASH', 'KBZPAY'] } } });
});

const post = (caller: Caller, path: string, body: Record<string, unknown> = {}) =>
  t.http.post(`/api/v1/payment-methods${path}`).set('Cookie', caller.cookie).send(body);
const put = (caller: Caller, ids: readonly string[]) =>
  t.http.put('/api/v1/payment-methods/order').set('Cookie', caller.cookie).send({ ids });
const patch = (caller: Caller, id: string, body: Record<string, unknown>) =>
  t.http.patch(`/api/v1/payment-methods/${id}`).set('Cookie', caller.cookie).send(body);
const methodOf = (code: string) => t.prisma.payment_methods.findFirstOrThrow({ where: { code } });
// audit_events is append-only (42501 on delete): a test reads only the rows written since its last
// snapshot, as categories-write.int.test.ts does.
let known = new Set<string>();
async function snapshot(): Promise<void> {
  known = new Set(
    (await t.prisma.audit_events.findMany({ select: { id: true } })).map((row) => row.id),
  );
}
beforeEach(snapshot);
const audits = async (action: string) =>
  (await t.prisma.audit_events.findMany({ where: { action } })).filter((row) => !known.has(row.id));
const listFor = async (caller: Caller): Promise<string[]> =>
  (await t.http.get('/api/v1/payment-methods').set('Cookie', caller.cookie)).body.items.map(
    (item: { code: string }) => item.code,
  );

async function add(code: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await post(kyawZin, '', {
    code,
    name_mm: code,
    kind: PaymentMethodKind.MOBILE_WALLET,
    ...extra,
  });
  expect(res.status).toBe(201);
  await snapshot();
  return res.body.id;
}

describe('add-payment-methods-admin · payments · Archive hides a method', () => {
  it('Scenario: Archive Wave, then again', async () => {
    const wave = await add('WAVE', { name_mm: 'Wave' });
    clock.set(ACTED);
    const res = await post(kyawZin, `/${wave}/archive`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: '2026-10-05T11:00:00+06:30', status: 1 });
    expect(await listFor(aung)).toEqual(['CASH', 'KBZPAY']);
    clock.set(new Date('2026-10-05T11:05:00+06:30'));
    const again = await post(kyawZin, `/${wave}/archive`);
    expect(again.status).toBe(200);
    expect(again.body.archived_at).toBe('2026-10-05T11:00:00+06:30');
    expect(await audits('payment_method.archive')).toHaveLength(1);
  });

  it('Scenario: CASH and KBZPAY are never archived', async () => {
    for (const code of ['CASH', 'KBZPAY']) {
      const res = await post(kyawZin, `/${(await methodOf(code)).id}/archive`);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('system_row');
      expect((await methodOf(code)).archived_at).toBeNull();
    }
    expect(await audits('payment_method.archive')).toHaveLength(0);
  });

  it('Scenario: A manager cannot archive or restore; an unknown id is 404', async () => {
    const wave = await add('WAVE');
    for (const action of ['archive', 'restore']) {
      const res = await post(hnin, `/${wave}/${action}`);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        code: 'forbidden',
        context: { required: 'payment_method.delete' },
      });
    }
    expect((await post(kyawZin, `/${randomUUID()}/archive`)).status).toBe(404);
    expect((await post(kyawZin, `/${randomUUID()}/restore`)).status).toBe(404);
    expect((await methodOf('WAVE')).archived_at).toBeNull();
  });
});

describe('add-payment-methods-admin · payments · Restore brings an archived method back', () => {
  it('Scenario: Restore keeps the status and the place', async () => {
    const wave = await add('WAVE', { name_mm: 'Wave' });
    await post(kyawZin, `/${wave}/archive`);
    const res = await post(kyawZin, `/${wave}/restore`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: null, status: 1, sort_order: 3 });
    expect(await listFor(aung)).toEqual(['CASH', 'KBZPAY', 'WAVE']);
  });

  it('Scenario: An inactive method comes back inactive', async () => {
    const bank = await add('BANK_TRF', { kind: PaymentMethodKind.BANK_TRANSFER });
    await t.prisma.payment_methods.update({ where: { id: bank }, data: { status: 0 } });
    await post(kyawZin, `/${bank}/archive`);
    const res = await post(kyawZin, `/${bank}/restore`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(0);
    expect(await listFor(aung)).toEqual(['CASH', 'KBZPAY']);
  });

  it('Scenario: A restore that finds its name taken is already_exists', async () => {
    const wave = await add('WAVE', { name_mm: 'Wave' });
    await post(kyawZin, `/${wave}/archive`);
    await add('WAVE_2', { name_mm: 'Wave' });
    const res = await post(kyawZin, `/${wave}/restore`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('already_exists');
    expect((await methodOf('WAVE')).archived_at).not.toBeNull();
  });

  it('Scenario: Restore twice writes no audit row', async () => {
    const wave = await add('WAVE');
    const res = await post(kyawZin, `/${wave}/restore`);
    expect(res.status).toBe(200);
    expect(await audits('payment_method.restore')).toHaveLength(0);
    await post(kyawZin, `/${wave}/archive`);
    await post(kyawZin, `/${wave}/restore`);
    await post(kyawZin, `/${wave}/restore`);
    expect(await audits('payment_method.restore')).toHaveLength(1);
  });
});

describe('add-payment-methods-admin · payments · Reorder sets sort_order 1 to n', () => {
  async function four(): Promise<Record<'CASH' | 'KBZPAY' | 'WAVE' | 'BANK_TRF', string>> {
    const wave = await add('WAVE');
    const bank = await add('BANK_TRF', { kind: PaymentMethodKind.BANK_TRANSFER });
    await t.prisma.payment_methods.update({ where: { id: bank }, data: { status: 0 } });
    return {
      CASH: (await methodOf('CASH')).id,
      KBZPAY: (await methodOf('KBZPAY')).id,
      WAVE: wave,
      BANK_TRF: bank,
    };
  }

  it('Scenario: A new order, an INACTIVE method included', async () => {
    const ids = await four();
    const order = [ids.BANK_TRF, ids.WAVE, ids.CASH, ids.KBZPAY];
    const res = await put(kyawZin, order);
    expect(res.status).toBe(200);
    expect(res.body.items.map((item: { id: string }) => item.id)).toEqual(order);
    expect(res.body.items.map((item: { sort_order: number }) => item.sort_order)).toEqual([
      1, 2, 3, 4,
    ]);
    const [audit] = await audits('payment_method.reorder');
    expect(audit).toMatchObject({
      entity_type: 'payment_methods',
      branch_id: null,
      before_data: { ids: [ids.CASH, ids.KBZPAY, ids.WAVE, ids.BANK_TRF] },
      after_data: { ids: order },
    });
  });

  it('Scenario: A missing, an archived and a repeated id are refused and nothing changes', async () => {
    const ids = await four();
    await post(kyawZin, `/${ids.WAVE}/archive`);
    await snapshot();
    const before = await t.prisma.payment_methods.findMany({ orderBy: { code: 'asc' } });
    const bad = [
      [ids.CASH, ids.KBZPAY],
      [ids.CASH, ids.KBZPAY, ids.BANK_TRF, ids.WAVE],
      [ids.CASH, ids.CASH, ids.BANK_TRF],
    ];
    for (const order of bad) {
      const res = await put(kyawZin, order);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'ids' }] });
    }
    expect(await t.prisma.payment_methods.findMany({ orderBy: { code: 'asc' } })).toEqual(before);
    expect(await audits('payment_method.reorder')).toHaveLength(0);
  });

  it('Scenario: A method added after the read makes the saved order stale', async () => {
    const ids = await four();
    const stale = [ids.WAVE, ids.CASH, ids.KBZPAY, ids.BANK_TRF];
    await add('WALLET_X');
    const res = await put(kyawZin, stale);
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe('ids');
  });

  it('Scenario: A manager cannot reorder; empty and 1,001 ids are validation errors', async () => {
    const ids = await four();
    const denied = await put(hnin, Object.values(ids));
    expect(denied.status).toBe(403);
    expect(denied.body.context).toMatchObject({ required: 'payment_method.update' });
    expect((await put(kyawZin, [])).status).toBe(400);
    const many = await put(
      kyawZin,
      Array.from({ length: 1001 }, () => randomUUID()),
    );
    expect(many.status).toBe(400);
    expect(many.body.errors[0]).toMatchObject({ field: 'ids', code: 'too_big' });
  });

  it('Scenario: The operational list follows the saved order', async () => {
    const ids = await four();
    await t.prisma.payment_methods.update({ where: { id: ids.BANK_TRF }, data: { status: 1 } });
    await put(kyawZin, [ids.WAVE, ids.BANK_TRF, ids.KBZPAY, ids.CASH]);
    // The checkout screen puts Cash, KBZPay and Split first (AD-POS-08); the others follow this order.
    expect(await listFor(aung)).toEqual(['WAVE', 'BANK_TRF', 'KBZPAY', 'CASH']);
  });
});

describe('add-payment-methods-admin · payments · Every write leaves one audit row', () => {
  it('Scenario: Each action writes one row of its own; refused and repeated ones write none', async () => {
    const wave = await add('WAVE');
    expect((await post(kyawZin, '', { code: 'WV', name_mm: 'Wv', kind: 2 })).status).toBe(201);
    expect(await audits('payment_method.create')).toHaveLength(1);
    // The seed gives KBZPAY this pattern already; clear it so the PATCH below is a real change.
    const seededPattern = (await methodOf('KBZPAY')).reference_regex;
    await t.prisma.payment_methods.updateMany({
      where: { code: 'KBZPAY' },
      data: { reference_regex: null, updated_at: new Date(WROTE.getTime() - 86_400_000) },
    });
    const kbz = await methodOf('KBZPAY');
    const set = await patch(kyawZin, kbz.id, {
      reference_regex: '^KBZ[0-9]{10}$',
      expected_updated_at: kbz.updated_at.toISOString(),
    });
    expect(set.status).toBe(200);
    const [update] = await audits('payment_method.update');
    expect(update).toMatchObject({
      entity_type: 'payment_methods',
      entity_id: kbz.id,
      branch_id: null,
      before_data: { reference_regex: null },
      after_data: { reference_regex: '^KBZ[0-9]{10}$' },
    });
    expect(update?.actor_user_id).not.toBeNull();
    // A stale PATCH and a no-op write nothing.
    await patch(kyawZin, kbz.id, {
      name_en: 'x',
      expected_updated_at: kbz.updated_at.toISOString(),
    });
    await patch(kyawZin, kbz.id, {
      reference_regex: '^KBZ[0-9]{10}$',
      expected_updated_at: (await methodOf('KBZPAY')).updated_at.toISOString(),
    });
    expect(await audits('payment_method.update')).toHaveLength(1);
    await post(kyawZin, `/${wave}/archive`);
    await post(kyawZin, `/${wave}/archive`);
    await post(kyawZin, `/${wave}/restore`);
    await post(kyawZin, `/${wave}/restore`);
    const live = await t.prisma.payment_methods.findMany({ orderBy: { code: 'asc' } });
    await put(
      kyawZin,
      live.map((row) => row.id),
    );
    for (const action of ['archive', 'restore', 'reorder']) {
      const rows = await audits(`payment_method.${action}`);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ entity_type: 'payment_methods', branch_id: null });
    }
    expect((await audits('payment_method.archive'))[0]?.after_data).toMatchObject({
      archived_at: expect.stringMatching(/\+06:30$/),
    });
    await t.prisma.payment_methods.updateMany({
      where: { code: 'KBZPAY' },
      data: { reference_regex: seededPattern },
    });
  });
});

describe('add-payment-methods-admin · payments · Two connections on one row', () => {
  it('Scenario: Two PATCHes with the same expected_updated_at give one 200 and one 409', async () => {
    const wave = await add('WAVE');
    clock.set(ACTED);
    const body = { name_en: 'Wave Pay', expected_updated_at: WROTE.toISOString() };
    const results = await Promise.all([patch(kyawZin, wave, body), patch(kyawZin, wave, body)]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await audits('payment_method.update')).toHaveLength(1);
  });

  it('Scenario: Two archives of one row give two 200 and one audit row', async () => {
    const wave = await add('WAVE');
    clock.set(ACTED);
    const results = await Promise.all([
      post(kyawZin, `/${wave}/archive`),
      post(kyawZin, `/${wave}/archive`),
    ]);
    expect(results.map((res) => res.status)).toEqual([200, 200]);
    expect(await audits('payment_method.archive')).toHaveLength(1);
  });

  it('Scenario: An archive racing a reorder never leaves a mixed state', async () => {
    const wave = await add('WAVE');
    const cash = (await methodOf('CASH')).id;
    const kbz = (await methodOf('KBZPAY')).id;
    clock.set(ACTED);
    const [archived, reordered] = await Promise.all([
      post(kyawZin, `/${wave}/archive`),
      put(kyawZin, [wave, kbz, cash]),
    ]);
    expect(archived.status).toBe(200);
    expect([200, 400]).toContain(reordered.status);
    expect((await methodOf('WAVE')).archived_at).not.toBeNull();
    expect(await audits('payment_method.archive')).toHaveLength(1);
    expect(await audits('payment_method.reorder')).toHaveLength(reordered.status === 200 ? 1 : 0);
    const live = await t.prisma.payment_methods.findMany({ where: { archived_at: null } });
    expect(new Set(live.map((row) => row.sort_order)).size).toBe(live.length);
  });
});
