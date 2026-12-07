import { randomUUID } from 'node:crypto';

import { RefundKind, SaleAdjustmentType, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PayrollInputRegistry } from '../src/modules/payroll/index.js';
import { mmt, reportSale } from './builders/report-scenario.js';
import { insertRefund } from './builders/refunds.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-payroll-runs task 3.2 — `SalesInputs` against the real tables (design D1 · spec "The commission base is
// the net of FINISHED SERVICE lines…"): TRANSPORT_FEE, PRODUCT, OPEN, CANCELLED-by-removal lines are left out,
// the performer adjustment decides the employee, the refund cutoff and the `business_date` boundary hold, and
// pages are cut by key.
const { B3 } = FIXTURE_IDS.branches;
const { E004, E005 } = FIXTURE_IDS.employees;
const { E001 } = FIXTURE_IDS.users;

let s: SeededApp;
let run: TransactionRunner;
const ids: Record<string, string> = {};
let seq = 90_000;
const receipt = (month: string) => `B3-2026-${month}-${String(++seq).padStart(5, '0')}`;
let rfSeq = 90_000;
const rfReceipt = () => `B3-RF-2026-OCT-${String(++rfSeq).padStart(5, '0')}`;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-12T10:00:00+06:30'));
  run = s.app.get(TransactionRunner);
  const sale = (
    month: string,
    at: Date,
    lines: Parameters<typeof reportSale>[1]['lines'],
    open = false,
  ) =>
    reportSale(s.prisma, {
      receipt: receipt(month),
      branch: B3,
      at,
      visit: { performer: 'E005', startedAt: new Date(at.getTime() - 25 * 60_000) },
      lines,
      payments: open
        ? []
        : [
            {
              method: 'CASH',
              amount: lines.reduce((n, l) => n + (l.removed === true ? 0 : l.price), 0),
              by: 'E005',
            },
          ],
      ...(open ? { open: true } : {}),
    });
  // 30/Sep 23:59 and 01/Oct 00:00 (MMT): the first is September, the second October.
  const late = await sale('SEP', mmt('2026-09-30', '23:59'), [
    { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E005' },
    { product: 'POMADE', name: 'Pomade', price: 5_000 },
    { name: 'Transport', price: 3_000, transport: true },
  ]);
  ids.sepLine = late.items[0] ?? '';
  const early = await sale('OCT', mmt('2026-10-01', '00:00'), [
    { service: 'HAIRCUT', name: 'Haircut', price: 10_000, by: 'E004' },
    { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E004' },
  ]);
  [ids.octHaircut, ids.octShave] = [early.items[0] ?? '', early.items[1] ?? ''];
  await sale(
    'OCT',
    mmt('2026-10-03', '10:00'),
    [{ service: 'HAIRCUT', name: 'Open', price: 7_000, by: 'E004' }],
    true,
  );
  // A line removed while the sale is OPEN (D-VIS-05); the finished guard refuses the update afterwards.
  await sale('OCT', mmt('2026-10-04', '10:00'), [
    { service: 'HAIRCUT', name: 'Removed', price: 6_000, by: 'E004', removed: true },
    { product: 'POMADE', name: 'Pomade', price: 4_000 },
  ]);
  // The performer of the 01/Oct Haircut becomes Ko Min (E005) by two ledger rows: the later one wins.
  const adjust = (to: string, at: Date) =>
    s.prisma.sale_adjustments.create({
      data: {
        id: randomUUID(),
        sale_id: early.saleId,
        adjustment_type: SaleAdjustmentType.PERFORMER,
        sale_item_id: early.items[0] ?? '',
        new_employee_id: to,
        reason: 'Corrected performer',
        adjusted_by_user_id: E001,
        adjusted_at: at,
      },
    });
  await adjust(E004, mmt('2026-10-02', '09:00'));
  await adjust(E005, mmt('2026-10-02', '09:30'));
  // A refund of the Shave (3,000) recorded 08/Oct and one of 1,000 on the Haircut recorded 12/Oct 11:00.
  await insertRefund(s.prisma, {
    saleId: early.saleId,
    branch: B3,
    kind: RefundKind.SALE_REFUND,
    amount: moneyFromWire(3_000),
    receipt: rfReceipt(),
    at: mmt('2026-10-08', '10:00'),
    items: [{ saleItemId: early.items[1] ?? '', quantity: 1, amount: moneyFromWire(3_000) }],
  });
  await insertRefund(s.prisma, {
    saleId: early.saleId,
    branch: B3,
    kind: RefundKind.SALE_REFUND,
    amount: moneyFromWire(1_000),
    receipt: rfReceipt(),
    at: mmt('2026-10-12', '11:00'),
    items: [{ saleItemId: early.items[0] ?? '', quantity: 1, amount: moneyFromWire(1_000) }],
  });
});
afterAll(() => s.close());

const inputs = () => s.app.get(PayrollInputRegistry).sales;
const lines = (
  from: string,
  to: string,
  cutoff: Date,
  limit = 1_000,
  cursor: string | null = null,
) => run.run((tx) => inputs().serviceLines(tx, { from, to, cutoff, limit, cursor }));

describe('add-payroll-runs · SalesInputs.serviceLines', () => {
  it('counts only FINISHED, non-removed SERVICE lines with a performer, by business_date', async () => {
    const october = await lines('2026-10-01', '2026-10-31', mmt('2026-10-20', '10:00'));
    expect(october.next).toBeNull();
    expect(october.rows.map((r) => r.sale_item_id).sort()).toStrictEqual(
      [ids.octHaircut, ids.octShave].sort(),
    );
    const september = await lines('2026-09-01', '2026-09-30', mmt('2026-10-20', '10:00'));
    expect(
      september.rows.map((r) => [r.sale_item_id, r.business_date, r.line_total_amount]),
    ).toStrictEqual([[ids.sepLine, '2026-09-30', 8_000n]]);
  });

  it('the latest PERFORMER adjustment is the effective performer; others keep the stored one', async () => {
    const { rows } = await lines('2026-10-01', '2026-10-31', mmt('2026-10-20', '10:00'));
    const by = new Map(rows.map((r) => [r.sale_item_id, r.employee_id]));
    expect(by.get(ids.octHaircut ?? '')).toBe(E005);
    expect(by.get(ids.octShave ?? '')).toBe(E004);
  });

  it('refunded_amount counts only refunds recorded up to the cutoff', async () => {
    const at = async (cutoff: Date) =>
      new Map(
        (await lines('2026-10-01', '2026-10-31', cutoff)).rows.map((r) => [
          r.sale_item_id,
          r.refunded_amount,
        ]),
      );
    const before = await at(mmt('2026-10-07', '10:00'));
    expect([before.get(ids.octShave ?? ''), before.get(ids.octHaircut ?? '')]).toStrictEqual([
      0n,
      0n,
    ]);
    const mid = await at(mmt('2026-10-08', '10:00')); // at the instant: included
    expect([mid.get(ids.octShave ?? ''), mid.get(ids.octHaircut ?? '')]).toStrictEqual([
      3_000n,
      0n,
    ]);
    const after = await at(mmt('2026-10-13', '10:00'));
    expect([after.get(ids.octShave ?? ''), after.get(ids.octHaircut ?? '')]).toStrictEqual([
      3_000n,
      1_000n,
    ]);
  });

  it('pages are cut by sale item id: limit 1 gives two pages that together hold both lines', async () => {
    const first = await lines('2026-10-01', '2026-10-31', mmt('2026-10-20', '10:00'), 1);
    expect(first.rows).toHaveLength(1);
    expect(first.next).toBe(first.rows[0]?.sale_item_id);
    const second = await lines(
      '2026-10-01',
      '2026-10-31',
      mmt('2026-10-20', '10:00'),
      1,
      first.next,
    );
    expect(second.rows).toHaveLength(1);
    expect(second.next).toBeNull();
    expect(second.rows[0]?.sale_item_id).not.toBe(first.rows[0]?.sale_item_id);
  });
});

describe('add-payroll-runs · SalesInputs.refundItems', () => {
  const items = (from: string, to: string, recorded_after?: Date) =>
    run.run((tx) =>
      inputs().refundItems(tx, {
        from,
        to,
        limit: 1_000,
        cursor: null,
        ...(recorded_after ? { recorded_after } : {}),
      }),
    );

  it('lists the refund items by the refund business date, with the line description and amount', async () => {
    const { rows } = await items('2026-10-01', '2026-10-31');
    expect(
      rows.map((r) => [r.sale_item_id, r.business_date, r.amount, r.description]).sort(),
    ).toStrictEqual(
      [
        [ids.octShave, '2026-10-08', 3_000n, 'Shave'],
        [ids.octHaircut, '2026-10-12', 1_000n, 'Haircut'],
      ].sort(),
    );
    expect((await items('2026-10-09', '2026-10-31')).rows).toHaveLength(1);
  });

  it('recorded_after keeps only refunds recorded strictly later', async () => {
    const { rows } = await items('2026-10-01', '2026-10-31', mmt('2026-10-08', '10:00'));
    expect(rows.map((r) => r.amount)).toStrictEqual([1_000n]);
  });
});
