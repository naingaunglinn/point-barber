import { LocationType, plusDays } from '@point/shared';

import type { PriceRow } from '../price-quote/resolve-price.js';

// P2.PRC.01 — the price grid of one service at one branch and location, as a pure function over the
// non-archived rows of the grid (add-service-prices design D5 · P2-RULE-03 · D-SVC-06 · D-SVC-08). A cell is
// a row effective on a date (both ends inclusive); `scheduled` lists every later date on which a row starts
// or the day after a row ends, each with the whole grid effective that day.

export interface GridCell {
  readonly service_variant_id: string | null;
  readonly employee_id: string | null;
  readonly price_amount: bigint;
  readonly duration_minutes: number | null;
  readonly inherited_from_branch: boolean;
}

export interface GridAt {
  /** The latest `effective_from` among the rows behind the cells; null for an empty grid. */
  readonly effective_from: string | null;
  readonly cells: readonly GridCell[];
}

export interface ComposedGrid extends GridAt {
  readonly as_of: string;
  /** The day before the first scheduled grid; null when none is scheduled. */
  readonly effective_to: string | null;
  readonly scheduled: readonly {
    readonly effective_from: string;
    readonly cells: readonly GridCell[];
  }[];
}

const effectiveOn = (row: PriceRow, date: string): boolean =>
  row.effective_from <= date && (row.effective_to === null || date <= row.effective_to);

/** The rows that shape the grid of a location: Home also follows the branch-level shop rows (inheritance). */
function shaping(rows: readonly PriceRow[], location: number): PriceRow[] {
  if (location === LocationType.HOME)
    return rows.filter(
      (row) =>
        row.employee_id === null &&
        (row.location_type === LocationType.HOME || row.location_type === LocationType.BRANCH),
    );
  return rows.filter((row) => row.location_type === LocationType.BRANCH);
}

/** Variant first, then the branch cell before the barber cells; ids only make the order stable. */
const byKey = (a: PriceRow, b: PriceRow): number =>
  (a.service_variant_id ?? '').localeCompare(b.service_variant_id ?? '') ||
  (a.employee_id ?? '').localeCompare(b.employee_id ?? '');

/** The grid effective on `date`; `rows` are the non-archived rows of the branch, service and location(s). */
export function gridAt(rows: readonly PriceRow[], date: string, location: number): GridAt {
  const live = shaping(rows, location).filter((row) => effectiveOn(row, date));
  let sources: PriceRow[];
  let inherited: ReadonlySet<PriceRow> = new Set();
  if (location === LocationType.HOME) {
    const home = live.filter((row) => row.location_type === LocationType.HOME);
    const homeKeys = new Set(home.map((row) => row.service_variant_id ?? ''));
    const shop = live.filter(
      (row) =>
        row.location_type === LocationType.BRANCH && !homeKeys.has(row.service_variant_id ?? ''),
    );
    inherited = new Set(shop);
    sources = [...home, ...shop];
  } else {
    sources = live;
  }
  sources.sort(byKey);
  const dates = sources.map((row) => row.effective_from).sort();
  return {
    effective_from: dates.at(-1) ?? null,
    cells: sources.map((row) => ({
      service_variant_id: row.service_variant_id,
      employee_id: row.employee_id,
      price_amount: row.price_amount,
      duration_minutes: row.duration_minutes,
      inherited_from_branch: inherited.has(row),
    })),
  };
}

export function composeGrid(
  rows: readonly PriceRow[],
  options: { readonly as_of: string; readonly location: number },
): ComposedGrid {
  const { as_of, location } = options;
  const dates = new Set<string>();
  for (const row of shaping(rows, location)) {
    if (row.effective_from > as_of) dates.add(row.effective_from);
    if (row.effective_to !== null) {
      const next = plusDays(row.effective_to, 1);
      if (next > as_of) dates.add(next);
    }
  }
  const ordered = [...dates].sort();
  const first = ordered[0];
  return {
    as_of,
    ...gridAt(rows, as_of, location),
    effective_to: first === undefined ? null : plusDays(first, -1),
    scheduled: ordered.map((date) => ({
      effective_from: date,
      cells: gridAt(rows, date, location).cells,
    })),
  };
}
