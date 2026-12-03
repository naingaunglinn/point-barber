import { randomUUID } from 'node:crypto';

import {
  AuditSource,
  DailyClosingStatus,
  EmployeeStatus,
  ErrorCode,
  SaleAdjustmentType,
  saleSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SA_LINES, adjustableSale } from './builders/adjustable-sale.js';
import { createPerson } from './helpers/people.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-sale-adjustments tasks 3.1 – 3.2 (and the audit row of 3.5) — Adjustments.apply for types 9 and 3 through
// POST /v1/sales/{id}/adjustments (P4-RULE-15 · P4-RULE-10 · P7-RULE-02 · P5-RULE-10 · API-IDEM-06 ·
// D-AUD-02): the day-lock matrix, the targets and the assignment checks, the replay and the audit rows.
// Builders SA (Ko Aung 15,000) and SB (Ko Min, Cash 5,000 + KBZPay 6,000) at B3 on 05/Oct/2026. Type 2
// (the payroll lock, 3.3) and the races (3.4) come in the next part.
const { branches, employees, users } = FIXTURE_IDS;
const KO_AUNG = employees.E004;
const KO_MIN = employees.E005;
const KO_HTET = employees.E006;
const NOON = new Date('2026-10-05T12:00:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
const clock = new FixedClock(NOON);

beforeAll(async () => {
  s = await seededApp(clock);
  api = walkinHttp(s);
});
afterAll(() => s.close());

const sa = (businessDate?: string) =>
  adjustableSale(s.prisma, {
    lines: SA_LINES,
    payments: [{ method: 'CASH', amount: 15_000n, collector: KO_AUNG }],
    ...(businessDate === undefined ? {} : { businessDate }),
  });
/** A fresh KBZPay reference per call: payments_reference_unique (same 13-character format). */
let kbzCounter = 0;
const nextKbzReference = () => `KBZ${String(1_234_567 + kbzCounter++).padStart(10, '0')}`;
/** SB: Ko Min, Haircut 8,000 + Shave 3,000, Cash 5,000 and KBZPay 6,000. */
const sb = (businessDate?: string) =>
  adjustableSale(s.prisma, {
    lines: [
      { ...SA_LINES[0]!, price: 8_000n, performer: KO_MIN },
      { ...SA_LINES[1]!, performer: KO_MIN },
    ],
    payments: [
      { method: 'CASH', amount: 5_000n, collector: KO_MIN },
      { method: 'KBZPAY', amount: 6_000n, reference: nextKbzReference(), collector: KO_MIN },
    ],
    ...(businessDate === undefined ? {} : { businessDate }),
  });

const adjust = (saleId: string, body: Record<string, unknown>, who: 'E001' = 'E001') =>
  api.post(who, `/sales/${saleId}/adjustments`, { reason: 'Counter mistake', ...body });
const collector = (paymentId: string, employeeId: string) => ({
  adjustment_type: SaleAdjustmentType.COLLECTED_BY,
  payment_id: paymentId,
  new_employee_id: employeeId,
});
const rows = (saleId: string) => s.prisma.sale_adjustments.count({ where: { sale_id: saleId } });
const appAudits = (saleId: string) =>
  s.prisma.audit_events.count({
    where: { action: 'sale.adjust', entity_id: saleId, source: AuditSource.APP },
  });
const closing = (date: string, closed: boolean) =>
  s.prisma.daily_closings.create({
    data: {
      id: randomUUID(),
      branch_id: branches.B3,
      business_date: new Date(`${date}T00:00:00Z`),
      status: closed ? DailyClosingStatus.CLOSED : DailyClosingStatus.OPEN,
      counted_cash_amount: closed ? 0n : null,
      closed_at: closed ? new Date(`${date}T21:05:00+06:30`) : null,
      closed_by_user_id: closed ? users.E002 : null,
    },
  });

describe('The lock matrix (task 3.1 — owner B9)', () => {
  it('Scenario: The sale day is closed — 422 day_closed for type 3, then 200 once reopened', async () => {
    clock.set(new Date('2026-10-05T21:30:00+06:30'));
    const { saleId, payments } = await sb('2026-10-02');
    const closed = await closing('2026-10-02', true);
    const res = await adjust(saleId, collector(payments[1] as string, KO_AUNG));
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: ErrorCode.DAY_CLOSED,
      context: {
        branch_id: branches.B3,
        business_date: '2026-10-02',
        closed_by: { user_id: users.E002 },
        correction_path: 'reopen',
      },
    });
    expect(await rows(saleId)).toBe(0);
    await s.prisma.daily_closings.update({
      where: { id: closed.id },
      data: {
        status: DailyClosingStatus.OPEN,
        counted_cash_amount: null,
        closed_at: null,
        closed_by_user_id: null,
      },
    });
    expect((await adjust(saleId, collector(payments[1] as string, KO_AUNG))).status).toBe(200);
  });

  it('Scenario: A note on a closed day — 200, neither lock is taken', async () => {
    clock.set(new Date('2026-10-05T21:30:00+06:30'));
    const { saleId } = await sa('2026-10-03');
    await closing('2026-10-03', true);
    const res = await adjust(saleId, { adjustment_type: SaleAdjustmentType.OTHER });
    expect(res.status).toBe(200);
    expect(await rows(saleId)).toBe(1);
  });

  it('Scenario: Only the sale own day counts — the next day closed does not refuse', async () => {
    clock.set(new Date('2026-10-09T09:00:00+06:30'));
    const { saleId, payments } = await sb('2026-10-08');
    await closing('2026-10-09', true);
    const res = await adjust(saleId, collector(payments[1] as string, KO_AUNG));
    expect(res.status).toBe(200);
    clock.set(NOON);
  });
});

describe('Type 3 — COLLECTED_BY (task 3.2)', () => {
  it('Scenario: A colleague of the branch — effective follows, stored stays', async () => {
    clock.set(NOON);
    const { saleId, payments } = await sb();
    const res = await adjust(saleId, collector(payments[1] as string, KO_AUNG));
    expect(res.status).toBe(200);
    // The payment list has no defined order (same created_at inside one transaction): find by id.
    const payment = saleSchema.parse(res.body).payments.find((p) => p.id === payments[1]);
    expect(payment).toBeDefined();
    expect(payment?.effective_collected_by.id).toBe(KO_AUNG);
    expect(payment?.collected_by.id).toBe(KO_MIN);
    const stored = await s.prisma.payments.findUniqueOrThrow({ where: { id: payments[1] } });
    expect(stored.collected_by_employee_id).toBe(KO_MIN);
  });

  it('Scenario: The same collector twice — both 200, one row, one audit row', async () => {
    const { saleId, payments } = await sb();
    for (let i = 0; i < 2; i += 1)
      expect((await adjust(saleId, collector(payments[1] as string, KO_AUNG))).status).toBe(200);
    expect(await rows(saleId)).toBe(1);
    expect(await appAudits(saleId)).toBe(1);
  });

  it('Scenario: An employee of another branch (Ko Htet, B1) — 422 not_assigned_to_branch', async () => {
    const { saleId, payments } = await sb();
    const res = await adjust(saleId, collector(payments[1] as string, KO_HTET));
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: ErrorCode.NOT_ASSIGNED_TO_BRANCH });
    expect(await rows(saleId)).toBe(0);
    expect(await appAudits(saleId)).toBe(0);
  });

  it('Scenario: An employee who has left (INACTIVE, B3 assignment ended 30/Sep) — 422', async () => {
    const company = (await s.prisma.employees.findUniqueOrThrow({ where: { id: KO_AUNG } }))
      .company_id;
    const naing = await createPerson(s.prisma, company, {
      branches: [{ id: branches.B3, from: '2026-01-01', to: '2026-09-30' }],
    });
    await s.prisma.employees.update({
      where: { id: naing.employeeId },
      data: { status: EmployeeStatus.INACTIVE },
    });
    const { saleId, payments } = await sb();
    const res = await adjust(saleId, collector(payments[1] as string, naing.employeeId));
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: ErrorCode.NOT_ASSIGNED_TO_BRANCH });
  });

  it('Scenario: An employee assigned from tomorrow — 422; from the sale date — 200', async () => {
    const company = (await s.prisma.employees.findUniqueOrThrow({ where: { id: KO_AUNG } }))
      .company_id;
    const person = await createPerson(s.prisma, company, {
      branches: [{ id: branches.B3, from: '2026-10-06' }],
    });
    const { saleId, payments } = await sb();
    const refused = await adjust(saleId, collector(payments[1] as string, person.employeeId));
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: ErrorCode.NOT_ASSIGNED_TO_BRANCH });
    await s.prisma.employee_branches.updateMany({
      where: { employee_id: person.employeeId },
      data: { effective_from: new Date('2026-10-05T00:00:00Z') },
    });
    const allowed = await adjust(saleId, collector(payments[1] as string, person.employeeId));
    expect(allowed.status).toBe(200);
  });

  it('Scenario: A payment of another sale and a voided payment — 422 adjustment_target_invalid', async () => {
    const { saleId } = await sb();
    const other = await sa();
    const voided = await adjustableSale(s.prisma, {
      lines: SA_LINES,
      payments: [
        { method: 'CASH', amount: 9_000n, collector: KO_AUNG, voided: true },
        { method: 'CASH', amount: 15_000n, collector: KO_AUNG },
      ],
    });
    for (const [id, payment] of [
      [saleId, other.payments[0]],
      [voided.saleId, voided.payments[0]],
    ] as const) {
      const res = await adjust(id, collector(payment as string, KO_MIN));
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ code: ErrorCode.ADJUSTMENT_TARGET_INVALID });
    }
  });
});

describe('Type 9 — a note (task 3.2)', () => {
  it('Scenario: The same note twice by the same Admin — one row; another text writes a second', async () => {
    const { saleId } = await sa();
    const note = { adjustment_type: SaleAdjustmentType.OTHER };
    await adjust(saleId, { ...note, reason: 'Re-send the receipt' });
    await adjust(saleId, { ...note, reason: '  Re-send the receipt  ' });
    expect(await rows(saleId)).toBe(1);
    await adjust(saleId, { ...note, reason: 'B' });
    await adjust(saleId, { ...note, reason: 'Re-send the receipt' });
    expect(await rows(saleId)).toBe(3);
  });

  it('Scenario: A forged difference-sale link — 400 validation on reason, no row', async () => {
    const { saleId } = await sa();
    const res = await adjust(saleId, {
      adjustment_type: SaleAdjustmentType.OTHER,
      reason: `difference_sale:${randomUUID()}:${randomUUID()} — x`,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: ErrorCode.VALIDATION, errors: [{ field: 'reason' }] });
    expect(await rows(saleId)).toBe(0);
  });
});

describe('The audit row (task 3.5 — P4-RULE-21 · D-AUD-02)', () => {
  it('Scenario: A type 3 adjustment — one app row with before / after and the reason, one trigger row', async () => {
    const { saleId, payments } = await sb();
    await adjust(saleId, collector(payments[1] as string, KO_AUNG));
    const audit = await s.prisma.audit_events.findFirstOrThrow({
      where: { action: 'sale.adjust', entity_id: saleId, source: AuditSource.APP },
    });
    expect(audit).toMatchObject({
      entity_type: 'sales',
      branch_id: branches.B3,
      actor_user_id: users.E001,
      reason: 'Counter mistake',
      before_data: { payment_id: payments[1], collected_by_employee_id: KO_MIN },
      after_data: { payment_id: payments[1], collected_by_employee_id: KO_AUNG },
    });
    const row = await s.prisma.sale_adjustments.findFirstOrThrow({ where: { sale_id: saleId } });
    expect(
      await s.prisma.audit_events.count({
        where: {
          source: AuditSource.DB_TRIGGER,
          entity_type: 'sale_adjustments',
          entity_id: row.id,
        },
      }),
    ).toBe(1);
  });

  it('Scenario: A refusal and a replay write no audit row', async () => {
    const { saleId, payments } = await sb();
    await adjust(saleId, collector(payments[1] as string, KO_HTET));
    await adjust(saleId, collector(payments[1] as string, KO_MIN));
    expect(await appAudits(saleId)).toBe(0);
    expect(await rows(saleId)).toBe(0);
  });
});
