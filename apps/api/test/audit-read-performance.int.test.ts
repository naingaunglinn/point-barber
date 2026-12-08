import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-audit-log-screen task 3.1 — spec "The log is read-only …" (R3 · design D4): a 200,000-row load over 366 days
// must keep P8.AUD.01 inside the staff budget (booking actions API p95 ≤ 400 ms — CG-PERF-01 · CG-PERF-04). One third of
// the rows are pay rows, so the private part of the predicate runs on a real share of the set. No test of this repository
// asserts wall-clock time in CI (a shared runner's speed is not ours to promise), so the 400 ms is asserted when
// `AUDIT_P95_STRICT=1` (the local run whose numbers the pull request quotes); otherwise a ceiling four times as high still
// catches a query that went wrong by an order of magnitude.
const NOW = new Date('2026-10-05T10:00:00+06:30');
const ROWS = 200_000;
const BUDGET_MS = 400;
const LIMIT_MS = process.env.AUDIT_P95_STRICT === '1' ? BUDGET_MS : BUDGET_MS * 4;
const { B1, B3 } = FIXTURE_IDS.branches;
const U = FIXTURE_IDS.users;
let t: SeededApp;

beforeAll(async () => {
  t = await seededApp(NOW);
  // One statement: a row every 157 seconds back from the clock — 363 days — over five entity types and three branches.
  await t.prisma.$executeRaw`
    INSERT INTO audit_events (id, occurred_at, actor_user_id, source, action, entity_type, entity_id, branch_id,
                              before_data, after_data)
    SELECT gen_random_uuid(),
           ${NOW}::timestamptz - (n * interval '157 seconds'),
           CASE n % 3 WHEN 0 THEN ${U.E001}::uuid WHEN 1 THEN ${U.E002}::uuid ELSE ${U.E004}::uuid END,
           1 + n % 2,
           CASE n % 3 WHEN 0 THEN 'branch.update' WHEN 1 THEN 'payroll.review' ELSE 'sale.finish' END,
           CASE n % 3 WHEN 0 THEN 'branches' WHEN 1 THEN 'payroll_runs' ELSE 'sales' END,
           gen_random_uuid(),
           CASE n % 4 WHEN 0 THEN ${B1}::uuid WHEN 1 THEN ${B3}::uuid WHEN 2 THEN ${B3}::uuid ELSE NULL END,
           jsonb_build_object('n', n),
           jsonb_build_object('n', n + 1)
      FROM generate_series(1, ${ROWS}::int) AS n`;
}, 120_000);
afterAll(() => t.close());

const FULL_YEAR = 'from=2025-10-05&to=2026-10-05';

async function timed(person: 'E001' | 'E002', path: string): Promise<number> {
  const { cookie } = await t.signIn(person);
  const started = performance.now();
  const res = await t.http.get(`/api/v1/audit-events${path}`).set('Cookie', cookie);
  const elapsed = performance.now() - started;
  expect(res.status).toBe(200);
  return elapsed;
}

describe('audit · The log is read-only and reading it writes no audit row — the load test', () => {
  it('holds the rows', async () => {
    const rows = await t.prisma.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*)::bigint AS n FROM audit_events`;
    expect(Number(rows[0]?.n ?? 0n)).toBeGreaterThanOrEqual(ROWS);
  });

  it('lists a page over 366 days inside the budget for the company admin and for a branch manager', async () => {
    for (const person of ['E001', 'E002'] as const) {
      await timed(person, `?${FULL_YEAR}`); // warm
      const samples: number[] = [];
      for (let run = 0; run < 7; run += 1)
        samples.push(await timed(person, `?${FULL_YEAR}&limit=100`));
      samples.sort((a, b) => a - b);
      const p95 = samples[samples.length - 1] ?? Number.POSITIVE_INFINITY;
      console.log(`audit list ${person} 366 days limit 100: p95 ${p95.toFixed(0)} ms`);
      expect(p95).toBeLessThan(LIMIT_MS);
    }
  });

  it('pages deep into the set with the cursor inside the budget', async () => {
    const { cookie } = await t.signIn('E002');
    let cursor: string | null = null;
    let worst = 0;
    for (let page = 0; page < 6; page += 1) {
      const started = performance.now();
      const res: { status: number; body: { next_cursor: string | null } } = await t.http
        .get(
          `/api/v1/audit-events?${FULL_YEAR}&limit=100${cursor === null ? '' : `&cursor=${cursor}`}`,
        )
        .set('Cookie', cookie);
      worst = Math.max(worst, performance.now() - started);
      expect(res.status).toBe(200);
      cursor = res.body.next_cursor;
      expect(cursor).not.toBeNull();
    }
    console.log(`audit list E002 six pages: worst ${worst.toFixed(0)} ms`);
    expect(worst).toBeLessThan(LIMIT_MS);
  });
});
