import { describe, expect, it } from 'vitest';

import {
  PAYROLL_INPUT_ROW_CEILING,
  PAYROLL_PAGE,
  assertInputWithinCeiling,
  readAllPages,
} from './payroll-input-limits.js';
import type { Paged } from './payroll-input-ports.js';

// add-payroll-runs task 3.7 — "Reads are bounded" (design D10 · CG-PERF-02): 2,500 lines come in three pages,
// 50,001 fail with a plain Error (the problem filter answers 500 `internal_error`).

/** A fake key-ordered source of `total` rows; `calls` records the cursors it was asked for. */
function source(total: number): {
  read: (cursor: string | null) => Promise<Paged<number>>;
  calls: (string | null)[];
} {
  const calls: (string | null)[] = [];
  return {
    calls,
    read: (cursor) => {
      calls.push(cursor);
      const from = cursor === null ? 0 : Number(cursor);
      const to = Math.min(from + PAYROLL_PAGE, total);
      const rows = Array.from({ length: to - from }, (_, i) => from + i);
      return Promise.resolve({ rows, next: to < total ? String(to) : null });
    },
  };
}

describe('the limits of the payroll inputs', () => {
  it('a page is 1,000 rows and the ceiling 50,000 (design D10)', () => {
    expect([PAYROLL_PAGE, PAYROLL_INPUT_ROW_CEILING]).toStrictEqual([1_000, 50_000]);
  });
});

describe('readAllPages', () => {
  it('2,500 service lines are read in three pages (1,000 + 1,000 + 500) and all are kept', async () => {
    const fake = source(2_500);
    const rows = await readAllPages(fake.read, 'sales service lines');
    expect(rows).toHaveLength(2_500);
    expect(fake.calls).toStrictEqual([null, '1000', '2000']);
    expect(rows[2_499]).toBe(2_499);
  });

  it('an empty source is one call and no rows', async () => {
    const fake = source(0);
    expect(await readAllPages(fake.read, 'sales service lines')).toStrictEqual([]);
    expect(fake.calls).toHaveLength(1);
  });

  it('exactly 50,000 rows pass; 50,001 fail naming the read, and the next page is not read', async () => {
    expect(await readAllPages(source(PAYROLL_INPUT_ROW_CEILING).read, 'refund items')).toHaveLength(
      PAYROLL_INPUT_ROW_CEILING,
    );
    const over = source(PAYROLL_INPUT_ROW_CEILING + 1);
    await expect(readAllPages(over.read, 'refund items')).rejects.toThrow(
      'refund items: more than 50000 rows (PAYROLL_INPUT_ROW_CEILING)',
    );
    expect(over.calls).toHaveLength(51);
  });
});

describe('assertInputWithinCeiling', () => {
  it('returns the rows at the ceiling and throws one above it', () => {
    const at = new Array<number>(PAYROLL_INPUT_ROW_CEILING).fill(0);
    expect(assertInputWithinCeiling(at, 'shifts')).toBe(at);
    expect(() => assertInputWithinCeiling([...at, 0], 'shifts')).toThrow('shifts: more than 50000');
  });
});
