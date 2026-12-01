import { randomUUID } from 'node:crypto';

import { PaymentMethodKind, RefundKind } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { FixedClock } from './helpers/test-app.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-payment-methods-admin tasks 2.1 and 2.2 — payments spec "An update names the current updated_at …",
// "Code and kind never change …", the system-row requirements and the reference-format ones on PATCH
// (P4.PMT.03 · P4-RULE-19 · P4-RULE-10 #15 · API-IDEM-04 · design D2 · D6 · recorded reading 18), written
// before the route. 05/Oct/2026; WAVE is written at 10:00:00.123 and patched at 10:05:00.456 AM MMT.
type Caller = { readonly cookie: string };
const WROTE = new Date('2026-10-05T10:00:00.123+06:30');
const PATCHED = new Date('2026-10-05T10:05:00.456+06:30');
const WROTE_WIRE = '2026-10-05T10:00:00.123+06:30';

let t: SeededApp;
let clock: FixedClock;
let api: WalkinHttp;
let kyawZin: Caller;
let hnin: Caller;
let companyId: string;
let wave: { id: string; updated_at: string };
let sequence = 0;

beforeAll(async () => {
  clock = new FixedClock(WROTE);
  t = await startSeededApp({ clock });
  api = walkinHttp(t);
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
  companyId = (await t.prisma.payment_methods.findFirstOrThrow({ select: { company_id: true } }))
    .company_id;
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  clock.set(WROTE);
  // hard-delete: CG-TEST-09 — clears the rows a test added
  await t.prisma.payment_methods.deleteMany({ where: { code: { notIn: ['CASH', 'KBZPAY'] } } });
  // The system rows as the seed made them (a scenario that changed one puts it back).
  const seeded = { status: 1, reference_regex: null, updated_at: WROTE };
  await t.prisma.payment_methods.updateMany({
    where: { code: 'CASH' },
    data: { ...seeded, requires_reference: false, name_en: 'Cash' },
  });
  await t.prisma.payment_methods.updateMany({
    where: { code: 'KBZPAY' },
    data: { ...seeded, requires_reference: true, requires_verification: true, name_en: 'KBZPay' },
  });
});

const patch = (caller: Caller, id: string, body: Record<string, unknown>) =>
  t.http.patch(`/api/v1/payment-methods/${id}`).set('Cookie', caller.cookie).send(body);
const methodOf = (code: string) => t.prisma.payment_methods.findFirstOrThrow({ where: { code } });
const updateAudits = (entityId: string) =>
  t.prisma.audit_events.findMany({
    where: { action: 'payment_method.update', entity_id: entityId },
  });

async function addWave(extra: Record<string, unknown> = {}): Promise<void> {
  const res = await t.http
    .post('/api/v1/payment-methods')
    .set('Cookie', kyawZin.cookie)
    .send({
      code: 'WAVE',
      name_mm: 'Wave',
      name_en: 'Wave',
      kind: PaymentMethodKind.MOBILE_WALLET,
      ...extra,
    });
  expect(res.status).toBe(201);
  wave = res.body;
}
const current = async (code: string) => (await methodOf(code)).updated_at.toISOString();
const withToken = async (code: string, body: Record<string, unknown>) => ({
  ...body,
  expected_updated_at: await current(code),
});

describe('add-payment-methods-admin · payments · An update names the current updated_at', () => {
  it('Scenario: A rename, then a stale second tab, then one millisecond apart', async () => {
    await addWave();
    clock.set(PATCHED);
    const renamed = await patch(kyawZin, wave.id, {
      name_en: 'Wave Pay',
      expected_updated_at: WROTE_WIRE,
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({
      name_en: 'Wave Pay',
      updated_at: '2026-10-05T10:05:00.456+06:30',
    });
    const stale = await patch(kyawZin, wave.id, {
      name_en: 'Wave Money',
      expected_updated_at: WROTE_WIRE,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('conflict');
    const near = await patch(kyawZin, wave.id, {
      name_en: 'Wave Money',
      expected_updated_at: '2026-10-05T10:05:00.455+06:30',
    });
    expect(near.status).toBe(409);
    expect((await methodOf('WAVE')).name_en).toBe('Wave Pay');
    expect(await updateAudits(wave.id)).toHaveLength(1);
  });

  it('Scenario: Missing expected_updated_at is a validation error', async () => {
    await addWave();
    const res = await patch(kyawZin, wave.id, { name_en: 'Wave Pay' });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({
      field: 'expected_updated_at',
      code: 'invalid_type',
    });
  });

  it('Scenario: Nothing changed keeps updated_at and writes no audit row', async () => {
    await addWave();
    clock.set(PATCHED);
    const res = await patch(kyawZin, wave.id, { name_en: 'Wave', expected_updated_at: WROTE_WIRE });
    expect(res.status).toBe(200);
    expect(res.body.updated_at).toBe(WROTE_WIRE);
    expect(await updateAudits(wave.id)).toHaveLength(0);
  });

  it('Scenario: A manager cannot update', async () => {
    await addWave();
    const res = await patch(hnin, wave.id, {
      name_en: 'Wave Pay',
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'payment_method.update' },
    });
  });

  it('Scenario: An archived row and an unknown id are 404', async () => {
    await addWave();
    await t.prisma.payment_methods.update({ where: { id: wave.id }, data: { archived_at: WROTE } });
    expect(
      (await patch(kyawZin, wave.id, { name_en: 'x', expected_updated_at: WROTE_WIRE })).status,
    ).toBe(404);
    expect(
      (await patch(kyawZin, randomUUID(), { name_en: 'x', expected_updated_at: WROTE_WIRE }))
        .status,
    ).toBe(404);
  });

  it('Scenario: A rename onto another name is already_exists; a Zawgyi name is zawgyi_text', async () => {
    await addWave();
    const taken = await patch(kyawZin, wave.id, {
      name_mm: 'KBZPay',
      expected_updated_at: WROTE_WIRE,
    });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('already_exists');
    const zawgyi = await patch(kyawZin, wave.id, {
      name_mm: 'အမွတ္ ၃၊ စမ္းသပ္လမ္း',
      expected_updated_at: WROTE_WIRE,
    });
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body.code).toBe('zawgyi_text');
  });

  it('Scenario: A code, a kind and an is_cash sent are dropped', async () => {
    await addWave();
    const res = await patch(kyawZin, wave.id, {
      code: 'WAVE2',
      kind: 1,
      is_cash: true,
      name_en: 'Wave Pay',
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'WAVE', kind: 2, is_cash: false, name_en: 'Wave Pay' });
  });

  it('Scenario: The flags and the status change, with one audit row of the changed members', async () => {
    await addWave({ requires_verification: true });
    clock.set(PATCHED);
    const res = await patch(kyawZin, wave.id, {
      requires_reference: true,
      requires_verification: false,
      status: 0,
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      requires_reference: true,
      requires_verification: false,
      status: 0,
    });
    const [audit] = await updateAudits(wave.id);
    expect(audit).toMatchObject({
      entity_type: 'payment_methods',
      entity_id: wave.id,
      branch_id: null,
      before_data: { requires_reference: false, requires_verification: true, status: 1 },
      after_data: { requires_reference: true, requires_verification: false, status: 0 },
    });
  });
});

describe('add-payment-methods-admin · payments · The reference format on an update', () => {
  it('Scenario: The KBZPay pattern is set, a blank one clears it, an invalid one changes nothing', async () => {
    const kbz = await methodOf('KBZPAY');
    const set = await patch(
      kyawZin,
      kbz.id,
      await withToken('KBZPAY', { reference_regex: '^KBZ[0-9]{10}$' }),
    );
    expect(set.status).toBe(200);
    expect(set.body.reference_regex).toBe('^KBZ[0-9]{10}$');
    for (const bad of ['^KBZ[0-9{10}$', '(', '(a+)+', `^${'A'.repeat(199)}$`]) {
      const res = await patch(kyawZin, kbz.id, await withToken('KBZPAY', { reference_regex: bad }));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'invalid_regex',
        errors: [{ field: 'reference_regex' }],
      });
    }
    expect((await methodOf('KBZPAY')).reference_regex).toBe('^KBZ[0-9]{10}$');
    const upTo200 = await patch(
      kyawZin,
      kbz.id,
      await withToken('KBZPAY', { reference_regex: `^${'A'.repeat(198)}$` }),
    );
    expect(upTo200.status).toBe(200);
    const cleared = await patch(
      kyawZin,
      kbz.id,
      await withToken('KBZPAY', { reference_regex: '   ' }),
    );
    expect(cleared.body.reference_regex).toBeNull();
  });
});

describe('add-payment-methods-admin · payments · The system rows stay as the seed made them', () => {
  const refusals: [string, string, Record<string, unknown>][] = [
    ['CASH status 0', 'CASH', { status: 0 }],
    ['CASH requires_reference true', 'CASH', { requires_reference: true }],
    ['KBZPAY requires_reference false', 'KBZPAY', { requires_reference: false }],
    ['KBZPAY requires_verification false', 'KBZPAY', { requires_verification: false }],
  ];

  /** A walk-in of Ko Min: Haircut 8,000, Cash 8,000 and KBZPay 2,000 — FINISH writes the change refund. */
  async function finishWithChange(): Promise<void> {
    const kbzpay = (await methodOf('KBZPAY')).id;
    const cash = (await methodOf('CASH')).id;
    const visit = await api.start('E005', [FIXTURE_IDS.services.HAIRCUT]);
    const saleId = visit.sale.id;
    await api.pay('E005', saleId, { payment_method_id: cash, amount: 8000 });
    sequence += 1;
    await api.pay('E005', saleId, {
      payment_method_id: kbzpay,
      amount: 2000,
      external_reference: `KBZ00012345${String(sequence).padStart(2, '0')}`,
    });
    await api.complete('E005', visit.id);
    const sale = await api.finish('E005', saleId, { expected_total_amount: 8000 });
    expect(sale.refunds).toMatchObject([
      { kind: RefundKind.OVERPAYMENT_RETURN, amount: 2000, automatic_change: true },
    ]);
  }

  it.each(refusals)(
    'Scenario: %s is system_row, nothing is written, and the change refund still works',
    async (_name, code, body) => {
      const before = await methodOf(code);
      const auditsBefore = (await updateAudits(before.id)).length;
      const res = await patch(kyawZin, before.id, await withToken(code, body));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('system_row');
      expect(await methodOf(code)).toStrictEqual(before);
      expect(await updateAudits(before.id)).toHaveLength(auditsBefore);
      await finishWithChange();
    },
  );

  it('Scenario: The same values are accepted, KBZPAY status 0 leaves the checkout list, names are editable', async () => {
    const cash = await methodOf('CASH');
    const same = await patch(
      kyawZin,
      cash.id,
      await withToken('CASH', { status: 1, requires_reference: false }),
    );
    expect(same.status).toBe(200);
    const kbz = await methodOf('KBZPAY');
    const same2 = await patch(
      kyawZin,
      kbz.id,
      await withToken('KBZPAY', { requires_reference: true, requires_verification: true }),
    );
    expect(same2.status).toBe(200);
    const off = await patch(kyawZin, kbz.id, await withToken('KBZPAY', { status: 0 }));
    expect(off.status).toBe(200);
    expect(off.body.status).toBe(0);
    const list = await t.http.get('/api/v1/payment-methods').set('Cookie', kyawZin.cookie);
    expect(list.body.items.map((item: { code: string }) => item.code)).toStrictEqual(['CASH']);
    const renamed = await patch(
      kyawZin,
      cash.id,
      await withToken('CASH', { name_en: 'Cash in drawer' }),
    );
    expect(renamed.body).toMatchObject({ code: 'CASH', name_en: 'Cash in drawer' });
    expect(companyId).toBe(cash.company_id);
  });
});
