import { randomUUID } from 'node:crypto';

import { type Mmk, SaleItemLineType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { Eligibility } from '../src/modules/catalog/index.js';
import { Sales } from '../src/modules/sales/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-booking-visit-start tasks 2.11 / 2.12 (money rule, tests first — NV-1 = A · design D3 / D11 · P4-RULE-04 ·
// D-SVC-06): `Sales.addTransportLine` writes the one TRANSPORT_FEE row and the totals follow it; `Eligibility.isHomeAllowed`
// is the check START makes for a performer who is not the booked barber. Monday 05/Oct/2026 10:10 AM at B3.
const { services, branches, employees } = FIXTURE_IDS;
const MIN = 'E005';

let s: SeededApp;
let api: WalkinHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:10:00+06:30'));
  api = walkinHttp(s);
});
afterAll(() => s.close());

/** The sale of a new walk-in visit of Ko Min with a Haircut (8,000), and the row the writer left. */
async function writeFee(fee: bigint) {
  const visit = await api.start(MIN, [services.HAIRCUT]);
  const sale = await s.prisma.sales.findUniqueOrThrow({ where: { id: visit.sale.id } });
  const lineId = await s.app
    .get(TransactionRunner)
    .run((tx) => s.app.get(Sales).addTransportLine(tx, sale, { fee_amount: fee as Mmk }));
  return { saleId: sale.id, lineId };
}
const fees = (saleId: string) =>
  s.prisma.sale_items.findMany({
    where: { sale_id: saleId, line_type: SaleItemLineType.TRANSPORT_FEE },
  });

describe('Sales.addTransportLine (task 2.12)', () => {
  it('Scenario: one fee line — quantity 1, list = unit = 6,000, no discount, no performer, the owner texts; the total follows', async () => {
    const { saleId, lineId } = await writeFee(6_000n);
    const [line, ...rest] = await fees(saleId);
    expect(rest).toStrictEqual([]);
    expect(line).toMatchObject({
      id: lineId,
      line_type: SaleItemLineType.TRANSPORT_FEE,
      quantity: 1,
      list_price_amount: 6_000n,
      unit_price_amount: 6_000n,
      line_discount_amount: 0n,
      performed_by_employee_id: null,
      service_id: null,
      service_variant_id: null,
      product_id: null,
      booking_item_id: null,
      description_en: 'Transport fee',
      description_mm: 'ကားခ',
      removed_at: null,
    });
    const sale = await s.prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
    expect([sale.subtotal_amount, sale.total_amount]).toStrictEqual([14_000n, 14_000n]);
  });

  it('Scenario: A fee of 0 is still a line — subtotal 8,000 (8,000 + 0)', async () => {
    const { saleId } = await writeFee(0n);
    const lines = await fees(saleId);
    expect(lines).toHaveLength(1);
    expect([lines[0]?.list_price_amount, lines[0]?.unit_price_amount]).toStrictEqual([0n, 0n]);
    const sale = await s.prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
    expect(sale.subtotal_amount).toBe(8_000n);
  });
});

describe('Eligibility.isHomeAllowed (task 2.12 · NV-1 = A)', () => {
  const E = (employee: string, date = '2026-10-05', branch: string = branches.B3) =>
    s.app.get(Eligibility).isHomeAllowed(s.prisma, {
      employee_id: employee,
      branch_id: branch,
      service_id: services.HAIRCUT,
      date,
    });
  // Ko Min's open Haircut row at B3 comes from the fixtures (from 01/Sep, no home service); one open row per
  // (employee, branch, service) may exist (`eligibility_one_open`), so the scenarios change that row.
  const ownRow = () =>
    s.prisma.employee_service_eligibilities.findFirstOrThrow({
      where: {
        employee_id: employees.E005,
        branch_id: branches.B3,
        service_id: services.HAIRCUT,
        effective_to: null,
        archived_at: null,
      },
    });
  const change = async (data: Record<string, unknown>) =>
    s.prisma.employee_service_eligibilities.update({ where: { id: (await ownRow()).id }, data });

  it('Scenario: Ko Min has no home_allowed row, so isHomeAllowed is false while isEligible stays true', async () => {
    expect(await E(employees.E005)).toBe(false);
    expect(
      await s.app.get(Eligibility).isEligible(s.prisma, {
        employee_id: employees.E005,
        branch_id: branches.B3,
        service_id: services.HAIRCUT,
        date: '2026-10-05',
      }),
    ).toBe(true);
  });

  it('Scenario: a row with home_allowed from 01/Sep is true on and after that day, false before it, and until its end', async () => {
    await change({ home_allowed: true });
    expect(await E(employees.E005, '2026-10-05')).toBe(true);
    expect(await E(employees.E005, '2026-09-01')).toBe(true);
    expect(await E(employees.E005, '2026-08-31')).toBe(false);
    await change({ effective_to: new Date('2026-10-04T00:00:00Z') });
    expect(await E(employees.E005, '2026-10-04')).toBe(true);
    expect(await E(employees.E005, '2026-10-05')).toBe(false);
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: employees.E005, branch_id: branches.B3, service_id: services.HAIRCUT },
      data: { home_allowed: false, effective_to: null },
    });
  });

  it('Scenario: an archived row, a row without home_allowed and a row of another branch do not count', async () => {
    await change({ home_allowed: true, archived_at: new Date('2026-09-15T00:00:00Z') });
    expect(await E(employees.E005)).toBe(false);
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: employees.E005, branch_id: branches.B3, service_id: services.HAIRCUT },
      data: { home_allowed: false, archived_at: null },
    });
    expect(await E(employees.E005)).toBe(false);
    await s.prisma.employee_service_eligibilities.create({
      data: {
        id: randomUUID(),
        employee_id: employees.E005,
        branch_id: branches.B1,
        service_id: services.HAIRCUT,
        effective_from: new Date('2026-09-03T00:00:00Z'),
        home_allowed: true,
      },
    });
    expect(await E(employees.E005)).toBe(false);
    expect(await E(employees.E005, '2026-10-05', branches.B1)).toBe(true);
  });
});
