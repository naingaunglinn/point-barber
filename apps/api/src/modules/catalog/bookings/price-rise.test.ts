import { describe, expect, it } from 'vitest';

import { type PriceRow, resolvePrice } from '../price-quote/resolve-price.js';
import type { CatalogueBooking } from './catalogue-bookings.port.js';
import { type PriceLookup, raisedBookings } from './price-rise.js';

// add-booking-config-warnings task 4.1 — "A price rise lists the bookings it reaches" (design D4 · proposal
// readings 1 – 2 · P2-RULE-03 · D-SVC-04): the comparison is before and after the write for each booking's own
// date, location and barber; up lists, equal and down do not, an unset price is not a rise. Scenario values:
// B3 Haircut 8,000, Ko Aung's own price 10,000 (spec-fixtures §3).
const HAIRCUT = 'haircut';
const SHAVE = 'shave';
const KO_AUNG = 'e004';
const KO_MIN = 'e005';

let next = 0;
const row = (
  amount: number,
  over: Partial<PriceRow> = {},
  from = '2026-09-01',
  to: string | null = null,
): PriceRow => ({
  id: `p${(next += 1)}`,
  service_variant_id: null,
  location_type: 1,
  employee_id: null,
  price_amount: BigInt(amount),
  duration_minutes: null,
  effective_from: from,
  effective_to: to,
  ...over,
});
const lookup =
  (rows: readonly PriceRow[]): PriceLookup =>
  (key) =>
    resolvePrice(rows, key)?.row.price_amount ?? null;

const booking = (
  id: string,
  employee: string,
  date: string,
  over: Partial<CatalogueBooking> = {},
): CatalogueBooking => ({
  booking_id: id,
  employee_id: employee,
  branch_id: 'b3',
  location_type: 1,
  business_date: date,
  starts_at: new Date(`${date}T10:00:00+06:30`),
  ends_at: new Date(`${date}T10:30:00+06:30`),
  items: [{ service_id: HAIRCUT, service_variant_id: null }],
  ...over,
});
const BK_SU = booking('bk-su', KO_AUNG, '2026-10-05');
const BK_PHYO = booking('bk-phyo', KO_MIN, '2026-10-05', {
  items: [
    { service_id: HAIRCUT, service_variant_id: null },
    { service_id: SHAVE, service_variant_id: null },
  ],
});
const BW_07 = booking('bw-07', KO_MIN, '2026-10-07');
const BW_HOME = booking('bw-home', KO_AUNG, '2026-10-08', { location_type: 2 });

const BEFORE = [row(8000), row(10000, { employee_id: KO_AUNG })];
const ids = (rows: readonly CatalogueBooking[]) => rows.map((found) => found.booking_id);
const raised = (
  before: PriceRow[],
  after: PriceRow[],
  bookings = [BK_SU, BK_PHYO, BW_07, BW_HOME],
) => ids(raisedBookings(bookings, HAIRCUT, lookup(before), lookup(after)));

describe('raisedBookings', () => {
  it('Scenario: B3 Haircut 8,000 → 9,000 from 05/Oct — Ko Min’s two and the HOME booking, not Ko Aung’s own 10,000', () => {
    const after = [
      row(8000, {}, '2026-09-01', '2026-10-04'),
      row(9000, {}, '2026-10-05'),
      row(10000, { employee_id: KO_AUNG }),
    ];
    expect(raised(BEFORE, after)).toStrictEqual(['bk-phyo', 'bw-07', 'bw-home']);
  });

  it('Scenario: from 07/Oct the 05/Oct booking keeps its price and is not listed', () => {
    const after = [
      row(8000, {}, '2026-09-01', '2026-10-06'),
      row(9000, {}, '2026-10-07'),
      row(10000, { employee_id: KO_AUNG }),
    ];
    expect(raised(BEFORE, after)).toStrictEqual(['bw-07', 'bw-home']);
  });

  it('Scenario: a lower price (7,500) lists nothing', () => {
    const after = [
      row(8000, {}, '2026-09-01', '2026-10-04'),
      row(7500, {}, '2026-10-05'),
      row(10000, { employee_id: KO_AUNG }),
    ];
    expect(raised(BEFORE, after)).toStrictEqual([]);
  });

  it('an equal price lists nothing', () => {
    expect(raised(BEFORE, [...BEFORE])).toStrictEqual([]);
  });

  it('a HOME booking follows the HOME row when there is one, else the shop price', () => {
    const home = (amount: number) => row(amount, { location_type: 2 });
    expect(raised([...BEFORE, home(8000)], [...BEFORE, home(9500)], [BW_HOME])).toStrictEqual([
      'bw-home',
    ]);
    // the shop price rises but the HOME row decides: not a rise for the home booking
    expect(
      raised(
        [...BEFORE, home(8000)],
        [row(9000), row(10000, { employee_id: KO_AUNG }), home(8000)],
        [BW_HOME],
      ),
    ).toStrictEqual([]);
  });

  it('an unset price before or after is not a rise', () => {
    expect(raised([], BEFORE)).toStrictEqual([]);
    expect(raised(BEFORE, [row(10000, { employee_id: KO_AUNG })], [BW_07])).toStrictEqual([]);
  });

  it('one booking with two raised items is listed once, and an item of another service is ignored', () => {
    const two = booking('two', KO_MIN, '2026-10-06', {
      items: [
        { service_id: HAIRCUT, service_variant_id: null },
        { service_id: HAIRCUT, service_variant_id: null },
      ],
    });
    const shaveOnly = booking('shave', KO_MIN, '2026-10-06', {
      items: [{ service_id: SHAVE, service_variant_id: null }],
    });
    expect(raised(BEFORE, [row(9000), BEFORE[1] as PriceRow], [two, shaveOnly])).toStrictEqual([
      'two',
    ]);
  });

  it('a variant is read by its own rows', () => {
    const variantRow = (amount: number, variant: string) =>
      row(amount, { service_variant_id: variant });
    const colour = booking('col', KO_MIN, '2026-10-06', {
      items: [{ service_id: HAIRCUT, service_variant_id: 'brown-short' }],
    });
    expect(
      raised([variantRow(28000, 'brown-short')], [variantRow(30000, 'brown-short')], [colour]),
    ).toStrictEqual(['col']);
    expect(
      raised([variantRow(28000, 'brown-short')], [variantRow(30000, 'brown-medium')], [colour]),
    ).toStrictEqual([]);
  });
});
