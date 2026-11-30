import { describe, expect, it } from 'vitest';

import type { PriceRow } from '../price-quote/resolve-price.js';
import { type PriceOperation, type WriteCell, planGridWrite } from './plan-grid-write.js';

// add-service-prices tasks 4.1 / 4.2 — the table of `planGridWrite` (P2-RULE-04 steps 1 – 3 · owner SP6 ·
// design D4), with the values of the spec scenarios: Haircut at B3 is 8,000 and Ko Aung's own price 10,000,
// both from 2026-09-01 with `effective_to` null; the write date is 2026-10-06 unless a case says otherwise.
const KO_AUNG = 'ko-aung';
const KO_MIN = 'ko-min';
const NOW = '2026-10-05T10:00:00+06:30';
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
const cell = (price: number | null, members: Partial<WriteCell> = {}): WriteCell => ({
  service_variant_id: null,
  employee_id: null,
  price_amount: price === null ? null : BigInt(price),
  duration_minutes: null,
  ...members,
});
const aung = (price: number | null, members: Partial<WriteCell> = {}) =>
  cell(price, { employee_id: KO_AUNG, ...members });

const plan = (rows: PriceRow[], cells: WriteCell[], from = '2026-10-06') =>
  planGridWrite(rows, cells, from, NOW);

/** The operations as `kind id/key → detail` strings, so a table row reads like the spec. */
const brief = (operations: readonly PriceOperation[]) =>
  operations.map((operation) => {
    switch (operation.op) {
      case 'archive':
        return `archive ${operation.row.id}`;
      case 'shorten':
        return `shorten ${operation.row.id} → ${operation.effective_to}`;
      case 'update':
        return `update ${operation.row.id} = ${operation.price_amount} (${operation.duration_minutes}) to ${operation.effective_to}`;
      case 'insert':
        return `insert ${operation.employee_id ?? 'branch'} ${operation.price_amount} (${operation.duration_minutes}) ${operation.effective_from}..${operation.effective_to}`;
    }
  });

describe('planGridWrite — values (task 4.1)', () => {
  it('a new price from tomorrow: the 8,000 row ends 2026-10-05, 9,000 is inserted, Ko Aung is untouched', () => {
    const branch = row({ price_amount: 8000n });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    const result = plan([branch, own], [cell(9000), aung(10000)]);
    expect(brief(result.operations)).toStrictEqual([
      `shorten ${branch.id} → 2026-10-05`,
      'insert branch 9000 (null) 2026-10-06..null',
    ]);
    expect(result.changes).toStrictEqual([
      {
        service_variant_id: null,
        employee_id: null,
        before: {
          price_amount: 8000,
          duration_minutes: null,
          effective_from: '2026-09-01',
          effective_to: null,
          archived_at: null,
        },
        after: {
          price_amount: 8000,
          duration_minutes: null,
          effective_from: '2026-09-01',
          effective_to: '2026-10-05',
          archived_at: null,
        },
      },
      {
        service_variant_id: null,
        employee_id: null,
        before: null,
        after: {
          price_amount: 9000,
          duration_minutes: null,
          effective_from: '2026-10-06',
          effective_to: null,
          archived_at: null,
        },
      },
    ]);
  });

  it('a scheduled grid is edited in place: 9,500 updates the row that starts on the date', () => {
    const old = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const scheduled = row({ price_amount: 9000n, effective_from: '2026-10-06' });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    const result = plan([old, scheduled, own], [cell(9500), aung(10000)]);
    expect(brief(result.operations)).toStrictEqual([
      `update ${scheduled.id} = 9500 (null) to null`,
    ]);
  });

  it('a write before a later scheduled row: 8,500 from 2026-10-15 ends the 8,000 row 2026-10-14 and runs to 2026-10-31', () => {
    const first = row({ price_amount: 8000n, effective_to: '2026-10-31' });
    const later = row({ price_amount: 9000n, effective_from: '2026-11-01' });
    const result = plan([first, later], [cell(8500)], '2026-10-15');
    expect(brief(result.operations)).toStrictEqual([
      `shorten ${first.id} → 2026-10-14`,
      'insert branch 8500 (null) 2026-10-15..2026-10-31',
    ]);
  });

  it('a repeat is a no-op: the same price, duration and end change nothing', () => {
    const old = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const scheduled = row({ price_amount: 9000n, effective_from: '2026-10-06' });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    expect(plan([old, scheduled, own], [cell(9000), aung(10000)])).toStrictEqual({
      operations: [],
      changes: [],
    });
  });

  it('Ko Aung unchanged: an equal explicit row effective on the date is not touched', () => {
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    expect(plan([own], [aung(10000)]).operations).toStrictEqual([]);
  });

  it('a duration change is a change: 8,000 with 40 minutes from 2026-10-06', () => {
    const branch = row({ price_amount: 8000n });
    const result = plan([branch], [cell(8000, { duration_minutes: 40 })]);
    expect(brief(result.operations)).toStrictEqual([
      `shorten ${branch.id} → 2026-10-05`,
      'insert branch 8000 (40) 2026-10-06..null',
    ]);
  });

  it('a price of 0 is a price: it is inserted, not read as not sold', () => {
    const wash = row({ price_amount: 2000n });
    expect(brief(plan([wash], [cell(0)]).operations)).toStrictEqual([
      `shorten ${wash.id} → 2026-10-05`,
      'insert branch 0 (null) 2026-10-06..null',
    ]);
  });

  it('a first price of a key (Ko Min 9,000) is an insert; no row to shorten', () => {
    const branch = row({ price_amount: 8000n });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    const result = plan(
      [branch, own],
      [cell(8000), aung(10000), cell(9000, { employee_id: KO_MIN })],
    );
    expect(brief(result.operations)).toStrictEqual(['insert ko-min 9000 (null) 2026-10-06..null']);
  });

  it('today: 9,000 from 2026-10-05 ends the 8,000 row 2026-10-04', () => {
    const branch = row({ price_amount: 8000n });
    expect(brief(plan([branch], [cell(9000)], '2026-10-05').operations)).toStrictEqual([
      `shorten ${branch.id} → 2026-10-04`,
      'insert branch 9000 (null) 2026-10-05..null',
    ]);
  });

  it('the day before a month start and a year start is computed on dates, not on time', () => {
    const branch = row({ price_amount: 8000n });
    expect(brief(plan([branch], [cell(9000)], '2026-11-01').operations)[0]).toBe(
      `shorten ${branch.id} → 2026-10-31`,
    );
    expect(brief(plan([branch], [cell(9000)], '2027-01-01').operations)[0]).toBe(
      `shorten ${branch.id} → 2026-12-31`,
    );
  });

  it('applies the operations in the order archive → shorten → update → insert', () => {
    const a = row({ price_amount: 8000n });
    const b = row({ price_amount: 5000n, service_variant_id: 'v1', effective_to: '2026-10-05' });
    const scheduledB = row({
      price_amount: 6000n,
      service_variant_id: 'v1',
      effective_from: '2026-10-06',
    });
    const c = row({ price_amount: 7000n, service_variant_id: 'v2', effective_to: '2026-10-05' });
    const scheduledC = row({
      price_amount: 7500n,
      service_variant_id: 'v2',
      effective_from: '2026-10-06',
    });
    const result = plan(
      [a, b, scheduledB, c, scheduledC],
      [
        cell(9000),
        cell(6500, { service_variant_id: 'v1' }),
        cell(null, { service_variant_id: 'v2' }),
        cell(1000, { service_variant_id: 'v3' }),
      ],
    );
    expect(result.operations.map((operation) => operation.op)).toStrictEqual([
      'archive',
      'shorten',
      'update',
      'insert',
      'insert',
    ]);
  });
});

describe('planGridWrite — null cells, owner SP6 (task 4.2)', () => {
  it('not sold from 2026-10-06: both rows end 2026-10-05 and nothing is inserted', () => {
    const branch = row({ price_amount: 8000n });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    expect(brief(plan([branch, own], [cell(null)]).operations)).toStrictEqual([
      `shorten ${branch.id} → 2026-10-05`,
      `shorten ${own.id} → 2026-10-05`,
    ]);
  });

  it('an explicit null cell and a left-out cell mean the same', () => {
    const branch = row({ price_amount: 8000n });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    expect(plan([branch, own], [cell(8000), aung(null)])).toStrictEqual(
      plan([branch, own], [cell(8000)]),
    );
  });

  it('emptying a scheduled cell archives the 9,000 row; the 8,000 row already ends 2026-10-05 and stays', () => {
    const old = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const scheduled = row({ price_amount: 9000n, effective_from: '2026-10-06' });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    const result = plan([old, scheduled, own], [cell(null)]);
    expect(brief(result.operations)).toStrictEqual([
      `archive ${scheduled.id}`,
      `shorten ${own.id} → 2026-10-05`,
    ]);
    expect(result.changes[0]?.after.archived_at).toBe(NOW);
    expect(result.changes[0]?.before?.archived_at).toBeNull();
  });

  it('emptying a scheduled Home price archives its row only (the shop price is used again)', () => {
    const scheduled = row({ price_amount: 12000n, location_type: 2, effective_from: '2026-10-06' });
    expect(brief(plan([scheduled], [cell(null)]).operations)).toStrictEqual([
      `archive ${scheduled.id}`,
    ]);
  });

  it('one option cell stops: Brown · Short ends 2026-10-05, Black · Short is unchanged', () => {
    const black = row({ price_amount: 25000n, service_variant_id: 'black-short' });
    const brown = row({ price_amount: 28000n, service_variant_id: 'brown-short' });
    const result = plan(
      [black, brown],
      [
        cell(25000, { service_variant_id: 'black-short' }),
        cell(null, { service_variant_id: 'brown-short' }),
      ],
    );
    expect(brief(result.operations)).toStrictEqual([`shorten ${brown.id} → 2026-10-05`]);
  });

  it('a later scheduled row survives: 8,000 ends 2026-10-14, the 9,000 row from 2026-11-01 is untouched', () => {
    const first = row({ price_amount: 8000n, effective_to: '2026-10-31' });
    const later = row({ price_amount: 9000n, effective_from: '2026-11-01' });
    expect(brief(plan([first, later], [cell(null)], '2026-10-15').operations)).toStrictEqual([
      `shorten ${first.id} → 2026-10-14`,
    ]);
  });

  it('a null cell for a key with no row at all, or only a later row, does nothing', () => {
    const later = row({ price_amount: 9000n, effective_from: '2026-11-01' });
    expect(plan([later], [cell(null)]).operations).toStrictEqual([]);
    expect(plan([], [cell(null)]).operations).toStrictEqual([]);
  });

  it('a repeat of a stop changes nothing: the row already ends the day before', () => {
    const ended = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    expect(plan([ended], [cell(null)]).operations).toStrictEqual([]);
  });
});
