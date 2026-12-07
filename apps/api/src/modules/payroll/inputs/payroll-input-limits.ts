import { READ_ROW_CEILING } from '../../../common/limits.js';
import type { Paged } from './payroll-input-ports.js';

// The bounds of the Calculate inputs (add-payroll-runs design D10 · CG-ARCH-09 · CG-PERF-02).

/** Rows of one page of sales lines or refund items (= `READ_ROW_CEILING`, design D10). */
export const PAYROLL_PAGE = READ_ROW_CEILING;

/**
 * The most rows any one input of a run may hold — the largest set a source names (ADR-015 F3); a run of about
 * 15 staff gives fewer than 10,000 service lines a month. Above it the read fails (500 `internal_error`), never
 * cuts the set silently.
 */
export const PAYROLL_INPUT_ROW_CEILING = 50_000;

/** The rows of a bounded input read; throws a plain Error (→ 500 `internal_error`) naming the read when they pass the ceiling. */
export function assertInputWithinCeiling<T>(rows: readonly T[], read: string): readonly T[] {
  if (rows.length > PAYROLL_INPUT_ROW_CEILING) {
    throw new Error(
      `${read}: more than ${PAYROLL_INPUT_ROW_CEILING} rows (PAYROLL_INPUT_ROW_CEILING)`,
    );
  }
  return rows;
}

/**
 * Reads a key-ordered input page by page until `next` is null, in pages of `PAYROLL_PAGE` rows (the caller
 * passes that as `limit`), and returns every row. A set over `PAYROLL_INPUT_ROW_CEILING` rows throws as soon as
 * a page crosses it, before any further page is read (spec "Reads are bounded").
 */
export async function readAllPages<T>(
  read: (cursor: string | null) => Promise<Paged<T>>,
  what: string,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Paged<T> = await read(cursor);
    rows.push(...page.rows);
    assertInputWithinCeiling(rows, what);
    cursor = page.next;
  } while (cursor !== null);
  return rows;
}
