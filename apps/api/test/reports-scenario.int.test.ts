import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { effectiveSaleCtes } from '../src/modules/sales/repositories/effective-sale.repository.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { seedSalesScenario, type Scenario } from './builders/report-scenario.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-reports-sales tasks 1.10 and 1.11 — the scenario rows of design.md "Scenario rows" hold the worked figures
// the report tests of the later parts assert (B3, 05/Oct: services 35,000 · products 12,000 · refunds −8,000 · net
// 39,000 · 4 FINISHED sales · 3 service visits · collected 47,000 = cash 26,000 + KBZPay 21,000; company 45,000;
// October to date 53,000), and the set form of the effective performer, method and collector gives the latest
// adjustment of each target (P4-RULE-15 · reading 13).
const { B1, B3 } = FIXTURE_IDS.branches;
const { employees } = FIXTURE_IDS;
let s: SeededApp;
let rows: Scenario;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
  rows = await seedSalesScenario(s.prisma);
}, 60_000);
afterAll(() => s.close());

interface Figures {
  services: bigint;
  products: bigint;
  refunds: bigint;
  sales: bigint;
  visits: bigint;
}

/** The sums of FINISHED sales of the branches on the dates, as the reports will count them (lines net of discount). */
async function figures(branchIds: string[], from: string, to: string): Promise<Figures> {
  const [sums] = await s.prisma.$queryRaw<
    { services: bigint; products: bigint; sales: bigint; visits: bigint }[]
  >`
    SELECT coalesce(sum(si.line_total_amount) FILTER (WHERE si.line_type = 1), 0)::bigint AS services,
           coalesce(sum(si.line_total_amount) FILTER (WHERE si.line_type = 2), 0)::bigint AS products,
           count(DISTINCT sa.id)::bigint AS sales,
           count(DISTINCT sa.visit_id) FILTER (WHERE si.line_type = 1)::bigint AS visits
    FROM sales sa JOIN sale_items si ON si.sale_id = sa.id
    WHERE sa.status = 2 AND sa.branch_id = ANY(${branchIds}::uuid[])
      AND sa.business_date BETWEEN ${from}::date AND ${to}::date`;
  const [refund] = await s.prisma.$queryRaw<{ refunds: bigint }[]>`
    SELECT coalesce(sum(amount), 0)::bigint AS refunds FROM refunds
    WHERE kind = 1 AND branch_id = ANY(${branchIds}::uuid[])
      AND business_date BETWEEN ${from}::date AND ${to}::date`;
  return {
    ...(sums ?? { services: 0n, products: 0n, sales: 0n, visits: 0n }),
    refunds: refund?.refunds ?? 0n,
  };
}

describe('add-reports-sales · scenario rows · the worked figures of design.md hold', () => {
  it('B3 on 05/Oct: services 35,000, products 12,000, refunds 8,000, net 39,000, 4 sales, 3 service visits', async () => {
    const f = await figures([B3], '2026-10-05', '2026-10-05');
    expect(f).toStrictEqual({
      services: 35_000n,
      products: 12_000n,
      refunds: 8_000n,
      sales: 4n,
      visits: 3n,
    });
    expect(f.services + f.products - f.refunds).toBe(39_000n);
  });

  it('B3 on 04/Oct holds only S1 (8,000) and no refund; O1 and X1 are in no figure', async () => {
    expect(await figures([B3], '2026-10-04', '2026-10-04')).toMatchObject({
      services: 8_000n,
      refunds: 0n,
      sales: 1n,
    });
  });

  it('the company on 05/Oct nets 45,000 and October to 05/Oct nets 53,000', async () => {
    const day = await figures([B1, B3], '2026-10-05', '2026-10-05');
    expect(day.services + day.products - day.refunds).toBe(45_000n);
    const month = await figures([B1, B3], '2026-10-01', '2026-10-05');
    expect(month.services + month.products - month.refunds).toBe(53_000n);
  });

  it('collected money at B3 on 05/Oct is 47,000: cash 26,000 and KBZPay 21,000', async () => {
    const [paid] = await s.prisma.$queryRaw<{ total: bigint; cash: bigint; kbz: bigint }[]>`
      SELECT sum(p.amount)::bigint AS total,
             sum(p.amount) FILTER (WHERE m.code = 'CASH')::bigint AS cash,
             sum(p.amount) FILTER (WHERE m.code = 'KBZPAY')::bigint AS kbz
      FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
      JOIN sales sa ON sa.id = p.sale_id
      WHERE sa.status = 2 AND sa.branch_id = ${B3}::uuid AND sa.business_date = '2026-10-05'::date`;
    expect(paid).toStrictEqual({ total: 47_000n, cash: 26_000n, kbz: 21_000n });
  });

  it('the rows carry their flags: S3 late entry, S4 proxy recorded and REGULAR10, one rejected request, X1 incomplete', async () => {
    const [flags] = await s.prisma.$queryRaw<
      { late: bigint; proxy: bigint; coded: bigint; rejected: bigint; incomplete: bigint }[]
    >`
      SELECT (SELECT count(*) FROM visits WHERE is_late_entry)::bigint AS late,
             (SELECT count(*) FROM visits WHERE proxy_reason IS NOT NULL)::bigint AS proxy,
             (SELECT count(*) FROM sales WHERE discount_code_id = ${rows.regular10}::uuid AND discount_amount = 1000)::bigint AS coded,
             (SELECT count(*) FROM discount_requests WHERE status = 3)::bigint AS rejected,
             (SELECT count(*) FROM visits WHERE id = ${rows.x1VisitId}::uuid AND status = 0)::bigint AS incomplete`;
    expect(flags).toStrictEqual({ late: 1n, proxy: 1n, coded: 1n, rejected: 1n, incomplete: 1n });
  });
});

describe('add-reports-sales · effective sale · effectiveSaleCtes (design D8 · reading 13)', () => {
  const effective = async (saleId: string) => {
    const ids = Prisma.sql`SELECT ${saleId}::uuid`;
    return s.prisma.$queryRaw<
      { item: string; performer: string; method: string; collector: string }[]
    >`
      WITH ${effectiveSaleCtes(ids)}
      SELECT si.id AS item,
             COALESCE(ep.value_id, si.performed_by_employee_id) AS performer,
             COALESCE(em.value_id, p.payment_method_id) AS method,
             COALESCE(ec.value_id, p.collected_by_employee_id) AS collector
      FROM sale_items si
      JOIN payments p ON p.sale_id = si.sale_id
      LEFT JOIN eff_performer ep ON ep.target_id = si.id
      LEFT JOIN eff_method em ON em.target_id = p.id
      LEFT JOIN eff_collector ec ON ec.target_id = p.id
      WHERE si.sale_id = ${saleId}::uuid AND si.line_type = 1
      ORDER BY si.sort_order`;
  };

  it('is the stored value when there is no adjustment', async () => {
    const [row] = await effective(rows.s4.saleId);
    expect(row).toMatchObject({ performer: employees.E004, collector: employees.E005 });
  });

  it('is the latest adjustment of each target: a later row wins, a tie on the time goes to the larger id', async () => {
    const sale = rows.s2;
    const cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
    const at = new Date('2026-10-05T17:40:00+06:30');
    const make = (
      id: string,
      extra: {
        adjustment_type: number;
        sale_item_id?: string;
        payment_id?: string;
        new_employee_id?: string;
        new_payment_method_id?: string;
      },
    ) =>
      s.prisma.sale_adjustments.create({
        data: {
          id,
          sale_id: sale.saleId,
          reason: 'Correction',
          adjusted_by_user_id: FIXTURE_IDS.users.E001,
          adjusted_at: at,
          ...extra,
        },
      });
    const item = sale.items[1] ?? '';
    await make('00000000-0000-7000-8000-000000000001', {
      adjustment_type: 2,
      sale_item_id: item,
      new_employee_id: employees.E005,
    });
    await make('00000000-0000-7000-8000-000000000002', {
      adjustment_type: 2,
      sale_item_id: item,
      new_employee_id: employees.E006,
    });
    await make('00000000-0000-7000-8000-000000000003', {
      adjustment_type: 3,
      payment_id: sale.payments[0] ?? '',
      new_employee_id: employees.E002,
    });
    await make('00000000-0000-7000-8000-000000000004', {
      adjustment_type: 1,
      payment_id: sale.payments[0] ?? '',
      new_payment_method_id: cash,
    });
    const rowsOf = await effective(sale.saleId);
    // Line 1 (Haircut) keeps Ko Aung; line 2 (Shave) goes to Ko Htet — the later id of the tie.
    expect(rowsOf.map((row) => row.performer)).toStrictEqual([
      employees.E004,
      employees.E006,
      employees.E004,
    ]);
    expect(rowsOf.every((row) => row.method === cash && row.collector === employees.E002)).toBe(
      true,
    );
    // Another sale is untouched by the first one's adjustments.
    expect((await effective(rows.s4.saleId))[0]?.performer).toBe(employees.E004);
  });
});
