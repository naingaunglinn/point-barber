import { describe, expect, it } from 'vitest';

import { exportFileName, rangeOfBounds } from './export-file-name.js';

// add-data-export task 2.7 — spec "The file name follows one pattern" (P8-RULE-08 · P8 §15 `export.ready` ·
// D-PLT-15). Monday 05/Oct/2026 is the business date of the request in every scenario.

const TODAY = '2026-10-05';

describe('exportFileName (task 2.7)', () => {
  it('Scenario: A list with a range', () => {
    const range = rangeOfBounds('2026-10-01', '2026-10-05');
    expect(
      exportFileName({ kind: 'list', key: 'bookings', range, businessDate: TODAY, format: 'csv' }),
    ).toBe('point-bookings-2026-10-01_2026-10-05.csv');
  });

  it('Scenario: A list without a range carries the business date of the request twice', () => {
    expect(
      exportFileName({
        kind: 'list',
        key: 'customers',
        range: rangeOfBounds(undefined, undefined),
        businessDate: TODAY,
        format: 'csv',
      }),
    ).toBe('point-customers-2026-10-05_2026-10-05.csv');
  });

  it('Scenario: Only one bound — both values are that date', () => {
    const only = (from: string | null, to: string | null) =>
      exportFileName({
        kind: 'list',
        key: 'bookings',
        range: rangeOfBounds(from, to),
        businessDate: TODAY,
        format: 'csv',
      });
    expect(only('2026-10-01', null)).toBe('point-bookings-2026-10-01_2026-10-01.csv');
    expect(only(null, '2026-10-03')).toBe('point-bookings-2026-10-03_2026-10-03.csv');
  });

  it('Scenario: The default range of the screen when the query has none', () => {
    const range = rangeOfBounds(null, null, { from: '2026-10-05', to: '2026-10-19' });
    expect(
      exportFileName({ kind: 'list', key: 'bookings', range, businessDate: TODAY, format: 'xlsx' }),
    ).toBe('point-bookings-2026-10-05_2026-10-19.xlsx');
  });

  it('a range in the query wins over the default of the screen', () => {
    expect(
      rangeOfBounds('2026-10-01', '2026-10-02', { from: '2026-10-05', to: '2026-10-19' }),
    ).toStrictEqual({ from: '2026-10-01', to: '2026-10-02' });
  });

  it('Scenario: A poster uses its kind as the key', () => {
    expect(
      exportFileName({
        kind: 'booking_qr_poster',
        range: null,
        businessDate: TODAY,
        format: 'pdf',
      }),
    ).toBe('point-booking_qr_poster-2026-10-05_2026-10-05.pdf');
    expect(
      exportFileName({
        kind: 'attendance_qr_poster',
        key: 'ignored',
        range: null,
        businessDate: TODAY,
        format: 'pdf',
      }),
    ).toBe('point-attendance_qr_poster-2026-10-05_2026-10-05.pdf');
  });

  it('a report key and the three extensions', () => {
    for (const format of ['csv', 'xlsx', 'pdf'] as const) {
      expect(
        exportFileName({
          kind: 'report',
          key: 'barber_performance',
          range: null,
          businessDate: TODAY,
          format,
        }),
      ).toBe(`point-barber_performance-2026-10-05_2026-10-05.${format}`);
    }
  });

  it('holds only a-z, 0-9, _, - and . — a key with another character is refused', () => {
    const name = exportFileName({
      kind: 'list',
      key: 'stock_movements',
      range: null,
      businessDate: TODAY,
      format: 'csv',
    });
    expect(name).toMatch(/^[a-z0-9_.-]+$/);
    for (const key of ['Bad Key', '../x', 'a/b', '']) {
      expect(() =>
        exportFileName({ kind: 'list', key, range: null, businessDate: TODAY, format: 'csv' }),
      ).toThrow('is not a file name key');
    }
  });

  it('refuses a date that is not a business date', () => {
    expect(() =>
      exportFileName({
        kind: 'list',
        key: 'customers',
        range: { from: '1/Oct/2026', to: '2026-10-05' },
        businessDate: TODAY,
        format: 'csv',
      }),
    ).toThrow('is not a business date');
  });
});
