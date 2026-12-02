import { type Mmk, moneyToWire, plusDays } from '@point/shared';

import type { PriceRow } from '../price-quote/resolve-price.js';

// P2-RULE-04 steps 1 – 3 as one pure planner (add-service-prices design D4 · owner SP6): given the
// non-archived rows of the grid (one branch, one service, one location) and the cells of a write from
// `effective_from` = F, the operations that make the grid read as the cells say from F on — and nothing
// else. No row is deleted: a stop is a shortened `effective_to`, a withdrawn row is archived.
//
// Per key (variant, employee), with A = the row that starts on F, E = the row that started earlier and is
// effective on F, N = the next row after F:
//   value, A    → update A in place (price, duration, `effective_to` = N.from − 1 or null); no-op when equal
//   value, E    → no-op when E holds the same price and duration; else E ends F − 1 and a row from F is inserted
//   value, —    → insert a row from F (to N.from − 1 or null)
//   null,  A    → archive A (the row before it stays closed — owner SP6)
//   null,  E    → E ends F − 1
//   null,  —    → nothing
// The operations come out in the order a write applies them — archive, shorten, update, insert — so the
// non-deferrable exclusion `service_prices_no_overlap` never sees an overlap that a later statement removes.

export interface WriteCell {
  readonly service_variant_id: string | null;
  readonly employee_id: string | null;
  /** Whole MMK; null = not sold (Shop) / the shop price (Home) from the start date. */
  readonly price_amount: bigint | null;
  readonly duration_minutes: number | null;
}

export interface RowSnapshot {
  readonly price_amount: number;
  readonly duration_minutes: number | null;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly archived_at: string | null;
}

export type PriceOperation =
  | { readonly op: 'archive'; readonly row: PriceRow }
  | { readonly op: 'shorten'; readonly row: PriceRow; readonly effective_to: string | null }
  | {
      readonly op: 'update';
      readonly row: PriceRow;
      readonly price_amount: bigint;
      readonly duration_minutes: number | null;
      readonly effective_to: string | null;
    }
  | {
      readonly op: 'insert';
      readonly service_variant_id: string | null;
      readonly employee_id: string | null;
      readonly price_amount: bigint;
      readonly duration_minutes: number | null;
      readonly effective_from: string;
      readonly effective_to: string | null;
    };

/** One changed row for the audit diff (API-AUD-01): `before` null for an insert. */
export interface RowChange {
  readonly service_variant_id: string | null;
  readonly employee_id: string | null;
  readonly before: RowSnapshot | null;
  readonly after: RowSnapshot;
}

export interface GridWritePlan {
  readonly operations: readonly PriceOperation[];
  readonly changes: readonly RowChange[];
}

const ORDER: Record<PriceOperation['op'], number> = {
  archive: 0,
  shorten: 1,
  update: 2,
  insert: 3,
};

/** The identity of a cell inside one (branch, service, location). */
export const cellKey = (variant: string | null, employee: string | null): string =>
  `${variant ?? ''}|${employee ?? ''}`;

export const snapshot = (row: PriceRow, archivedAt: string | null = null): RowSnapshot => ({
  price_amount: moneyToWire(row.price_amount as Mmk),
  duration_minutes: row.duration_minutes,
  effective_from: row.effective_from,
  effective_to: row.effective_to,
  archived_at: archivedAt,
});

/**
 * `rows` = the non-archived rows of the grid; `cells` = the written cells (an absent key is a null cell
 * when the key has a row effective on, or starting on, `from`); `archivedAt` = the instant of this write,
 * for the snapshot of an archived row.
 */
export function planGridWrite(
  rows: readonly PriceRow[],
  cells: readonly WriteCell[],
  from: string,
  archivedAt: string,
): GridWritePlan {
  const before = plusDays(from, -1);
  const written = new Map(
    cells.map((cell) => [cellKey(cell.service_variant_id, cell.employee_id), cell]),
  );
  const byKey = new Map<string, PriceRow[]>();
  for (const row of rows) {
    const key = cellKey(row.service_variant_id, row.employee_id);
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }
  const keys = new Set([...written.keys(), ...byKey.keys()]);
  const ops: { op: PriceOperation; change: RowChange }[] = [];
  const push = (
    op: PriceOperation,
    variant: string | null,
    employee: string | null,
    old: RowSnapshot | null,
    next: RowSnapshot,
  ): void => {
    ops.push({
      op,
      change: { service_variant_id: variant, employee_id: employee, before: old, after: next },
    });
  };

  for (const key of [...keys].sort()) {
    const keyRows = (byKey.get(key) ?? []).sort((a, b) =>
      a.effective_from.localeCompare(b.effective_from),
    );
    const [variant = null, employee = null] = key
      .split('|')
      .map((part) => (part === '' ? null : part));
    const start = keyRows.find((row) => row.effective_from === from);
    const earlier = keyRows.find(
      (row) => row.effective_from < from && (row.effective_to === null || row.effective_to >= from),
    );
    const next = keyRows.find((row) => row.effective_from > from);
    const until = next === undefined ? null : plusDays(next.effective_from, -1);
    const cell = written.get(key);
    const amount = cell?.price_amount ?? null;

    if (amount === null) {
      if (start !== undefined) {
        push(
          { op: 'archive', row: start },
          variant,
          employee,
          snapshot(start),
          snapshot(start, archivedAt),
        );
      } else if (earlier !== undefined) {
        push(
          { op: 'shorten', row: earlier, effective_to: before },
          variant,
          employee,
          snapshot(earlier),
          { ...snapshot(earlier), effective_to: before },
        );
      }
      continue;
    }
    const duration = cell?.duration_minutes ?? null;
    if (start !== undefined) {
      if (
        start.price_amount === amount &&
        start.duration_minutes === duration &&
        start.effective_to === until
      )
        continue;
      push(
        {
          op: 'update',
          row: start,
          price_amount: amount,
          duration_minutes: duration,
          effective_to: until,
        },
        variant,
        employee,
        snapshot(start),
        {
          price_amount: moneyToWire(amount as Mmk),
          duration_minutes: duration,
          effective_from: from,
          effective_to: until,
          archived_at: null,
        },
      );
      continue;
    }
    if (
      earlier !== undefined &&
      earlier.price_amount === amount &&
      earlier.duration_minutes === duration
    )
      continue;
    if (earlier !== undefined) {
      push(
        { op: 'shorten', row: earlier, effective_to: before },
        variant,
        employee,
        snapshot(earlier),
        { ...snapshot(earlier), effective_to: before },
      );
    }
    push(
      {
        op: 'insert',
        service_variant_id: variant,
        employee_id: employee,
        price_amount: amount,
        duration_minutes: duration,
        effective_from: from,
        effective_to: until,
      },
      variant,
      employee,
      null,
      {
        price_amount: moneyToWire(amount as Mmk),
        duration_minutes: duration,
        effective_from: from,
        effective_to: until,
        archived_at: null,
      },
    );
  }
  ops.sort((a, b) => ORDER[a.op.op] - ORDER[b.op.op]);
  return { operations: ops.map((entry) => entry.op), changes: ops.map((entry) => entry.change) };
}
