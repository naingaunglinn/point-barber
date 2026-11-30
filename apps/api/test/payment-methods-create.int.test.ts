import { randomUUID } from 'node:crypto';

import { PaymentMethodKind, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-payment-methods-admin task 1.13 — payments spec "A holder of payment_method.create at company scope
// adds a method", the code, name, Zawgyi, placement and reference-format requirements (P4.PMT.02 ·
// P4-RULE-19 · D-DB-04 · API-IDEM-05 · design D2 · D3 · D5), written before the route. 05/Oct/2026
// 10:00:00.123 AM MMT; the two system methods of the base seed. Each scenario puts the table back.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let companyId: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00.123+06:30') });
  [kyawZin, hnin, zaw] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E003')]);
  companyId = (await t.prisma.payment_methods.findFirstOrThrow({ select: { company_id: true } }))
    .company_id;
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  await t.prisma.audit_events.deleteMany({ where: { entity_type: 'payment_methods' } });
  await t.prisma.payment_methods.deleteMany({ where: { code: { notIn: ['CASH', 'KBZPAY'] } } });
});

const create = (caller: Caller, body: Record<string, unknown>) =>
  t.http.post('/api/v1/payment-methods').set('Cookie', caller.cookie).send(body);
// The Zawgyi sample of cancel-reasons-create.int.test.ts (detector probability above 0.95).
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';
const wave = {
  code: 'WAVE',
  name_mm: 'Wave',
  name_en: 'Wave',
  kind: PaymentMethodKind.MOBILE_WALLET,
};
const rows = () => t.prisma.payment_methods.count();
const archived = (code: string, sortOrder: number) =>
  t.prisma.payment_methods.create({
    data: {
      id: randomUUID(),
      company_id: companyId,
      code,
      name_mm: code,
      kind: PaymentMethodKind.MOBILE_WALLET,
      sort_order: sortOrder,
      archived_at: new Date('2026-10-05T09:00:00+06:30'),
    },
  });

describe('add-payment-methods-admin · payments · A holder of payment_method.create adds a method', () => {
  it('Scenario: The Admin adds Wave', async () => {
    const res = await create(kyawZin, {
      ...wave,
      requires_reference: true,
      requires_verification: true,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      code: 'WAVE',
      kind: 2,
      is_cash: false,
      requires_reference: true,
      requires_verification: true,
      reference_regex: null,
      status: 1,
      is_system: false,
      archived_at: null,
      sort_order: 3,
      updated_at: '2026-10-05T10:00:00.123+06:30',
    });
  });

  it('Scenario: Defaults for a bank transfer, a blank English name is null', async () => {
    const res = await create(kyawZin, {
      code: 'BANK_TRF',
      name_mm: 'Bank transfer',
      name_en: '  ',
      kind: 3,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      requires_reference: false,
      requires_verification: false,
      name_en: null,
      is_cash: false,
    });
  });

  it('Scenario: A second cash-kind method, with the same English name', async () => {
    const res = await create(kyawZin, {
      code: 'PETTY_CASH',
      name_mm: 'Petty cash',
      name_en: 'Cash',
      kind: 1,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ is_cash: true, is_system: false });
  });

  it('Scenario: A manager cannot add', async () => {
    const res = await create(hnin, wave);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'payment_method.create' },
    });
    expect(await rows()).toBe(2);
  });

  it('Scenario: A branch-scope editor cannot add', async () => {
    await assignRole(t.prisma, {
      name: 'Payment methods editor',
      employeeId: FIXTURE_IDS.employees.E003,
      codes: [
        'payment_method.view',
        'payment_method.create',
        'payment_method.update',
        'payment_method.delete',
      ],
      scope: ScopeType.BRANCHES,
      branchIds: [FIXTURE_IDS.branches.B1],
    });
    const res = await create(zaw, wave);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('company_scope_required');
    expect(await rows()).toBe(2);
  });

  it('Scenario: A kind outside 1 to 4', async () => {
    const res = await create(kyawZin, { ...wave, kind: 5 });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'kind', code: 'invalid_value' }],
    });
  });
});

describe('add-payment-methods-admin · payments · The code and the name are unique', () => {
  it('Scenario: A code already used, and an archived code is still taken', async () => {
    const used = await create(kyawZin, { ...wave, code: 'KBZPAY', name_mm: 'Other' });
    expect(used.status).toBe(409);
    expect(used.body.code).toBe('already_exists');
    await archived('WAVE', 9);
    const old = await create(kyawZin, { ...wave, name_mm: 'Wave new' });
    expect(old.status).toBe(409);
    expect(old.body.code).toBe('already_exists');
  });

  it('Scenario: The same Myanmar name is refused, an archived name is free', async () => {
    const same = await create(kyawZin, { code: 'KBZ_LITE', name_mm: 'KBZPay', kind: 2 });
    expect(same.status).toBe(409);
    expect(same.body.code).toBe('already_exists');
    await archived('OLD_WAVE', 9);
    await t.prisma.payment_methods.update({
      where: { company_id_code: { company_id: companyId, code: 'OLD_WAVE' } },
      data: { name_mm: 'Wave' },
    });
    expect((await create(kyawZin, { code: 'WAVE_2', name_mm: 'Wave', kind: 2 })).status).toBe(201);
  });

  it('Scenario: Two parallel creates of one code — one 201 and one 409', async () => {
    const results = await Promise.all([
      create(kyawZin, wave),
      create(kyawZin, { ...wave, name_mm: 'Wave again' }),
    ]);
    expect(results.map((res) => res.status).sort()).toStrictEqual([201, 409]);
    expect(results.find((res) => res.status === 409)?.body.code).toBe('already_exists');
    expect(await t.prisma.payment_methods.count({ where: { code: 'WAVE' } })).toBe(1);
  });

  it('Scenario: Two characters and thirty pass; one, thirty-one and lower case fail', async () => {
    expect((await create(kyawZin, { code: 'WV', name_mm: 'Wv', kind: 2 })).status).toBe(201);
    const long = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123';
    expect((await create(kyawZin, { code: long, name_mm: 'Long', kind: 2 })).status).toBe(201);
    for (const code of ['W', `${long}4`, 'wave']) {
      const res = await create(kyawZin, { ...wave, code });
      expect(res.status).toBe(400);
      expect(res.body.errors[0]).toMatchObject({ field: 'code', code: 'invalid_format' });
    }
  });
});

describe('add-payment-methods-admin · payments · Names, Zawgyi and placement', () => {
  it('Scenario: The limits, one over, and a blank Myanmar name', async () => {
    expect(
      (await create(kyawZin, { ...wave, name_mm: 'm'.repeat(100), name_en: 'e'.repeat(100) }))
        .status,
    ).toBe(201);
    const over = await create(kyawZin, { code: 'OVER', name_mm: 'm'.repeat(101), kind: 2 });
    expect(over.body.errors[0]).toMatchObject({ field: 'name_mm', code: 'too_big' });
    const overEn = await create(kyawZin, {
      code: 'OVER',
      name_mm: 'ok',
      name_en: 'e'.repeat(101),
      kind: 2,
    });
    expect(overEn.body.errors[0]).toMatchObject({ field: 'name_en', code: 'too_big' });
    const blank = await create(kyawZin, { code: 'BLANK', name_mm: '   ', kind: 2 });
    expect(blank.status).toBe(400);
    expect(blank.body.errors[0]).toMatchObject({ field: 'name_mm', code: 'too_small' });
  });

  it('Scenario: A name typed with a Zawgyi keyboard', async () => {
    const res = await create(kyawZin, { ...wave, name_mm: ZAWGYI });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'name_mm' }] });
    expect(await rows()).toBe(2);
  });

  it('Scenario: A new method goes last, an archived row does not count, a sort_order is kept', async () => {
    await archived('OLD', 9);
    expect(
      (await create(kyawZin, { code: 'BANK_TRF', name_mm: 'Bank', kind: 3 })).body.sort_order,
    ).toBe(3);
    const zero = await create(kyawZin, {
      code: 'PETTY_CASH',
      name_mm: 'Petty',
      kind: 1,
      sort_order: 0,
    });
    expect(zero.body.sort_order).toBe(0);
    const negative = await create(kyawZin, { ...wave, sort_order: -1 });
    expect(negative.status).toBe(400);
    expect(negative.body.errors[0]).toMatchObject({ field: 'sort_order', code: 'too_small' });
  });
});

describe('add-payment-methods-admin · payments · A reference format is checked and stored as sent', () => {
  it.each(['^KBZ[0-9{10}$', '(', '(a+)+', `^${'A'.repeat(199)}$`])(
    'Scenario: %s is invalid_regex',
    async (pattern) => {
      const res = await create(kyawZin, { ...wave, reference_regex: pattern });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'invalid_regex',
        errors: [{ field: 'reference_regex' }],
      });
      expect(await rows()).toBe(2);
    },
  );

  it('Scenario: A valid pattern is stored exactly, a blank one is null', async () => {
    const valid = await create(kyawZin, { ...wave, reference_regex: '^KBZ[0-9]{10}$' });
    expect(valid.status).toBe(201);
    expect(valid.body.reference_regex).toBe('^KBZ[0-9]{10}$');
    const blank = await create(kyawZin, {
      code: 'BANK_TRF',
      name_mm: 'Bank',
      kind: 3,
      reference_regex: '   ',
    });
    expect(blank.body.reference_regex).toBeNull();
  });

  it('Scenario: Every create writes one payment_method.create audit row with no branch', async () => {
    const res = await create(kyawZin, wave);
    const audits = await t.prisma.audit_events.findMany({
      where: { action: 'payment_method.create' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      entity_type: 'payment_methods',
      entity_id: res.body.id,
      branch_id: null,
    });
  });
});
