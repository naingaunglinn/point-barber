import { randomUUID } from 'node:crypto';

import { ErrorCode, SaleAdjustmentType, ScopeType, saleSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SA_LINES, adjustableSale } from './builders/adjustable-sale.js';
import { incompleteVisit } from './builders/sales.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-sale-adjustments task 2.3 — "An adjustment needs sale.adjust for the sale's branch and a FINISHED
// sale" (P4.ADJ.01 · API-PERM-02 · API-PERM-03 · P4-RULE-03) through POST /v1/sales/{id}/adjustments:
// the Admin passes; the Manager, the performer and a holder at another branch get 403 forbidden and no
// row is written; an unknown or non-UUID id is 404; the status is checked after the lock (409). The
// payment.verify decorator of POST /v1/payments/{id}/reference is tested with its handler in PR A6.
const { branches, employees } = FIXTURE_IDS;

let s: SeededApp;
let api: WalkinHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T15:00:00+06:30'));
  api = walkinHttp(s);
  // Ko Zaw: the test role "Adjuster" with sale.adjust at branch scope B1 only.
  await assignRole(s.prisma, {
    name: 'Adjuster',
    employeeId: employees.E003,
    codes: ['sale.adjust'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B1],
  });
});
afterAll(() => s.close());

const sa = () =>
  adjustableSale(s.prisma, {
    lines: SA_LINES,
    payments: [{ method: 'CASH', amount: 15_000n, collector: employees.E004 }],
  });
const note = { adjustment_type: SaleAdjustmentType.OTHER, reason: 'Customer asked for a note' };
const rows = (saleId: string) => s.prisma.sale_adjustments.count({ where: { sale_id: saleId } });

describe('POST /v1/sales/{id}/adjustments — who may adjust', () => {
  it('Scenario: The Admin adjusts a finished sale — 200, one type 9 row, total unchanged', async () => {
    const { saleId } = await sa();
    const res = await api.post('E001', `/sales/${saleId}/adjustments`, note);
    expect(res.status).toBe(200);
    const sale = saleSchema.parse(res.body);
    expect(sale.adjustments).toHaveLength(1);
    expect(sale.adjustments[0]?.adjustment_type).toBe(SaleAdjustmentType.OTHER);
    expect(sale.total_amount).toBe(15_000);
  });

  it.each([
    ['The Manager has no adjust code (Ma Hnin)', 'E002'],
    ['The performer of the sale has none either (Ko Aung)', 'E004'],
    ['The code is held for another branch only (Ko Zaw, Adjuster at B1)', 'E003'],
  ] as const)('Scenario: %s — 403 forbidden and no row', async (_name, who) => {
    const { saleId } = await sa();
    const res = await api.post(who, `/sales/${saleId}/adjustments`, note);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: ErrorCode.FORBIDDEN,
      context: { required: 'sale.adjust' },
    });
    expect(await rows(saleId)).toBe(0);
  });

  it('Scenario: An unknown sale and a path that is not a UUID — both 404 not_found', async () => {
    for (const id of [randomUUID(), 'not-a-uuid']) {
      const res = await api.post('E001', `/sales/${id}/adjustments`, note);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    }
  });
});

describe('POST /v1/sales/{id}/adjustments — a sale that is not FINISHED', () => {
  it('Scenario: An OPEN sale — 409 invalid_transition, status 1, no correction_path', async () => {
    const open = (await api.start('E004')).sale;
    const res = await api.post('E001', `/sales/${open.id}/adjustments`, note);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: ErrorCode.INVALID_TRANSITION, context: { status: 1 } });
    expect((res.body.context as Record<string, unknown>).correction_path).toBeUndefined();
  });

  it('Scenario: A CANCELLED sale — 409 invalid_transition, status 0, no correction_path', async () => {
    const visitId = await incompleteVisit(s.prisma, {
      branch: branches.B3,
      performer: 'E004',
      startedAt: new Date('2026-10-05T09:00:00+06:30'),
    });
    const cancelled = await s.prisma.sales.findFirstOrThrow({ where: { visit_id: visitId } });
    const res = await api.post('E001', `/sales/${cancelled.id}/adjustments`, note);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: ErrorCode.INVALID_TRANSITION, context: { status: 0 } });
    expect((res.body.context as Record<string, unknown>).correction_path).toBeUndefined();
  });
});

describe('POST /v1/sales/{id}/adjustments — the body', () => {
  it('Scenario: Blank and spaces — 400 reason_required, no row', async () => {
    const { saleId } = await sa();
    for (const reason of ['', '   ']) {
      const res = await api.post('E001', `/sales/${saleId}/adjustments`, { ...note, reason });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: ErrorCode.REASON_REQUIRED });
    }
    expect(await rows(saleId)).toBe(0);
  });

  it('Scenario: The limits of the reason — 1,000 passes, 1,001 is a validation error on reason', async () => {
    const { saleId } = await sa();
    const ok = await api.post('E001', `/sales/${saleId}/adjustments`, {
      ...note,
      reason: 'x'.repeat(1_000),
    });
    expect(ok.status).toBe(200);
    const long = await api.post('E001', `/sales/${saleId}/adjustments`, {
      ...note,
      reason: 'x'.repeat(1_001),
    });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({
      code: ErrorCode.VALIDATION,
      errors: [{ field: 'reason' }],
    });
  });

  it('Scenario: An amount is not a member — 400 validation and nothing changes', async () => {
    const { saleId } = await sa();
    const res = await api.post('E001', `/sales/${saleId}/adjustments`, { ...note, amount: 5_000 });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: ErrorCode.VALIDATION });
    expect(await rows(saleId)).toBe(0);
  });

  it('Scenario: A type outside the list — 400 validation on adjustment_type', async () => {
    const { saleId } = await sa();
    const res = await api.post('E001', `/sales/${saleId}/adjustments`, {
      ...note,
      adjustment_type: 4,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'adjustment_type' }] });
  });

  it('Scenario: A type 9 request that names an employee — 400 validation on new_employee_id', async () => {
    const { saleId } = await sa();
    const res = await api.post('E001', `/sales/${saleId}/adjustments`, {
      ...note,
      new_employee_id: employees.E005,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'new_employee_id' }] });
  });
});
