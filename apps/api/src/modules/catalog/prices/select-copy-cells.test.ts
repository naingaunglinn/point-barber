import { ErrorCode, type Mmk, moneyToWire } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { PriceRow } from '../price-quote/resolve-price.js';
import { selectCopyCells } from './select-copy-cells.js';

// add-service-prices task 5.1 — the table of `selectCopyCells` (P2.PRC.04 · owner SP1 / SP2 / SP3 · design
// D6): the explicit cells effective today at the source become the cells written at the target, minus a cell
// of an archived variant (warning `not_sold_here`) and a barber cell whose employee is not assigned at the
// target on the start date (warning `not_assigned_to_branch`).
const TODAY = '2026-10-05';
const KO_AUNG = 'ko-aung';
const KO_HTET = 'ko-htet';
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
const context = (members: Partial<Parameters<typeof selectCopyCells>[1]> = {}) => ({
  location: 1,
  today: TODAY,
  archivedVariantIds: new Set<string>(),
  assignedEmployeeIds: new Set([KO_AUNG]),
  ...members,
});
const amounts = (result: ReturnType<typeof selectCopyCells>) =>
  result.cells.map((cell) => [
    cell.service_variant_id,
    cell.employee_id,
    moneyToWire(cell.price_amount as Mmk),
    cell.duration_minutes,
  ]);

describe('selectCopyCells (task 5.1)', () => {
  it('B2 → B3 Haircut: the branch price is copied whole, nothing is listed', () => {
    const result = selectCopyCells([row({ price_amount: 7000n })], context());
    expect(amounts(result)).toStrictEqual([[null, null, 7000, null]]);
    expect(result.warnings).toStrictEqual([]);
  });

  it('keeps a cell duration', () => {
    const result = selectCopyCells([row({ price_amount: 7000n, duration_minutes: 40 })], context());
    expect(amounts(result)).toStrictEqual([[null, null, 7000, 40]]);
  });

  it('the value Brown archived today: its two cells, still effective today, are skipped and listed', () => {
    const rows = [
      row({ price_amount: 25000n, service_variant_id: 'black-short' }),
      row({ price_amount: 28000n, service_variant_id: 'brown-short', effective_to: '2026-10-05' }),
      row({ price_amount: 33000n, service_variant_id: 'brown-medium', effective_to: '2026-10-05' }),
    ];
    const result = selectCopyCells(
      rows,
      context({ archivedVariantIds: new Set(['brown-short', 'brown-medium']) }),
    );
    expect(amounts(result)).toStrictEqual([['black-short', null, 25000, null]]);
    expect(result.warnings).toStrictEqual([
      {
        code: ErrorCode.NOT_SOLD_HERE,
        items: [{ service_variant_id: 'brown-short' }, { service_variant_id: 'brown-medium' }],
      },
    ]);
  });

  it('a barber not assigned at the target (Ko Htet) is skipped and listed; Ko Aung is kept', () => {
    const rows = [
      row({ price_amount: 6000n }),
      row({ price_amount: 7000n, employee_id: KO_HTET }),
      row({ price_amount: 10000n, employee_id: KO_AUNG }),
    ];
    const result = selectCopyCells(rows, context());
    expect(amounts(result)).toStrictEqual([
      [null, null, 6000, null],
      [null, KO_AUNG, 10000, null],
    ]);
    expect(result.warnings).toStrictEqual([
      { code: ErrorCode.NOT_ASSIGNED_TO_BRANCH, items: [{ employee_id: KO_HTET }] },
    ]);
  });

  it('only the rows effective today are the source: a scheduled or an ended row is not copied', () => {
    const rows = [
      row({ price_amount: 8000n, effective_to: '2026-10-04' }),
      row({ price_amount: 9000n, effective_from: '2026-10-06' }),
      row({ price_amount: 7000n, effective_from: '2026-10-05' }),
    ];
    expect(amounts(selectCopyCells(rows, context()))).toStrictEqual([[null, null, 7000, null]]);
  });

  it('an empty Shop source is refused: 422 not_sold_here, nothing selected', () => {
    expect(() => selectCopyCells([], context())).toThrow(
      expect.objectContaining({ status: 422, code: ErrorCode.NOT_SOLD_HERE }) as Error,
    );
    // Only a scheduled grid is not a Shop price today either.
    expect(() =>
      selectCopyCells([row({ price_amount: 9000n, effective_from: '2026-10-06' })], context()),
    ).toThrow();
  });

  it('a Home copy takes the HOME rows only: the shop rows are never copied as home prices', () => {
    const rows = [row({ price_amount: 8000n }), row({ price_amount: 12000n, location_type: 2 })];
    expect(amounts(selectCopyCells(rows, context({ location: 2 })))).toStrictEqual([
      [null, null, 12000, null],
    ]);
  });

  it('a Home source without HOME rows is an empty selection, not a refusal', () => {
    const result = selectCopyCells([row({ price_amount: 8000n })], context({ location: 2 }));
    expect(result.cells).toStrictEqual([]);
    expect(result.warnings).toStrictEqual([]);
  });
});
