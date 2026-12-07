import { describe, expect, it } from 'vitest';

import { CellNormalisers, isBlankRow } from './cell-normalisers.js';

// The cell normalisers as tables (add-data-import task 2.6 · design D3 · DI10 · DI11 · P3-RULE-01 · API-DATA-02).

const ok = <T>(value: T) => ({ value });
const bad = (error: string) => ({ error });

describe('CellNormalisers.yesNo', () => {
  it.each([
    ['y', true],
    ['YES', true],
    ['true', true],
    ['1', true],
    [' Yes ', true],
    ['n', false],
    ['no', false],
    ['False', false],
    ['0', false],
    ['', false],
    ['  ', false],
  ])('%j → %j', (cell, expected) => {
    expect(CellNormalisers.yesNo(cell)).toEqual(ok(expected));
  });

  it('maybe is an error', () => {
    expect(CellNormalisers.yesNo('maybe')).toEqual(bad('invalid_type'));
  });
});

describe('CellNormalisers.money', () => {
  it.each([
    ['5,000', 5000],
    ['5000', 5000],
    ['0', 0],
    [' 1,250,000 ', 1_250_000],
    ['999', 999],
  ])('%j → %j', (cell, expected) => {
    expect(CellNormalisers.money(cell)).toEqual(ok(expected));
  });

  it.each(['5000.5', '-1', '1,00', '5 000', '5,00,000', ',500', '5,', 'abc', '5000 MMK', '၅၀၀၀'])(
    '%j is an error',
    (cell) => {
      expect(CellNormalisers.money(cell)).toEqual(bad('invalid_type'));
    },
  );

  it('an empty cell is absent and a number past the safe range is too_big', () => {
    expect(CellNormalisers.money('')).toEqual(ok(null));
    expect(CellNormalisers.money('9007199254740993')).toEqual(bad('too_big'));
  });
});

describe('CellNormalisers.integer', () => {
  it.each([
    ['10', 10],
    ['0', 0],
    [' 120 ', 120],
  ])('%j → %j', (cell, expected) => {
    expect(CellNormalisers.integer(cell)).toEqual(ok(expected));
  });

  it.each(['-1', '1.5', '1,000', 'x', '+3'])('%j is an error', (cell) => {
    expect(CellNormalisers.integer(cell)).toEqual(bad('invalid_type'));
  });

  it('an empty cell is absent', () => {
    expect(CellNormalisers.integer('')).toEqual(ok(null));
  });
});

describe('CellNormalisers.date', () => {
  it.each([
    ['2026-10-05', '2026-10-05'],
    ['05/Oct/2026', '2026-10-05'],

    ['05/oct/2026', '2026-10-05'],
    ['29/Feb/2028', '2028-02-29'],
    [' 2026-01-31 ', '2026-01-31'],
  ])('%j → %j', (cell, expected) => {
    expect(CellNormalisers.date(cell)).toEqual(ok(expected));
  });

  it.each([
    '5/10/2026',
    '05/10/2026',
    '2026-13-01',
    '2026-02-30',
    '29/Feb/2027',
    '05/Okt/2026',
    'x',
  ])('%j is an error', (cell) => {
    expect(CellNormalisers.date(cell)).toEqual(bad('invalid_type'));
  });

  it('reads an Excel serial as the date it shows', () => {
    expect(CellNormalisers.date(46300)).toEqual(ok('2026-10-05'));
    expect(CellNormalisers.date(46300.75)).toEqual(ok('2026-10-05'));
    expect(CellNormalisers.date(61)).toEqual(ok('1900-03-01'));
  });

  it('refuses a serial outside the calendar', () => {
    expect(CellNormalisers.date(0)).toEqual(bad('invalid_type'));
    expect(CellNormalisers.date(-5)).toEqual(bad('invalid_type'));
    expect(CellNormalisers.date(Number.NaN)).toEqual(bad('invalid_type'));
    expect(CellNormalisers.date(2_958_466)).toEqual(bad('invalid_type'));
  });

  it('an empty cell is absent', () => {
    expect(CellNormalisers.date('')).toEqual(ok(null));
  });
});

describe('CellNormalisers.phone', () => {
  it.each([
    ['09 4600 3344', '+95946003344'],
    ['+95 9 4600 3344', '+95946003344'],
    ['09-4600-3344', '+95946003344'],
    ['091234', '+9591234'],
  ])('%j → %j', (cell, expected) => {
    expect(CellNormalisers.phone(cell)).toEqual(ok(expected));
  });

  it.each([
    '12345',
    '၀၉ ၄၆၀၀ ၃၃၄၄',
    '09 4600 33x4',
    '09(4600)3344',
    '0946+003344',
    '09 4600 3344 ext 2',
  ])('%j is phone_invalid', (cell) => {
    expect(CellNormalisers.phone(cell)).toEqual(bad('phone_invalid'));
  });

  it('a numeric cell never is a phone', () => {
    expect(CellNormalisers.phone(959123456)).toEqual(bad('phone_invalid'));
    expect(CellNormalisers.phone(9946003344)).toEqual(bad('phone_invalid'));
  });

  it('an empty cell is absent', () => {
    expect(CellNormalisers.phone('  ')).toEqual(ok(null));
  });
});

describe('CellNormalisers.list, text and email', () => {
  it.each([
    ['B1; B3 ;', ['B1', 'B3']],
    ['B1', ['B1']],
    ['', []],
    [' ; ;', []],
  ])('list %j → %j', (cell, expected) => {
    expect(CellNormalisers.list(cell)).toEqual(ok(expected));
  });

  it('text trims and keeps Myanmar text as received', () => {
    expect(CellNormalisers.text('  မသီရိ  ')).toEqual(ok('မသီရိ'));
    expect(CellNormalisers.text('  ')).toEqual(ok(null));
  });

  it('email trims and lower-cases', () => {
    expect(CellNormalisers.email(' HNIN@Point.test ')).toEqual(ok('hnin@point.test'));
    expect(CellNormalisers.email('')).toEqual(ok(null));
  });
});

describe('isBlankRow', () => {
  it('is true only when every cell is empty', () => {
    expect(isBlankRow([])).toBe(true);
    expect(isBlankRow(['', ' ', '\t'])).toBe(true);
    expect(isBlankRow(['', 'x'])).toBe(false);
    expect(isBlankRow(['0'])).toBe(false);
  });
});
