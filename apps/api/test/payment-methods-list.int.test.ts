import { randomUUID } from 'node:crypto';

import { PaymentMethodKind, PaymentMethodStatus, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-payment-methods-admin task 1.7 — payments spec "Any staff member reads the ACTIVE methods …" and
// "The list is filtered by status and archive …" (P4.PMT.01 · P4-RULE-19 · P4-RULE-20 · API-PERM-03 ·
// design D2 · D4), written before the route moved. Monday 05/Oct/2026, 10:05 AM MMT; the two system
// methods of the base seed. Each scenario puts the table back as the seed left it.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let companyId: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:05:00+06:30') });
  [kyawZin, hnin, zaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
  companyId = (await t.prisma.payment_methods.findFirstOrThrow({ select: { company_id: true } }))
    .company_id;
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — clears the rows a test added
  await t.prisma.payment_methods.deleteMany({ where: { code: { notIn: ['CASH', 'KBZPAY'] } } });
});

const list = (caller: Caller, query = '') =>
  t.http.get(`/api/v1/payment-methods${query}`).set('Cookie', caller.cookie);
const codes = (body: { items: { code: string }[] }) => body.items.map((item) => item.code);
const add = (code: string, sortOrder: number, extra: Record<string, unknown> = {}) =>
  t.prisma.payment_methods.create({
    data: {
      id: randomUUID(),
      company_id: companyId,
      code,
      name_mm: code,
      kind: PaymentMethodKind.MOBILE_WALLET,
      sort_order: sortOrder,
      created_at: new Date('2026-10-05T10:00:00.123+06:30'),
      updated_at: new Date('2026-10-05T10:00:00.123+06:30'),
      ...extra,
    },
  });

describe('add-payment-methods-admin · payments · Any staff member reads the ACTIVE methods', () => {
  it('Scenario: The barber’s list is the operational one', async () => {
    await add('WAVE', 3, { status: PaymentMethodStatus.INACTIVE });
    const res = await list(aung);
    expect(res.status).toBe(200);
    expect(codes(res.body)).toStrictEqual(['CASH', 'KBZPAY']);
    expect(res.body.next_cursor).toBeUndefined();
  });

  it('Scenario: A manager with no payment_method code reads the plain list', async () => {
    expect(codes((await list(hnin)).body)).toStrictEqual(['CASH', 'KBZPAY']);
    expect(codes((await list(hnin, '?status=1')).body)).toStrictEqual(['CASH', 'KBZPAY']);
  });

  it('Scenario: A barber asks for inactive rows', async () => {
    const res = await list(aung, '?status=0');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'payment_method.view' },
    });
  });

  it('Scenario: A barber asks for archived rows', async () => {
    const res = await list(aung, '?include_archived=true');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'payment_method.view' },
    });
  });

  it('Scenario: A manager has no payment_method code', async () => {
    const res = await list(hnin, '?status=0&status=1');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'payment_method.view' },
    });
  });

  it('Scenario: The Admin reads everything', async () => {
    await add('WAVE', 3, { archived_at: new Date('2026-10-05T09:00:00+06:30') });
    await add('BANK_TRF', 4, { status: PaymentMethodStatus.INACTIVE });
    const res = await list(kyawZin, '?status=0&status=1&include_archived=true');
    expect(res.status).toBe(200);
    expect(codes(res.body)).toStrictEqual(['CASH', 'KBZPAY', 'WAVE', 'BANK_TRF']);
  });

  it('Scenario: A branch-scope viewer reads the company master', async () => {
    await add('WAVE', 3, { archived_at: new Date('2026-10-05T09:00:00+06:30') });
    await assignRole(t.prisma, {
      name: 'Payment methods viewer',
      employeeId: FIXTURE_IDS.employees.E003,
      codes: ['payment_method.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [FIXTURE_IDS.branches.B1],
    });
    const res = await list(zaw, '?status=0&status=1&include_archived=true');
    expect(res.status).toBe(200);
    expect(codes(res.body)).toStrictEqual(['CASH', 'KBZPAY', 'WAVE']);
  });
});

describe('add-payment-methods-admin · payments · The list is filtered by status and archive', () => {
  it('Scenario: Default list order, with is_system', async () => {
    await add('WAVE', 3);
    const res = await list(kyawZin);
    expect(
      res.body.items.map((item: { code: string; is_system: boolean }) => [
        item.code,
        item.is_system,
      ]),
    ).toStrictEqual([
      ['CASH', true],
      ['KBZPAY', true],
      ['WAVE', false],
    ]);
  });

  it('Scenario: Archived rows only with the flag; equal sort_order falls back to the code', async () => {
    await add('WAVE', 3);
    await add('BANK_TRF', 3, { status: PaymentMethodStatus.INACTIVE });
    await add('OLD', 5, { archived_at: new Date('2026-10-05T09:00:00+06:30') });
    expect(codes((await list(kyawZin, '?status=0&status=1')).body)).toStrictEqual([
      'CASH',
      'KBZPAY',
      'BANK_TRF',
      'WAVE',
    ]);
    expect(codes((await list(kyawZin, '?status=0&status=1&include_archived=true')).body)).toContain(
      'OLD',
    );
    expect(codes((await list(kyawZin, '?status=0')).body)).toStrictEqual(['BANK_TRF']);
  });

  it('Scenario: A status outside 0 and 1', async () => {
    const res = await list(kyawZin, '?status=2');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'status', code: 'invalid_value' }],
    });
  });

  it('Scenario: The updated_at keeps its milliseconds', async () => {
    await add('WAVE', 3);
    const wave = (await list(kyawZin)).body.items.find(
      (item: { code: string }) => item.code === 'WAVE',
    );
    expect(wave.updated_at).toBe('2026-10-05T10:00:00.123+06:30');
  });

  it('Scenario: A set over the ceiling is an error, not a cut', async () => {
    await t.prisma.payment_methods.createMany({
      data: Array.from({ length: 999 }, (_, index) => ({
        id: randomUUID(),
        company_id: companyId,
        code: `BULK_${index}`,
        name_mm: `BULK_${index}`,
        kind: PaymentMethodKind.CARD,
        sort_order: index + 10,
      })),
    });
    // CASH, KBZPAY and these 999 are 1,001 non-archived rows, one over READ_ROW_CEILING.
    const res = await list(kyawZin, '?status=0&status=1');
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('internal_error');
    expect(res.body.items).toBeUndefined();
  });
});
