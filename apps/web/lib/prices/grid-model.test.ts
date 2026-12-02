import { type OptionsViewDto, type PriceCellDto, moneyFromWire, moneyToWire } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  editorGroups,
  endingCells,
  startingCells,
  stoppedCells,
  toEditorGrid,
  toWireCells,
  variantMap,
} from './grid-model';

// add-service-prices tasks 8.4 / 9.1 / 9.2 / 9.7 / 9.8 — the unit tables of the price page's model, with the
// values of the spec scenarios: Haircut at B3 is 8,000 and Ko Aung's own price 10,000; B2 is 7,000; Hair colour
// is Colour (Black, Brown) × Length (Short, Medium, Long) with Brown · Long not sold.
const AUNG = 'ko-aung';
const MIN = 'ko-min';
const branch = (amount: number | null, extra: Partial<PriceCellDto> = {}): PriceCellDto => ({
  price_amount: amount,
  duration_minutes: null,
  ...extra,
});
const aung = (amount: number | null) => branch(amount, { employee_id: AUNG });
const cell = (variant: string, amount: number | null) =>
  branch(amount, { service_variant_id: variant });

const name = (en: string) => ({ name_mm: en, name_en: en, sort_order: 0 });
const OPTIONS: OptionsViewDto = {
  groups: [
    {
      id: 'colour',
      ...name('Colour'),
      values: [
        { id: 'black', ...name('Black') },
        { id: 'brown', ...name('Brown') },
      ],
    },
    {
      id: 'length',
      ...name('Length'),
      values: [
        { id: 'short', ...name('Short') },
        { id: 'medium', ...name('Medium') },
        { id: 'long', ...name('Long') },
      ],
    },
  ],
  variants: [
    // `value_ids` come in any order from the API; the map reads them as a set.
    {
      id: 'v-black-short',
      value_ids: ['short', 'black'],
      variant_key: 'a',
      sold_at_branch_ids: [],
    },
    { id: 'v-brown-long', value_ids: ['brown', 'long'], variant_key: 'b', sold_at_branch_ids: [] },
  ],
};
const map = variantMap(OPTIONS);

describe('variantMap and the cell ↔ variant mapping (task 8.4 · design D9)', () => {
  it('matches a variant to the cell whose value ids are the same set, in group order', () => {
    expect(map.variantOf.get(['black', 'short'].sort().join('|'))).toBe('v-black-short');
    expect(map.valuesOf.get('v-black-short')).toEqual(['black', 'short']);
    expect(map.valuesOf.get('v-brown-long')).toEqual(['brown', 'long']);
  });

  it('the Hair colour grid: Brown · Long empty stays an empty cell, not a missing one', () => {
    const grid = toEditorGrid([cell('v-black-short', 25000), cell('v-brown-long', null)], map);
    expect(
      grid.cells.map((c) => [
        c.valueIds,
        c.price_amount === null ? null : moneyToWire(c.price_amount),
      ]),
    ).toEqual([
      [['black', 'short'], 25000],
      [['brown', 'long'], null],
    ]);
  });

  it('a simple service has the one cell with no value ids', () => {
    expect(toEditorGrid([branch(8000)], variantMap({ groups: [], variants: [] })).cells).toEqual([
      { valueIds: [], price_amount: moneyFromWire(8000), duration_minutes: null },
    ]);
  });

  it('turns the groups into editor groups, at most two', () => {
    expect(editorGroups(OPTIONS).map((group) => [group.id, group.values.length])).toEqual([
      ['colour', 2],
      ['length', 3],
    ]);
    expect(editorGroups({ groups: [], variants: [] })).toEqual([]);
  });

  it('keeps the barber cells apart and leaves the inherited Home cells out', () => {
    const grid = toEditorGrid(
      [branch(8000, { inherited_from_branch: true }), aung(10000), branch(12000)],
      variantMap({ groups: [], variants: [] }),
    );
    expect(
      grid.barbers.map((b) => [
        b.employeeId,
        b.price_amount === null ? null : moneyToWire(b.price_amount),
      ]),
    ).toEqual([[AUNG, 10000]]);
    expect(
      grid.cells.map((c) => (c.price_amount === null ? null : moneyToWire(c.price_amount))),
    ).toEqual([12000]);
  });
});

describe('toWireCells (task 9.1 · 9.2 · design D10)', () => {
  const simple = variantMap({ groups: [], variants: [] });
  const grid = (branchPrice: number | null, barbers: Record<string, number | null>) => ({
    cells: [
      {
        valueIds: [],
        price_amount: branchPrice === null ? null : moneyFromWire(branchPrice),
        duration_minutes: null,
      },
    ],
    barbers: Object.entries(barbers).map(([employeeId, amount]) => ({
      employeeId,
      price_amount: amount === null ? null : moneyFromWire(amount),
      duration_minutes: null,
    })),
  });

  it('Scenario: "9,000 from 2026-10-06" — the branch cell and Ko Aung’s row, nothing else', () => {
    expect(toWireCells(grid(9000, { [AUNG]: 10000 }), simple, new Set([AUNG, MIN]), true)).toEqual([
      { price_amount: 9000, duration_minutes: null },
      { employee_id: AUNG, price_amount: 10000, duration_minutes: null },
    ]);
  });

  it('Scenario: Give Ko Min his own price — three cells, an empty barber row is not sent', () => {
    expect(
      toWireCells(
        grid(8000, { [AUNG]: 10000, [MIN]: 9000, other: null }),
        simple,
        new Set([AUNG, MIN, 'other']),
        true,
      ),
    ).toEqual([
      { price_amount: 8000, duration_minutes: null },
      { employee_id: AUNG, price_amount: 10000, duration_minutes: null },
      { employee_id: MIN, price_amount: 9000, duration_minutes: null },
    ]);
  });

  it('a barber cell of an employee the picker no longer lists is not sent', () => {
    expect(
      toWireCells(grid(8000, { [AUNG]: 10000, gone: 9000 }), simple, new Set([AUNG]), true),
    ).toEqual([
      { price_amount: 8000, duration_minutes: null },
      { employee_id: AUNG, price_amount: 10000, duration_minutes: null },
    ]);
  });

  it('an emptied branch cell is sent as null (not sold); 0 is a price', () => {
    expect(toWireCells(grid(null, {}), simple, new Set(), true)).toEqual([
      { price_amount: null, duration_minutes: null },
    ]);
    expect(toWireCells(grid(0, {}), simple, new Set(), true)).toEqual([
      { price_amount: 0, duration_minutes: null },
    ]);
  });

  it('a simple service with no cell sends its one empty branch cell; an option service sends none', () => {
    expect(toWireCells({ cells: [], barbers: [] }, simple, new Set(), true)).toEqual([
      { price_amount: null, duration_minutes: null },
    ]);
    expect(toWireCells({ cells: [], barbers: [] }, map, new Set(), false)).toEqual([]);
  });

  it('an option cell carries its variant id', () => {
    expect(
      toWireCells(
        {
          cells: [
            {
              valueIds: ['short', 'black'],
              price_amount: moneyFromWire(25000),
              duration_minutes: 90,
            },
            { valueIds: ['brown', 'long'], price_amount: null, duration_minutes: null },
          ],
          barbers: [],
        },
        map,
        new Set(),
        false,
      ),
    ).toEqual([
      { service_variant_id: 'v-black-short', price_amount: 25000, duration_minutes: 90 },
      { service_variant_id: 'v-brown-long', price_amount: null, duration_minutes: null },
    ]);
  });
});

describe('endingCells (task 9.7 · owner SP1 = C)', () => {
  it('B2 → B3 Haircut = [Ko Aung 10,000]: the branch cell 8,000 is replaced by 7,000', () => {
    expect(endingCells([branch(8000), aung(10000)], [branch(7000)])).toEqual([aung(10000)]);
  });

  it('B3 → B1 = []: B1’s 6,000 is replaced by 8,000 (Ko Aung is not at B1 and was never in B1’s grid)', () => {
    expect(endingCells([branch(6000)], [branch(8000), aung(10000)])).toEqual([]);
  });

  it('B2 → B3 Home = [Haircut 12,000]: the source has only an inherited cell, which is no cell', () => {
    expect(endingCells([branch(12000)], [branch(8000, { inherited_from_branch: true })])).toEqual([
      branch(12000),
    ]);
  });

  it('an equal cell is not listed, and the inherited cells of the target never are', () => {
    expect(endingCells([branch(8000)], [branch(8000)])).toEqual([]);
    expect(endingCells([branch(8000, { inherited_from_branch: true })], [])).toEqual([]);
  });

  it('a cell the target does not sell (null) is nothing to end', () => {
    expect(endingCells([aung(null)], [])).toEqual([]);
  });

  it('an option cell is matched by its variant', () => {
    expect(
      endingCells(
        [cell('v-black-short', 25000), cell('v-brown-long', 33000)],
        [cell('v-black-short', 24000)],
      ),
    ).toEqual([cell('v-brown-long', 33000)]);
  });
});

describe('stoppedCells (task 9.8 · owner SP6 = C)', () => {
  it('9,000 scheduled from 2026-10-06 and emptied → [Haircut]', () => {
    expect(stoppedCells([branch(8000)], [branch(9000)], [branch(null)], 'shop')).toEqual([
      branch(9000),
    ]);
  });

  it('Ko Aung’s row emptied → []', () => {
    expect(
      stoppedCells(
        [branch(8000), aung(10000)],
        [branch(8000), aung(10000)],
        [branch(8000), aung(null)],
        'shop',
      ),
    ).toEqual([]);
  });

  it('a Home cell emptied → []', () => {
    expect(stoppedCells([branch(12000)], [branch(12000)], [branch(null)], 'home')).toEqual([]);
  });

  it('a cell not sold today → []', () => {
    expect(stoppedCells([branch(null)], [branch(9000)], [branch(null)], 'shop')).toEqual([]);
    expect(stoppedCells([], [branch(9000)], [branch(null)], 'shop')).toEqual([]);
  });

  it('an option cell sold today and emptied is listed with its variant; one that is still priced is not', () => {
    expect(
      stoppedCells(
        [cell('a', 1), cell('b', 2)],
        [cell('a', 1), cell('b', 2)],
        [cell('a', null), cell('b', 2)],
        'shop',
      ),
    ).toEqual([cell('a', 1)]);
  });
});

describe('startingCells (task 9.5)', () => {
  it('Withdraw asks first: of the grid from 2026-10-06 only the 9,000 starts, Ko Aung’s 10,000 is unchanged', () => {
    expect(startingCells([branch(8000), aung(10000)], [branch(9000), aung(10000)])).toEqual([
      branch(9000),
    ]);
  });

  it('a new barber price starts; a cell that stops (null) is not a price that starts', () => {
    expect(
      startingCells(
        [branch(8000)],
        [branch(8000), aung(10000), branch(null, { employee_id: MIN })],
      ),
    ).toEqual([aung(10000)]);
  });

  it('a changed duration starts a price too; inherited Home cells never do', () => {
    expect(startingCells([branch(8000)], [branch(8000, { duration_minutes: 40 })])).toEqual([
      branch(8000, { duration_minutes: 40 }),
    ]);
    expect(startingCells([], [branch(8000, { inherited_from_branch: true })])).toEqual([]);
  });
});
