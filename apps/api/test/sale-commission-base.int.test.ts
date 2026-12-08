import { randomUUID } from 'node:crypto';

import { SaleItemLineType, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CommissionRegistry } from '../src/modules/commission/index.js';
import { SaleCommissionBase } from '../src/modules/sales/commission/sale-commission-base.js';
import { buildSaleLine } from './builders/commission.js';
import { finished, mmt } from './helpers/estimate-sales.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-estimate task 2.1 — "The base is the performer's net SERVICE lines of this sale" (P4-RULE-20 ·
// P4-RULE-15 · P5-RULE-02 · D-COM-02 · D-COM-03), on real tables: two performers on one sale, TRANSPORT_FEE and PRODUCT
// not counted, a removed line, a line discount, a refund, a PERFORMER adjustment, and for a whole month Σ over the
// employee's finished sales equals the `CommissionableSales` figure (one shared SQL fragment).
const { branches, employees, services, products } = FIXTURE_IDS;
let t: SeededApp;
let bases: SaleCommissionBase;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  bases = t.app.get(SaleCommissionBase);
});
afterAll(async () => {
  await t.close();
});

const baseOf = (sale: string, person: keyof typeof employees) =>
  bases.forPerformer(t.prisma, sale, employees[person]);

/** An OPEN sale of B3 with the given lines (a line has an employee when it is a SERVICE line). */
async function openSale(
  lines: readonly {
    type: SaleItemLineType;
    amount: number;
    employee?: keyof typeof employees;
    removed?: boolean;
    discount?: number;
  }[],
): Promise<string> {
  const saleId = randomUUID();
  const total = lines.map((line) => BigInt(line.amount)).reduce((sum, value) => sum + value, 0n);
  await t.prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: branches.B3,
      status: SaleStatus.OPEN,
      subtotal_amount: total,
      total_amount: total,
    },
  });
  for (const [index, line] of lines.entries()) {
    await t.prisma.sale_items.create({
      data: {
        id: randomUUID(),
        sale_id: saleId,
        sort_order: index + 1,
        line_type: line.type,
        service_id: line.type === SaleItemLineType.SERVICE ? services.HAIRCUT : null,
        product_id: line.type === SaleItemLineType.PRODUCT ? products.POMADE : null,
        performed_by_employee_id: line.employee === undefined ? null : employees[line.employee],
        description_mm: 'Test line',
        list_price_amount: BigInt(line.amount),
        unit_price_amount: BigInt(line.amount),
        line_discount_amount: BigInt(line.discount ?? 0),
        ...(line.removed === true
          ? {
              removed_at: new Date('2026-10-05T09:30:00+06:30'),
              removed_by_user_id: FIXTURE_IDS.users.E001,
              removed_reason: 'Test removal',
            }
          : {}),
      },
    });
  }
  return saleId;
}

describe('add-commission-estimate · sales-checkout · The base is the performer’s net SERVICE lines', () => {
  it('Scenario: Only the barber’s own lines — 10,000 for Ko Aung, 3,000 for Ko Min, null for a bystander', async () => {
    const sale = await openSale([
      { type: SaleItemLineType.SERVICE, amount: 10_000, employee: 'E004' },
      { type: SaleItemLineType.SERVICE, amount: 3_000, employee: 'E005' },
    ]);
    expect(await baseOf(sale, 'E004')).toBe(10_000n);
    expect(await baseOf(sale, 'E005')).toBe(3_000n);
    expect(await baseOf(sale, 'E006')).toBeNull();
  });

  it('Scenario: Transport fee and product do not count, and a removed line does not count', async () => {
    const sale = await openSale([
      { type: SaleItemLineType.SERVICE, amount: 10_000, employee: 'E004' },
      { type: SaleItemLineType.TRANSPORT_FEE, amount: 6_000 },
      { type: SaleItemLineType.PRODUCT, amount: 5_000 },
      { type: SaleItemLineType.SERVICE, amount: 4_000, employee: 'E004', removed: true },
    ]);
    expect(await baseOf(sale, 'E004')).toBe(10_000n);
  });

  it('Scenario: A product-only sale gives null (the caller performs no SERVICE line)', async () => {
    const sale = await openSale([{ type: SaleItemLineType.PRODUCT, amount: 5_000 }]);
    expect(await baseOf(sale, 'E004')).toBeNull();
  });

  it('Scenario: A discounted line is net — 8,000', async () => {
    const sale = await openSale([
      { type: SaleItemLineType.SERVICE, amount: 10_000, employee: 'E004', discount: 2_000 },
    ]);
    expect(await baseOf(sale, 'E004')).toBe(8_000n);
  });

  it('Scenario: A refund of 4,000 leaves 6,000; a refund of 10,000 leaves 0 (the line still counts as a line)', async () => {
    const part = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      finishedAt: mmt('2028-05-02'),
      refund: 4_000,
    });
    expect(await baseOf(part.saleId, 'E004')).toBe(6_000n);
    const full = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      finishedAt: mmt('2028-05-03'),
      refund: 10_000,
    });
    expect(await baseOf(full.saleId, 'E004')).toBe(0n);
  });

  it('Scenario: A PERFORMER adjustment moves the line to the new performer', async () => {
    const moved = await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      finishedAt: mmt('2028-05-04'),
      performerAdjustment: 'E005',
    });
    expect(await baseOf(moved.saleId, 'E004')).toBeNull();
    expect(await baseOf(moved.saleId, 'E005')).toBe(10_000n);
  });

  it('Scenario: for a whole month Σ over the finished sales equals the port’s figure (one shared fragment)', async () => {
    const ids: string[] = [];
    const lines: [number, string, Partial<Parameters<typeof buildSaleLine>[1]>][] = [
      [10_000, '2028-06-02', {}],
      [15_000, '2028-06-09', { refund: 3_000 }],
      [8_000, '2028-06-15', { discount: 2_000 }],
      [12_000, '2028-06-20', { performerAdjustment: 'E005' }],
    ];
    for (const [amount, day, more] of lines) {
      ids.push((await finished(t, 'E008', amount, mmt(day), more)).saleId);
    }
    let sum = 0n;
    for (const id of ids) sum += (await baseOf(id, 'E008')) ?? 0n;
    const port = await t.app.get(CommissionRegistry).sales.base(t.prisma, [
      {
        key: 'month',
        employee_id: employees.E008,
        branch_id: null,
        from: '2028-06-01',
        to: '2028-06-30',
      },
    ]);
    expect(sum).toBe(port.get('month'));
    expect(sum).toBe(10_000n + 12_000n + 6_000n);
  });
});
