import { describe, expect, it } from 'vitest';

import { planCounts } from './generate.js';
import { createPrng } from './prng.js';
import { assertSafeTarget } from './target-guard.js';

// add-reports-sales task 2.3 — spec "A one-year synthetic dataset exists for performance work" (ADR-015 action
// item 2 · RS10 ★): the seed fixes the dataset, production and a database that is not a throw-away one are
// refused, and the full run reaches about 1,000,000 money rows. The database half is test/perf-dataset.int.test.ts.
describe('the seeded generator', () => {
  it('the same seed gives the same sequence and another seed another one', () => {
    const run = (seed: number) => {
      const prng = createPrng(seed);
      return Array.from({ length: 5 }, () => prng.int(1_000_000));
    };
    expect(run(66)).toStrictEqual(run(66));
    expect(run(66)).not.toStrictEqual(run(67));
  });

  it('seed 66 twice plans the same counts and the same total', () => {
    const first = planCounts(66, 7, '2026-10-04');
    expect(planCounts(66, 7, '2026-10-04')).toStrictEqual(first);
    expect(first.sales).toBeGreaterThan(3_000);
  });

  it('the full 366-day run reaches about 1,000,000 money rows from about 300,000 sales', () => {
    const counts = planCounts(66, 366, '2026-10-04');
    expect(counts.sales).toBeGreaterThan(250_000);
    expect(counts.sales).toBeLessThan(330_000);
    expect(counts.money_rows).toBeGreaterThan(900_000);
    expect(counts.money_rows).toBeLessThan(1_250_000);
    expect(counts.sale_adjustments).toBeGreaterThan(0);
    expect(counts.refunds).toBeGreaterThan(0);
  }, 60_000);
});

describe('the target guard', () => {
  const url = (database: string) => `postgresql://point_app:x@127.0.0.1:5432/${database}`;

  it('accepts point_perf and point_test_* and returns the name', () => {
    expect(assertSafeTarget({ nodeEnv: 'development', databaseUrl: url('point_perf') })).toBe(
      'point_perf',
    );
    expect(assertSafeTarget({ nodeEnv: undefined, databaseUrl: url('point_test_run1') })).toBe(
      'point_test_run1',
    );
  });

  it('refuses production, whatever the database', () => {
    expect(() =>
      assertSafeTarget({ nodeEnv: 'production', databaseUrl: url('point_perf') }),
    ).toThrow(/production/);
    expect(() =>
      assertSafeTarget({ nodeEnv: 'test', appEnv: 'production', databaseUrl: url('point_perf') }),
    ).toThrow(/production/);
  });

  it('refuses any other database', () => {
    for (const name of ['point', 'point_prod', 'point_it_template', 'point_perf2', 'point_test_']) {
      expect(() => assertSafeTarget({ nodeEnv: 'test', databaseUrl: url(name) })).toThrow(
        /not point_perf/,
      );
    }
  });
});
