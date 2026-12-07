import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { SalesRevenue } from '../src/modules/sales/index.js';
import { type SentQuery, queriesOf } from './helpers/statements.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-pnl task 2.4 (design D2 · ADR-015 item 3 · CG-DB-09) — `EXPLAIN` of the three statements of `SalesRevenue` on a
// generated year of `sales` and `refunds`: a month of a branch list reads them through the `(branch_id, business_date)`
// indexes, never a sequential scan. The rows are generated with `generate_series`: 3 branches × 365 days × 20 sales
// with one line each, and 3 refunds a day. No planner setting is changed; `ANALYZE` runs first, as after a load.
const { branches, users, products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T20:00:00+06:30');

let s: SeededApp;
let prisma: PrismaService;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  const cash = await prisma.payment_methods.findFirstOrThrow({
    where: { code: 'CASH' },
    select: { id: true },
  });
  // A FINISHED sale takes no new line (`finished_immutable`), so each sale is written OPEN, gets its line, and is
  // finished by one UPDATE from a temporary plan table — all on one connection.
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`
        CREATE TEMP TABLE gen_sales ON COMMIT DROP AS
        SELECT gen_random_uuid() AS id, b.id AS branch_id, b.n, g.ts::date AS day, k,
               extract(month from g.ts)::int AS month, extract(day from g.ts)::int * 100 + k AS seq
        FROM (VALUES (1, ${branches.B1}::uuid), (2, ${branches.B2}::uuid), (3, ${branches.B3}::uuid)) AS b(n, id),
             generate_series('2025-01-01'::timestamp, '2025-12-31'::timestamp, interval '1 day') AS g(ts),
             generate_series(1, 20) AS k`;
      await tx.$executeRaw`
        INSERT INTO sales (id, client_request_id, branch_id, status)
        SELECT id, gen_random_uuid(), branch_id, 1 FROM gen_sales`;
      await tx.$executeRaw`
        INSERT INTO sale_items (id, sale_id, sort_order, line_type, product_id, description_mm, quantity,
                                list_price_amount, unit_price_amount, line_discount_amount)
        SELECT gen_random_uuid(), id, 1, 2, ${products.POMADE}::uuid, 'Pomade', 1, 8000, 8000, 0 FROM gen_sales`;
      await tx.$executeRaw`
        UPDATE sales s SET status = 2, subtotal_amount = 8000, discount_amount = 0, total_amount = 8000,
          receipt_number = 'G' || g.n || '-2025-' || (ARRAY['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'])[g.month]
                           || '-' || lpad(g.seq::text, 5, '0'),
          receipt_year = 2025, receipt_month = g.month, receipt_seq = g.seq,
          finished_at = (g.day + time '10:00') AT TIME ZONE 'Asia/Yangon', finished_by_user_id = ${users.E001}::uuid,
          business_date = g.day
        FROM gen_sales g WHERE s.id = g.id`;
    },
    { timeout: 240_000, maxWait: 60_000 },
  );
  await prisma.$executeRaw`
    INSERT INTO refunds (id, client_request_id, sale_id, branch_id, kind, payment_method_id, amount, reason,
                         refund_receipt_number, receipt_year, receipt_month, receipt_seq, business_date, refunded_at,
                         refunded_by_user_id)
    SELECT gen_random_uuid(), gen_random_uuid(), s.id, s.branch_id, 1, ${cash.id}::uuid, 1000, 'Generated',
           'G' || substr(s.receipt_number, 2, 1) || '-RF-2025-' || substr(s.receipt_number, 9, 3) || '-' || substr(s.receipt_number, 13),
           s.receipt_year, s.receipt_month, s.receipt_seq, s.business_date, s.finished_at + interval '1 hour',
           ${users.E001}::uuid
    FROM sales s WHERE s.receipt_number LIKE 'G_-2025-%' AND s.receipt_seq % 100 <= 3`;
  await prisma.$executeRawUnsafe('ANALYZE');
}, 300_000);
afterAll(() => s.close());

describe('2.4 · the sales read uses its indexes on a generated year', () => {
  it('the set is the size the scenario names', async () => {
    expect(await prisma.sales.count({ where: { receipt_number: { startsWith: 'G' } } })).toBe(
      3 * 365 * 20,
    );
  });

  it('EXPLAIN of the statements for one branch and one month: no sequential scan of sales or refunds', async () => {
    const revenue = s.app.get(SalesRevenue);
    const sent = await queriesOf(() =>
      revenue.figures(prisma, { scope: [branches.B3], from: '2025-06-01', to: '2025-06-30' }),
    );
    const reads: SentQuery[] = sent.filter((query) => /^\s*SELECT/i.test(query.sql));
    expect(reads.length).toBeGreaterThanOrEqual(3);
    const plans: string[] = [];
    for (const query of reads) {
      const rows = await prisma.$queryRawUnsafe<Record<string, string>[]>(
        `EXPLAIN ${query.sql}`,
        ...query.args,
      );
      plans.push(rows.map((row) => row['QUERY PLAN']).join('\n'));
    }
    const plan = plans.join('\n');
    expect(plan).not.toMatch(/Seq Scan on (?:"?public"?\.)?"?sales"?/);
    expect(plan).not.toMatch(/Seq Scan on (?:"?public"?\.)?"?refunds"?/);
    expect(plan).toMatch(/Index (?:Only )?Scan|Bitmap Index Scan/);
  }, 60_000);

  it('byMonth over the year reads the same three statements: 12 months, ascending', async () => {
    const revenue = s.app.get(SalesRevenue);
    const sent = await queriesOf(() =>
      revenue.byMonth(prisma, { scope: [branches.B3], from_month: '2025-01', to_month: '2025-12' }),
    );
    expect(sent.filter((query) => /^\s*SELECT/i.test(query.sql))).toHaveLength(3);
    const months = await revenue.byMonth(prisma, {
      scope: [branches.B3],
      from_month: '2025-01',
      to_month: '2025-12',
    });
    expect(months).toHaveLength(12);
    expect(months[0]?.services_amount).toBe(0n);
    expect(months[0]?.sales_net_amount).toBeGreaterThan(0n);
  }, 60_000);
});
