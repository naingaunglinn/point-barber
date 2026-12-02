import {
  type Mmk,
  type OptionsViewDto,
  type PriceCellDto,
  moneyFromWire,
  moneyToWire,
} from '@point/shared';
import type { BarberPriceCell, OptionGroup, PriceCell } from '@point/ui';

// The price page's grid model (add-service-prices design D9 / D10): the editor's cells are keyed by option
// value ids in group order, the API's by `service_variant_id`; a barber row is a cell with an `employee_id`.
// Pure functions — no React, no fetch — so every rule of the page has a table test.

export interface VariantMap {
  /** Sorted value ids joined → variant id. */
  readonly variantOf: ReadonlyMap<string, string>;
  /** Variant id → its value ids in group order. */
  readonly valuesOf: ReadonlyMap<string, readonly string[]>;
}

const setKey = (valueIds: readonly string[]): string => [...valueIds].sort().join('|');

/** A cell ↔ variant mapping: a variant matches the cell whose set of value ids equals its `value_ids` (D9). */
export function variantMap(options: OptionsViewDto): VariantMap {
  const variantOf = new Map<string, string>();
  const valuesOf = new Map<string, readonly string[]>();
  for (const variant of options.variants) {
    const inOrder = options.groups.flatMap((group) =>
      group.values.filter((value) => variant.value_ids.includes(value.id)).map((value) => value.id),
    );
    variantOf.set(setKey(variant.value_ids), variant.id);
    valuesOf.set(variant.id, inOrder);
  }
  return { variantOf, valuesOf };
}

/** The editor's option groups from the service's `OptionsView` (at most two). */
export function editorGroups(
  options: OptionsViewDto,
): readonly [] | readonly [OptionGroup] | readonly [OptionGroup, OptionGroup] {
  const groups = options.groups.map((group): OptionGroup => ({
    id: group.id,
    name: { mm: group.name_mm, en: group.name_en },
    values: group.values.map((value) => ({
      id: value.id,
      name: { mm: value.name_mm, en: value.name_en },
    })),
  }));
  const [first, second] = groups;
  if (first === undefined) return [];
  return second === undefined ? [first] : [first, second];
}

export interface EditorGrid {
  readonly cells: readonly PriceCell[];
  readonly barbers: readonly BarberPriceCell[];
}

/** A cell the grid shows as its own: not one a Home grid inherits from the shop price. */
const explicit = (cell: PriceCellDto): boolean => cell.inherited_from_branch !== true;

/** The API's cells as the editor holds them: the barber cells apart, the inherited Home cells left out. */
export function toEditorGrid(cells: readonly PriceCellDto[], map: VariantMap): EditorGrid {
  const own: PriceCell[] = [];
  const barbers: BarberPriceCell[] = [];
  for (const cell of cells) {
    if (!explicit(cell)) continue;
    const amount: Mmk | null = cell.price_amount === null ? null : moneyFromWire(cell.price_amount);
    const minutes = cell.duration_minutes ?? null;
    if (cell.employee_id !== undefined && cell.employee_id !== null) {
      barbers.push({
        employeeId: cell.employee_id,
        price_amount: amount,
        duration_minutes: minutes,
      });
    } else {
      const variant = cell.service_variant_id ?? null;
      own.push({
        valueIds: variant === null ? [] : (map.valuesOf.get(variant) ?? []),
        price_amount: amount,
        duration_minutes: minutes,
      });
    }
  }
  return { cells: own, barbers };
}

export interface WireCells {
  readonly cells: PriceCellDto[];
  /** For each body cell, the editor's key of it: the value ids joined by `|`, or `barber:<id>` (field errors). */
  readonly origins: string[];
}

/**
 * The body cells of one P2.PRC.02: every cell of the editor (a cell with no price is sent `null`: not sold /
 * the shop price), then one cell for each barber row that holds a price and whose employee the picker still
 * lists — any other barber cell is not sent, so it ends the day before (spec "A simple service shows a barber
 * price row"). A simple service with no cell at all sends its one empty branch cell (the body needs one).
 */
export function toWire(
  grid: EditorGrid,
  map: VariantMap,
  listed: ReadonlySet<string>,
  simple: boolean,
): WireCells {
  const cells: PriceCellDto[] = [];
  const origins: string[] = [];
  for (const cell of grid.cells) {
    const variant =
      cell.valueIds.length === 0 ? undefined : map.variantOf.get(setKey(cell.valueIds));
    if (cell.valueIds.length > 0 && variant === undefined) continue;
    cells.push({
      ...(variant === undefined ? {} : { service_variant_id: variant }),
      price_amount: cell.price_amount === null ? null : moneyToWire(cell.price_amount),
      duration_minutes: cell.duration_minutes,
    });
    origins.push(cell.valueIds.join('|'));
  }
  for (const cell of grid.barbers) {
    if (cell.price_amount === null || !listed.has(cell.employeeId)) continue;
    cells.push({
      employee_id: cell.employeeId,
      price_amount: moneyToWire(cell.price_amount),
      duration_minutes: cell.duration_minutes,
    });
    origins.push(`barber:${cell.employeeId}`);
  }
  if (cells.length === 0 && simple) {
    return { cells: [{ price_amount: null, duration_minutes: null }], origins: [''] };
  }
  return { cells, origins };
}

/** The body cells alone — see `toWire`. */
export const toWireCells = (
  grid: EditorGrid,
  map: VariantMap,
  listed: ReadonlySet<string>,
  simple: boolean,
): PriceCellDto[] => toWire(grid, map, listed, simple).cells;

/** The identity of a cell on the wire: variant and barber. */
export const wireKey = (cell: Pick<PriceCellDto, 'service_variant_id' | 'employee_id'>): string =>
  `${cell.service_variant_id ?? ''}|${cell.employee_id ?? ''}`;

const priced = (cell: PriceCellDto): boolean => cell.price_amount !== null;

/**
 * The prices of this branch's grid a copy ends without a replacement (owner SP1 = C · design D9): the explicit
 * cells of `target` — the grid as loaded for the editor's date, never unsaved edits and never an inherited Home
 * cell — whose key the `source` grid has no explicit cell for. A cell the source also has is replaced, equal or
 * not, and is not listed.
 */
export function endingCells(
  target: readonly PriceCellDto[],
  source: readonly PriceCellDto[],
): PriceCellDto[] {
  const kept = new Set(source.filter(explicit).filter(priced).map(wireKey));
  return target
    .filter(explicit)
    .filter(priced)
    .filter((cell) => !kept.has(wireKey(cell)));
}

/**
 * The cells a Save would stop selling (owner SP6 = C · design D9), on the Shop tab only: a branch cell or an
 * option cell (no employee) that has a price in today's grid and in the grid as loaded for the chosen date,
 * and that the write sends empty. A barber row and the Home tab are never listed.
 */
export function stoppedCells(
  today: readonly PriceCellDto[],
  loaded: readonly PriceCellDto[],
  sent: readonly PriceCellDto[],
  location: 'shop' | 'home',
): PriceCellDto[] {
  if (location !== 'shop') return [];
  const own = (cell: PriceCellDto) => cell.employee_id === undefined || cell.employee_id === null;
  const soldToday = new Set(today.filter(own).filter(priced).map(wireKey));
  const emptied = new Set(
    sent
      .filter(own)
      .filter((cell) => !priced(cell))
      .map(wireKey),
  );
  return loaded
    .filter(own)
    .filter(priced)
    .filter((cell) => soldToday.has(wireKey(cell)) && emptied.has(wireKey(cell)));
}

/**
 * The prices that start on a scheduled grid — what "Withdraw" removes (spec "Withdraw asks first"): the cells
 * of `grid` that hold a price and differ from the same cell of the grid just before it (`before`), by price or
 * duration. An unchanged cell, such as Ko Aung's 10,000, is not a price that starts on that date.
 */
export function startingCells(
  before: readonly PriceCellDto[],
  grid: readonly PriceCellDto[],
): PriceCellDto[] {
  const old = new Map(before.filter(explicit).map((cell) => [wireKey(cell), cell]));
  return grid
    .filter(explicit)
    .filter(priced)
    .filter((cell) => {
      const was = old.get(wireKey(cell));
      return (
        was === undefined ||
        was.price_amount !== cell.price_amount ||
        (was.duration_minutes ?? null) !== (cell.duration_minutes ?? null)
      );
    });
}
