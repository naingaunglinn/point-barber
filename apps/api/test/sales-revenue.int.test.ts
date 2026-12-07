import { RefundKind, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ReadScope } from '../src/common/access/read-scope.js';
import { type Tx, TransactionRunner } from '../src/common/database/transaction-runner.js';
import { SalesRevenue } from '../src/modules/sales/index.js';
import { buildFinishedSale, buildRefund } from './builders/pnl.js';
import { seedPnlStory, type PnlStory } from './builders/pnl-story.js';
import { rolledBack } from './helpers/rolled-back.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-pnl tasks 2.1 – 2.4 — `SalesRevenue.figures` and `.byMonth` (design D2 · P7-RULE-17 · P5-RULE-02 · RF-1 ·
// CG-TIME-05) on the September and October rows of the spec Purpose. The scenarios that add rows write them inside a
// transaction that is rolled back, so every scenario starts from the same story. Real PostgreSQL.
const { branches } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T20:00:00+06:30');
const B3: ReadScope = [branches.B3];
const at = (day: string, time = '14:00'): Date => new Date(`${day}T${time}:00+06:30`);

let s: SeededApp;
let story: PnlStory;
let run: TransactionRunner['run'];
let revenue: SalesRevenue;

beforeAll(async () => {
  s = await seededApp(NOW);
  story = await seedPnlStory(s.prisma);
  const runner = s.app.get(TransactionRunner);
  run = runner.run.bind(runner);
  revenue = s.app.get(SalesRevenue);
}, 120_000);
afterAll(() => s.close());

const figures = (scope: ReadScope, from: string, to: string, db?: Tx) =>
  db === undefined
    ? run((tx) => revenue.figures(tx, { scope, from, to }))
    : revenue.figures(db, { scope, from, to });
const month = (scope: ReadScope, m: string, db?: Tx) => {
  const last = m === '2026-09' ? '2026-09-30' : '2026-10-31';
  return figures(scope, `${m}-01`, last, db);
};
const kyat = (n: number) => moneyFromWire(n);
const haircut = (price = 8_000) => ({
  service: 'HAIRCUT' as const,
  name: 'Haircut',
  price,
  by: 'E004' as const,
});

describe('2.1 · revenue by type (P7-RULE-17 · D-SVC-06 · D-FIN-05)', () => {
  it('B3 in September: services 88,000, products 12,000, transport 6,000', async () => {
    const f = await month(B3, '2026-09');
    expect(f.services_amount).toBe(kyat(88_000));
    expect(f.products_amount).toBe(kyat(12_000));
    expect(f.transport_amount).toBe(kyat(6_000));
    expect(f.finished_sales_count).toBe(10);
  });

  it('the discount is already in the lines: 7,273 + 2,727 = 10,000, not 11,000', async () => {
    const f = await figures(B3, '2026-09-22', '2026-09-22');
    expect(f.services_amount).toBe(kyat(10_000));
  });

  it('service charge 400 is revenue, tax 420 is in no revenue member and no sales net', async () => {
    const f = await month(B3, '2026-09');
    expect(f.service_charge_amount).toBe(kyat(400));
    expect(f.tax_amount).toBe(kyat(420));
    // 88,000 + 12,000 + 6,000 + 400 − 3,000
    expect(f.sales_net_amount).toBe(kyat(103_400));
    const sale = await figures(B3, '2026-09-30', '2026-09-30');
    expect(sale.services_amount).toBe(kyat(8_000));
    expect(sale.products_amount).toBe(kyat(12_000));
  });

  it('the default: October at B3 has service charge 0', async () => {
    expect((await month(B3, '2026-10')).service_charge_amount).toBe(kyat(0));
  });

  it('OPEN and CANCELLED sales and a removed line add nothing', async () => {
    const before = await month(B3, '2026-09');
    await rolledBack(run, async (tx) => {
      const base = { branch: branches.B3, at: at('2026-09-28') };
      await buildFinishedSale(tx, {
        ...base,
        receipt: 'B3-OPEN-1',
        lines: [haircut()],
        state: 'open',
      });
      await buildFinishedSale(tx, {
        ...base,
        receipt: 'B3-CANCELLED-1',
        lines: [haircut()],
        state: 'cancelled',
      });
      await buildFinishedSale(tx, {
        ...base,
        receipt: 'B3-2026-SEP-00011',
        lines: [
          haircut(1_000),
          { service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E004', removed: true },
        ],
      });
      const after = await month(B3, '2026-09', tx);
      // only the 1,000 of the active line of the third sale
      expect(after.services_amount).toBe(kyat(88_000 + 1_000));
      expect(after.finished_sales_count).toBe(11);
      expect(after.products_amount).toBe(before.products_amount);
    });
  });

  it('a difference sale is an ordinary FINISHED sale: October at B3 becomes 47,000', async () => {
    await rolledBack(run, async (tx) => {
      await buildFinishedSale(tx, {
        receipt: 'B3-2026-OCT-00005',
        branch: branches.B3,
        at: at('2026-10-05', '16:00'),
        lines: [haircut(3_000)],
      });
      expect((await month(B3, '2026-10', tx)).services_amount).toBe(kyat(47_000));
    });
  });

  it('services equal the commission base of P5-RULE-02: the SERVICE lines of line_total_amount', async () => {
    const base = await s.prisma.$queryRaw<{ total: bigint }[]>`
      SELECT COALESCE(SUM(i.line_total_amount), 0)::bigint AS total
      FROM sale_items i JOIN sales s ON s.id = i.sale_id
      WHERE s.status = 2 AND i.removed_at IS NULL AND i.line_type = 1 AND s.branch_id = ${branches.B3}::uuid
        AND s.business_date BETWEEN '2026-09-01'::date AND '2026-09-30'::date`;
    expect(base[0]?.total).toBe(88_000n);
    expect((await month(B3, '2026-09')).services_amount).toBe(base[0]?.total);
  });

  it('every fixture sale: Σ line_total + service charge = total − tax', async () => {
    const rows = await s.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*)::bigint AS n FROM sales s WHERE s.status = 2
        AND (SELECT COALESCE(SUM(i.line_total_amount), 0) FROM sale_items i
             WHERE i.sale_id = s.id AND i.removed_at IS NULL) + s.service_charge_amount
            = s.total_amount - s.tax_amount`;
    expect(rows[0]?.n).toBe(BigInt(story.sales.size));
  });

  it('another branch: B1 in October is 60,000 and nothing of B2 or B3', async () => {
    const f = await month([branches.B1], '2026-10');
    expect(f.services_amount).toBe(kyat(60_000));
    expect(f.finished_sales_count).toBe(10);
  });

  it('an unverified KBZPay sale still counts', async () => {
    await rolledBack(run, async (tx) => {
      await buildFinishedSale(tx, {
        receipt: 'B3-2026-OCT-00006',
        branch: branches.B3,
        at: at('2026-10-05', '16:30'),
        lines: [haircut()],
        payments: [{ method: 'KBZPAY', amount: 8_000, by: 'E004', reference: 'KBZ0009990001' }],
      });
      expect((await month(B3, '2026-10', tx)).services_amount).toBe(kyat(52_000));
    });
  });

  it('the month of a sale is its business date: 00:00 on 01/Oct (17:30 UTC on 30/Sep) is October', async () => {
    await rolledBack(run, async (tx) => {
      await buildFinishedSale(tx, {
        receipt: 'B3-2026-OCT-00007',
        branch: branches.B3,
        at: at('2026-10-01', '00:00'),
        lines: [haircut()],
        visit: false,
      });
      expect((await month(B3, '2026-09', tx)).services_amount).toBe(kyat(88_000));
      expect((await month(B3, '2026-10', tx)).services_amount).toBe(kyat(52_000));
    });
  });

  it('a late entry counts on its service day: finished on 02/Oct for 29/Sep it is September', async () => {
    await rolledBack(run, async (tx) => {
      await buildFinishedSale(tx, {
        receipt: 'B3-2026-SEP-00012',
        branch: branches.B3,
        at: at('2026-09-29', '11:00'),
        lines: [haircut()],
        visit: false,
      });
      expect((await month(B3, '2026-09', tx)).services_amount).toBe(kyat(96_000));
      expect((await month(B3, '2026-10', tx)).services_amount).toBe(kyat(44_000));
    });
  });
});

describe('2.2 · refunds (P7-RULE-17 · owner F6 · RF-1 · D-PAY-05)', () => {
  it('a refund in the same month: September −3,000', async () => {
    expect((await month(B3, '2026-09')).refunds_amount).toBe(kyat(-3_000));
  });

  it('a refund of an earlier month’s sale lowers the refund month only', async () => {
    const october = await month(B3, '2026-10');
    expect(october.refunds_amount).toBe(kyat(-8_000));
    expect(october.sales_net_amount).toBe(kyat(36_000));
    const september = await month(B3, '2026-09');
    expect(september.refunds_amount).toBe(kyat(-3_000));
    expect(september.sales_net_amount).toBe(kyat(103_400));
  });

  it('kind 2 returns are not revenue: the automatic change of 2,000 and a manual 5,000', async () => {
    await rolledBack(run, async (tx) => {
      const sale = story.sales.get('B3-2026-SEP-00001');
      await buildRefund(tx, {
        saleId: sale?.saleId ?? '',
        branch: branches.B3,
        kind: RefundKind.OVERPAYMENT_RETURN,
        amount: kyat(5_000),
        receipt: 'B3-RF-2026-SEP-00003',
        businessDate: '2026-09-28',
      });
      const f = await month(B3, '2026-09', tx);
      expect(f.refunds_amount).toBe(kyat(-3_000));
      expect(f.sales_net_amount).toBe(kyat(103_400));
    });
  });

  it('a KBZPay refund counts like a cash one: −3,000 − 3,000', async () => {
    await rolledBack(run, async (tx) => {
      const sale = story.sales.get('B3-2026-SEP-00006');
      await buildRefund(tx, {
        saleId: sale?.saleId ?? '',
        branch: branches.B3,
        kind: RefundKind.SALE_REFUND,
        amount: kyat(3_000),
        receipt: 'B3-RF-2026-SEP-00003',
        businessDate: '2026-09-29',
        method: 'KBZPAY',
        items: [{ saleItemId: sale?.items[1] ?? '', quantity: 1, amount: kyat(3_000) }],
      });
      expect((await month(B3, '2026-09', tx)).refunds_amount).toBe(kyat(-6_000));
    });
  });

  it('the refund month is decided at midnight in Myanmar: 23:59 on 30/Sep and 00:00 on 01/Oct', async () => {
    await rolledBack(run, async (tx) => {
      const sale = story.sales.get('B3-2026-SEP-00004');
      const item = sale?.items[0] ?? '';
      const make = (receipt: string, instant: Date) =>
        buildRefund(tx, {
          saleId: sale?.saleId ?? '',
          branch: branches.B3,
          kind: RefundKind.SALE_REFUND,
          amount: kyat(2_000),
          receipt,
          at: instant,
          items: [{ saleItemId: item, quantity: 1, amount: kyat(2_000) }],
        });
      await make('B3-RF-2026-SEP-00004', at('2026-09-30', '23:59'));
      await make('B3-RF-2026-OCT-00003', at('2026-10-01', '00:00'));
      expect((await month(B3, '2026-09', tx)).refunds_amount).toBe(kyat(-5_000));
      expect((await month(B3, '2026-10', tx)).refunds_amount).toBe(kyat(-10_000));
    });
  });

  it('the service charge is not returned: refunding the Haircut line of SEP-00010 on 03/Oct', async () => {
    await rolledBack(run, async (tx) => {
      const sale = story.sales.get('B3-2026-SEP-00010');
      await buildRefund(tx, {
        saleId: sale?.saleId ?? '',
        branch: branches.B3,
        kind: RefundKind.SALE_REFUND,
        amount: kyat(8_000),
        receipt: 'B3-RF-2026-OCT-00004',
        businessDate: '2026-10-03',
        items: [{ saleItemId: sale?.items[0] ?? '', quantity: 1, amount: kyat(8_000) }],
      });
      expect((await month(B3, '2026-10', tx)).refunds_amount).toBe(kyat(-16_000));
      expect((await month(B3, '2026-09', tx)).service_charge_amount).toBe(kyat(400));
    });
  });

  it('a refund belongs to the branch of the sale: B1 −6,000, B3 unchanged', async () => {
    await rolledBack(run, async (tx) => {
      const sale = story.sales.get('B1-2026-OCT-00001');
      await buildRefund(tx, {
        saleId: sale?.saleId ?? '',
        branch: branches.B1,
        kind: RefundKind.SALE_REFUND,
        amount: kyat(6_000),
        receipt: 'B1-RF-2026-OCT-00001',
        businessDate: '2026-10-04',
        items: [{ saleItemId: sale?.items[0] ?? '', quantity: 1, amount: kyat(6_000) }],
      });
      expect((await month([branches.B1], '2026-10', tx)).refunds_amount).toBe(kyat(-6_000));
      expect((await month(B3, '2026-10', tx)).refunds_amount).toBe(kyat(-8_000));
    });
  });

  it('a range that is not a month: 20/Sep – 30/Sep at B3 is 74,400', async () => {
    const f = await figures(B3, '2026-09-20', '2026-09-30');
    expect(f.services_amount).toBe(kyat(59_000));
    expect(f.products_amount).toBe(kyat(12_000));
    expect(f.transport_amount).toBe(kyat(6_000));
    expect(f.service_charge_amount).toBe(kyat(400));
    expect(f.refunds_amount).toBe(kyat(-3_000));
    expect(f.sales_net_amount).toBe(kyat(74_400));
  });

  it("scope 'all' covers every branch: October services 174,000, refunds −8,000, net 166,000", async () => {
    const f = await month('all', '2026-10');
    expect(f.services_amount).toBe(kyat(174_000));
    expect(f.refunds_amount).toBe(kyat(-8_000));
    expect(f.sales_net_amount).toBe(kyat(166_000));
  });

  it('an empty scope or a quiet month answers zeros', async () => {
    expect((await month([], '2026-10')).sales_net_amount).toBe(kyat(0));
    const quiet = await figures('all', '2025-01-01', '2025-01-31');
    expect(quiet).toStrictEqual({
      services_amount: 0n,
      products_amount: 0n,
      transport_amount: 0n,
      service_charge_amount: 0n,
      tax_amount: 0n,
      refunds_amount: 0n,
      sales_net_amount: 0n,
      finished_sales_count: 0,
    });
  });
});

describe('2.4 · byMonth equals figures', () => {
  it('B3 from 2026-09 to 2026-10: each member equals the single call (October 36,000 = 44,000 − 8,000)', async () => {
    const months = await run((tx) =>
      revenue.byMonth(tx, { scope: B3, from_month: '2026-09', to_month: '2026-10' }),
    );
    expect(months.map((entry) => entry.month)).toStrictEqual(['2026-09', '2026-10']);
    expect(months[0]).toStrictEqual({ month: '2026-09', ...(await month(B3, '2026-09')) });
    expect(months[1]).toStrictEqual({ month: '2026-10', ...(await month(B3, '2026-10')) });
    expect(months[1]?.sales_net_amount).toBe(kyat(36_000));
  });

  it('months with no sale are listed with zeros, ascending', async () => {
    const months = await run((tx) =>
      revenue.byMonth(tx, { scope: B3, from_month: '2026-07', to_month: '2026-09' }),
    );
    expect(months.map((entry) => [entry.month, entry.sales_net_amount])).toStrictEqual([
      ['2026-07', kyat(0)],
      ['2026-08', kyat(0)],
      ['2026-09', kyat(103_400)],
    ]);
  });

  it('an inverted range is empty and an all-branch month matches figures', async () => {
    expect(
      await run((tx) =>
        revenue.byMonth(tx, { scope: 'all', from_month: '2026-10', to_month: '2026-09' }),
      ),
    ).toStrictEqual([]);
    const [october] = await run((tx) =>
      revenue.byMonth(tx, { scope: 'all', from_month: '2026-10', to_month: '2026-10' }),
    );
    expect(october?.sales_net_amount).toBe(kyat(166_000));
  });
});
