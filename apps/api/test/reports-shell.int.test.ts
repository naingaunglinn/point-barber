import { type Metric, type ReportCommonQuery, reportCommonQuerySchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type Tx, TransactionRunner } from '../src/common/database/transaction-runner.js';
import {
  type ReportDefinition,
  ReportRegistry,
  ReportRunner,
} from '../src/modules/platform/index.js';
import type { RunInput } from '../src/modules/platform/reports/report-runner.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-sales tasks 1.5, 1.6 and 1.9 — spec "A report needs its code for every branch it reads", "The
// catalogue lists the built reports the caller holds", "The period is at most 366 business dates and never in the
// future" and "Every report reads one read-only snapshot within 15 seconds" (P8-RULE-14 · P8.RPT.01 – .06 ·
// ADR-012 · ADR-015). Part A has no real report: a probe report is registered as ① in this application, so the
// shell is exercised on its own. Monday 05/Oct/2026 6:00 PM MMT; Ma Hnin is Manager (B3), Ko Aung a Barber.
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const now = new Date('2026-10-05T18:00:00+06:30');
let t: SeededApp;
let runs = 0;
let seen: ReportCommonQuery | undefined;

// The probe's summary counts the company's branches; its run is counted, so "nothing read on a refusal" is a fact.
const probe: ReportDefinition<ReportCommonQuery> = {
  key: 'sales',
  number: 1,
  code: 'report_sales.view',
  level: 'branch',
  monthly: false,
  compare: true,
  filters: [],
  details: ['sales'],
  defaultDetail: null,
  querySchema: reportCommonQuerySchema,
  async summary({ db, period }): Promise<readonly Metric[]> {
    const rows = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM generate_series(${period.from}::date, ${period.to}::date, '1 day') AS d`;
    return [{ key: 'days', value: Number(rows[0]?.n ?? 0n), unit: 'count', comparison: null }];
  },
  async run(ctx) {
    runs += 1;
    seen = ctx.query;
    return {
      summary: await probe.summary(ctx),
      breakdowns: [],
      detail: null,
      flags: [],
      notes: [],
    };
  },
};

beforeAll(async () => {
  t = await seededApp(now);
  const registry = t.app.get(ReportRegistry);
  // The application registers the real ① at module start (part B); the shell is tested on a probe in its place.
  Reflect.get(registry, 'reports').delete('sales');
  registry.register(probe);
}, 60_000);
afterAll(() => t.close());

/** The probe report ① of this file; the application registers the real reports as their parts land. */
const probeItems = (items: { key: string }[]) => items.filter((item) => item.key === 'sales');
const get = async (person: 'E001' | 'E002' | 'E004', path: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports${path}`).set('Cookie', cookie);
};

describe('add-reports-sales · reports-dashboards · A report needs its code for every branch it reads', () => {
  it('Scenario: Manager reads her branch by default', async () => {
    const res = await get('E002', '/sales?from=2026-10-05&to=2026-10-05');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      report_key: 'sales',
      scope: { level: 'branches', branch_ids: [B3] },
    });
  });

  it('Scenario: Manager asks for another branch — 403 out_of_scope and nothing is read', async () => {
    const before = runs;
    const res = await get('E002', `/sales?from=2026-10-05&to=2026-10-05&branch_id=${B1}`);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'out_of_scope' });
    expect(runs).toBe(before);
  });

  it('Scenario: Barber has no report — 403 forbidden with the code it lacks', async () => {
    const before = runs;
    const res = await get('E004', '/sales?from=2026-10-05&to=2026-10-05');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'report_sales.view' },
    });
    expect(runs).toBe(before);
  });

  it('Scenario: Admin reads every branch', async () => {
    const res = await get('E001', '/sales?from=2026-10-05&to=2026-10-05');
    expect(res.status).toBe(200);
    expect(res.body.scope).toMatchObject({ level: 'company' });
    expect([...(res.body.scope as { branch_ids: string[] }).branch_ids].sort()).toStrictEqual(
      [B1, B2, B3].sort(),
    );
  });

  it('an Admin may name a branch; the scope then lists exactly the asked ones', async () => {
    const res = await get('E001', `/sales?branch_id=${B1}&branch_id=${B3}&branch_id=${B1}`);
    expect(res.body.scope).toStrictEqual({ level: 'branches', branch_ids: [B1, B3] });
  });
});

describe('add-reports-sales · reports-dashboards · The catalogue lists the built reports the caller holds', () => {
  it('Scenario: Manager without export', async () => {
    const res = await get('E002', '');
    expect(res.status).toBe(200);
    // Only the probe: the reports the application registers itself (② …) have their own catalogue tests.
    expect({ items: probeItems(res.body.items) }).toStrictEqual({
      items: [
        {
          key: 'sales',
          number: 1,
          path: '/reports/sales',
          code: 'report_sales.view',
          level: 'branch',
          default_preset: 'this_month',
          filters: [],
          details: ['sales'],
          export_allowed: false,
        },
      ],
    });
  });

  it("Scenario: Barber's catalogue is empty", async () => {
    const res = await get('E004', '');
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [] });
  });

  it('Scenario: A report not yet built — the route answers 404 not_found, the list has no such item', async () => {
    const list = await get('E001', '');
    expect(probeItems(list.body.items).map((item) => item.key)).toStrictEqual(['sales']);
    const res = await get('E001', '/closing-cash?from=2026-10-01&to=2026-10-05');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'not_found' });
  });
});

describe('add-reports-sales · reports-dashboards · The period is at most 366 business dates and never in the future', () => {
  it('Scenario: Default period is This month', async () => {
    const res = await get('E002', '/sales');
    expect(res.body).toMatchObject({ period: { from: '2026-10-01', to: '2026-10-05' } });
    expect(res.body.summary).toMatchObject([{ key: 'days', value: 5 }]);
  });

  it('Scenario: Exactly 366 dates is 200 and 367 is 422 range_too_long with max_days', async () => {
    expect((await get('E001', '/sales?from=2025-10-05&to=2026-10-05')).status).toBe(200);
    const res = await get('E001', '/sales?from=2025-10-04&to=2026-10-05');
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'range_too_long', context: { max_days: 366 } });
  });

  it('Scenario: Tomorrow is 422 date_in_future and a reversed range is 400 validation', async () => {
    const tomorrow = await get('E001', '/sales?from=2026-10-01&to=2026-10-06');
    expect(tomorrow.status).toBe(422);
    expect(tomorrow.body).toMatchObject({ code: 'date_in_future' });
    const reversed = await get('E001', '/sales?from=2026-10-05&to=2026-10-01');
    expect(reversed.status).toBe(400);
    expect(reversed.body).toMatchObject({ code: 'validation' });
  });

  it('a limit of 101 is 400 validation and a limit of 100 reaches the report', async () => {
    expect((await get('E001', '/sales?limit=101')).status).toBe(400);
    const res = await get('E001', '/sales?limit=100');
    expect(res.status).toBe(200);
    expect(seen?.limit).toBe(100);
  });
});

describe('add-reports-sales · reports-dashboards · Compare adds the previous period of the same length', () => {
  it('fills each metric with the previous period and its change percent', async () => {
    const res = await get('E002', '/sales?from=2026-10-04&to=2026-10-05&compare=true');
    expect(res.body.summary).toStrictEqual([
      {
        key: 'days',
        value: 2,
        unit: 'count',
        comparison: {
          previous_value: 2,
          change_percent: 0,
          previous_from: '2026-10-02',
          previous_to: '2026-10-03',
        },
      },
    ]);
  });

  it('leaves comparison null without compare', async () => {
    const res = await get('E002', '/sales?from=2026-10-04&to=2026-10-05');
    expect(res.body.summary).toMatchObject([{ comparison: null }]);
  });
});

describe('add-reports-sales · reports-dashboards · Every report reads one read-only snapshot within 15 seconds', () => {
  const base = async (): Promise<RunInput> => {
    const prepared = t.app.get(ReportRegistry).get('sales')?.prepare({});
    if (prepared === undefined) throw new Error('probe not registered');
    return {
      key: 'sales',
      prepared,
      period: { from: '2026-10-05', to: '2026-10-05' },
      months: [],
      scope: { level: 'branches', branch_ids: [B3] },
      today: '2026-10-05',
      compare: false,
    };
  };

  it('Scenario: Generated time', async () => {
    const res = await get('E002', '/sales');
    expect(res.body.generated_at).toBe('2026-10-05T18:00:00+06:30');
  });

  it('Scenario: One snapshot — a row another connection commits between two reads stays out', async () => {
    const runner = t.app.get(TransactionRunner);
    // A committed change of another connection (the pool's own) must not show inside the snapshot: the CASH
    // method's sort order is read, changed outside, and read again (restored afterwards).
    const sortOrder = async (tx: Tx) =>
      Number(
        (
          await tx.$queryRaw<
            { n: number }[]
          >`SELECT sort_order AS n FROM payment_methods WHERE code = 'CASH'`
        )[0]?.n,
      );
    const seenCounts: number[] = [];
    await runner.snapshot(async (tx) => {
      seenCounts.push(await sortOrder(tx));
      await t.prisma
        .$executeRaw`UPDATE payment_methods SET sort_order = sort_order + 100 WHERE code = 'CASH'`;
      seenCounts.push(await sortOrder(tx));
    });
    const after = await t.prisma.$queryRaw<
      { n: number }[]
    >`SELECT sort_order AS n FROM payment_methods WHERE code = 'CASH'`;
    await t.prisma
      .$executeRaw`UPDATE payment_methods SET sort_order = sort_order - 100 WHERE code = 'CASH'`;
    expect(after[0]?.n).toBe((seenCounts[0] ?? 0) + 100);
    expect(seenCounts[1]).toBe(seenCounts[0]);
  });

  it('Scenario: Timeout — a statement over the limit answers 422 report_timeout and writes nothing', async () => {
    const runner = t.app.get(ReportRunner);
    const input = await base();
    const slow: RunInput = {
      ...input,
      prepared: {
        ...input.prepared,
        run: async (ctx) => {
          await ctx.db.$queryRaw`SELECT pg_sleep(2)`;
          return { summary: [], breakdowns: [], detail: null, flags: [], notes: [] };
        },
      },
      timeoutMs: 200,
    };
    await expect(runner.run(slow)).rejects.toMatchObject({ code: 'report_timeout', status: 422 });
  });

  it('refuses a write inside the snapshot (READ ONLY) and sends the timeout once per request', async () => {
    const runner = t.app.get(TransactionRunner);
    await expect(
      runner.snapshot((tx) => tx.$executeRaw`UPDATE branches SET status = status`),
    ).rejects.toBeDefined();
    const sent = await statementsOf(() => runner.snapshot((tx) => tx.$queryRaw`SELECT 1`));
    expect(sent.filter((sql) => sql.includes('statement_timeout'))).toHaveLength(1);
    expect(sent.some((sql) => /READ ONLY/i.test(sql))).toBe(true);
  });
});
