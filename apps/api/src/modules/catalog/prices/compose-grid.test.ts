import { describe, expect, it } from 'vitest';

import type { PriceRow } from '../price-quote/resolve-price.js';
import { composeGrid } from './compose-grid.js';

// add-service-prices task 3.2 — the table of `composeGrid` (P2.PRC.01 · P2-RULE-03 · D-SVC-06 · design D5):
// today is Monday 05/Oct/2026; Haircut at B3 is 8,000 and Ko Aung's own price 10,000, both from 2026-09-01.
const KO_AUNG = 'e4';
let n = 0;
const row = (members: Partial<PriceRow> & Pick<PriceRow, 'price_amount'>): PriceRow => ({
  id: `row-${(n += 1)}`,
  service_variant_id: null,
  location_type: 1,
  employee_id: null,
  duration_minutes: null,
  effective_from: '2026-09-01',
  effective_to: null,
  ...members,
});

const shop = (): PriceRow[] => [
  row({ price_amount: 8000n }),
  row({ price_amount: 10000n, employee_id: KO_AUNG }),
];
const amounts = (grid: { cells: readonly { price_amount: bigint }[] }) =>
  grid.cells.map((cell) => cell.price_amount);

describe('composeGrid — the Shop grid', () => {
  it("today's Haircut grid: the branch cell, then Ko Aung's; from 2026-09-01, nothing scheduled", () => {
    const grid = composeGrid(shop(), { as_of: '2026-10-05', location: 1 });
    expect(grid).toMatchObject({
      as_of: '2026-10-05',
      effective_from: '2026-09-01',
      effective_to: null,
      scheduled: [],
    });
    expect(
      grid.cells.map((cell) => [cell.employee_id, cell.price_amount, cell.duration_minutes]),
    ).toStrictEqual([
      [null, 8000n, null],
      [KO_AUNG, 10000n, null],
    ]);
  });

  it('9,000 scheduled from 2026-10-06: today stays, effective_to 2026-10-05, one scheduled grid', () => {
    const rows = [
      row({ price_amount: 8000n, effective_to: '2026-10-05' }),
      row({ price_amount: 9000n, effective_from: '2026-10-06' }),
      row({ price_amount: 10000n, employee_id: KO_AUNG }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 1 });
    expect(amounts(grid)).toStrictEqual([8000n, 10000n]);
    expect(grid.effective_to).toBe('2026-10-05');
    expect(grid.scheduled).toHaveLength(1);
    expect(grid.scheduled[0]?.effective_from).toBe('2026-10-06');
    expect(amounts(grid.scheduled[0] ?? { cells: [] })).toStrictEqual([9000n, 10000n]);
  });

  it('as_of 2026-10-06: the new grid is current, effective_from 2026-10-06 and nothing is scheduled', () => {
    const rows = [
      row({ price_amount: 8000n, effective_to: '2026-10-05' }),
      row({ price_amount: 9000n, effective_from: '2026-10-06' }),
      row({ price_amount: 10000n, employee_id: KO_AUNG }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-06', location: 1 });
    expect(amounts(grid)).toStrictEqual([9000n, 10000n]);
    expect(grid).toMatchObject({ effective_from: '2026-10-06', effective_to: null, scheduled: [] });
  });

  it('an end-only date is a scheduled grid with no cells', () => {
    const rows = [
      row({ price_amount: 8000n, effective_to: '2026-10-05' }),
      row({ price_amount: 10000n, employee_id: KO_AUNG, effective_to: '2026-10-05' }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 1 });
    expect(amounts(grid)).toStrictEqual([8000n, 10000n]);
    expect(grid.scheduled).toStrictEqual([{ effective_from: '2026-10-06', cells: [] }]);
    expect(grid.effective_to).toBe('2026-10-05');
  });

  it('a grid with no row is empty: effective_from and effective_to null', () => {
    expect(composeGrid([], { as_of: '2026-10-05', location: 1 })).toStrictEqual({
      as_of: '2026-10-05',
      effective_from: null,
      effective_to: null,
      cells: [],
      scheduled: [],
    });
  });

  it('an option grid: five cells, Brown · Long has no row; 0 is a price, not "not sold"', () => {
    const rows = ['a1', 'a2', 'a3', 'b1', 'b2'].map((variant, index) =>
      row({ service_variant_id: variant, price_amount: BigInt(25000 + index * 3000) }),
    );
    rows.push(row({ service_variant_id: 'b3', price_amount: 0n }));
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 1 });
    expect(grid.cells.map((cell) => cell.service_variant_id)).toStrictEqual([
      'a1',
      'a2',
      'a3',
      'b1',
      'b2',
      'b3',
    ]);
    expect(grid.cells.at(-1)?.price_amount).toBe(0n);
    expect(grid.cells.every((cell) => !cell.inherited_from_branch)).toBe(true);
  });

  it('a Home row never shapes the Shop grid, and an archived row never reaches the function', () => {
    const rows = [
      ...shop(),
      row({ price_amount: 12000n, location_type: 2, effective_from: '2026-10-06' }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 1 });
    expect(grid.scheduled).toStrictEqual([]);
    expect(amounts(grid)).toStrictEqual([8000n, 10000n]);
  });
});

describe('composeGrid — the Home grid', () => {
  it('no home price yet: the shop price, inherited; the barber price is not in it', () => {
    const grid = composeGrid(shop(), { as_of: '2026-10-05', location: 2 });
    expect(grid.cells).toStrictEqual([
      {
        service_variant_id: null,
        employee_id: null,
        price_amount: 8000n,
        duration_minutes: null,
        inherited_from_branch: true,
      },
    ]);
  });

  it('12,000 scheduled from 2026-10-06: inherited 8,000 now, 12,000 (not inherited) scheduled', () => {
    const rows = [
      ...shop(),
      row({ price_amount: 12000n, location_type: 2, effective_from: '2026-10-06' }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 2 });
    expect(grid.cells.map((cell) => [cell.price_amount, cell.inherited_from_branch])).toStrictEqual(
      [[8000n, true]],
    );
    expect(grid.effective_to).toBe('2026-10-05');
    expect(grid.scheduled).toHaveLength(1);
    expect(
      grid.scheduled[0]?.cells.map((cell) => [cell.price_amount, cell.inherited_from_branch]),
    ).toStrictEqual([[12000n, false]]);
  });

  it('a later shop price shows as a scheduled inherited cell (the branch row shapes the Home grid)', () => {
    const rows = [
      row({ price_amount: 8000n, effective_to: '2026-10-05' }),
      row({ price_amount: 9000n, effective_from: '2026-10-06' }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 2 });
    expect(grid.scheduled).toHaveLength(1);
    expect(grid.scheduled[0]?.cells[0]).toMatchObject({
      price_amount: 9000n,
      inherited_from_branch: true,
    });
  });

  it('a home row for one option cell leaves the other cells inherited', () => {
    const rows = [
      row({ service_variant_id: 'a1', price_amount: 25000n }),
      row({ service_variant_id: 'a2', price_amount: 30000n }),
      row({ service_variant_id: 'a1', price_amount: 40000n, location_type: 2 }),
    ];
    const grid = composeGrid(rows, { as_of: '2026-10-05', location: 2 });
    expect(
      grid.cells.map((cell) => [
        cell.service_variant_id,
        cell.price_amount,
        cell.inherited_from_branch,
      ]),
    ).toStrictEqual([
      ['a1', 40000n, false],
      ['a2', 30000n, true],
    ]);
  });
});
