import { describe, expect, it } from 'vitest';

import { dayBefore, planSalarySet, type SalaryRowView } from './plan-salary-set.js';

const row = (
  id: string,
  from: string,
  to: string | null,
  amount: number,
  note: string | null = null,
): SalaryRowView => ({
  id,
  effective_from: from,
  effective_to: to,
  basic_salary_amount: BigInt(amount),
  note,
});

const minOpen = [row('r1', '2026-09-01', null, 300_000)];
const minTwo = [
  row('r1', '2026-09-01', '2026-10-31', 300_000),
  row('r2', '2026-11-01', null, 400_000),
];

describe('dayBefore', () => {
  it('crosses month and year ends and a leap day', () => {
    expect(dayBefore('2026-10-15')).toBe('2026-10-14');
    expect(dayBefore('2026-11-01')).toBe('2026-10-31');
    expect(dayBefore('2027-01-01')).toBe('2026-12-31');
    expect(dayBefore('2028-03-01')).toBe('2028-02-29');
  });
});

describe('planSalarySet', () => {
  it('no row: inserts an open row and closes nothing', () => {
    expect(
      planSalarySet([], { effective_from: '2026-10-16', basic_salary_amount: 300_000n }),
    ).toEqual({ kind: 'insert', effective_to: null, closePrevious: null });
  });

  it('a raise inside the open row closes it the day before', () => {
    expect(
      planSalarySet(minOpen, { effective_from: '2026-10-15', basic_salary_amount: 350_000n }),
    ).toEqual({
      kind: 'insert',
      effective_to: null,
      closePrevious: { id: 'r1', effective_to: '2026-10-14' },
    });
  });

  it('between two rows: ends the day before the next row and closes the earlier one', () => {
    expect(
      planSalarySet(minTwo, { effective_from: '2026-10-15', basic_salary_amount: 350_000n }),
    ).toEqual({
      kind: 'insert',
      effective_to: '2026-10-31',
      closePrevious: { id: 'r1', effective_to: '2026-10-14' },
    });
  });

  it('before every row: ends the day before the first row, closes nothing', () => {
    expect(
      planSalarySet([row('r1', '2026-10-16', null, 300_000)], {
        effective_from: '2026-10-10',
        basic_salary_amount: 280_000n,
      }),
    ).toEqual({ kind: 'insert', effective_to: '2026-10-15', closePrevious: null });
  });

  it('a date in a gap closes nothing and ends before the next row', () => {
    const rows = [
      row('r1', '2026-09-01', '2026-09-30', 300_000),
      row('r2', '2026-12-01', null, 400_000),
    ];
    expect(
      planSalarySet(rows, { effective_from: '2026-10-15', basic_salary_amount: 350_000n }),
    ).toEqual({ kind: 'insert', effective_to: '2026-11-30', closePrevious: null });
  });

  it('a date in a gap after the last closed row stays open', () => {
    const rows = [row('r1', '2026-09-01', '2026-09-30', 300_000)];
    expect(
      planSalarySet(rows, { effective_from: '2026-10-15', basic_salary_amount: 350_000n }),
    ).toEqual({ kind: 'insert', effective_to: null, closePrevious: null });
  });

  it('a date on the last day of a closed row still closes that row', () => {
    const rows = [row('r1', '2026-09-01', '2026-10-15', 300_000)];
    expect(
      planSalarySet(rows, { effective_from: '2026-10-15', basic_salary_amount: 350_000n }),
    ).toEqual({
      kind: 'insert',
      effective_to: null,
      closePrevious: { id: 'r1', effective_to: '2026-10-14' },
    });
  });

  it('the same start date with a new amount updates in place', () => {
    expect(
      planSalarySet(minTwo, { effective_from: '2026-11-01', basic_salary_amount: 410_000n }),
    ).toEqual({ kind: 'update', id: 'r2', basic_salary_amount: 410_000n, note: null });
  });

  it('the same start date with the same amount and note is a noop', () => {
    const rows = [row('r1', '2026-10-15', null, 350_000, 'Raise')];
    expect(
      planSalarySet(rows, {
        effective_from: '2026-10-15',
        basic_salary_amount: 350_000n,
        note: 'Raise',
      }),
    ).toEqual({ kind: 'noop' });
  });

  it('an omitted note keeps the stored note', () => {
    const rows = [row('r1', '2026-10-15', null, 350_000, 'Raise')];
    expect(
      planSalarySet(rows, { effective_from: '2026-10-15', basic_salary_amount: 350_000n }),
    ).toEqual({ kind: 'noop' });
    expect(
      planSalarySet(rows, { effective_from: '2026-10-15', basic_salary_amount: 365_000n }),
    ).toEqual({ kind: 'update', id: 'r1', basic_salary_amount: 365_000n, note: 'Raise' });
  });

  it('a null note clears the stored note', () => {
    const rows = [row('r1', '2026-10-15', null, 350_000, 'Raise')];
    expect(
      planSalarySet(rows, {
        effective_from: '2026-10-15',
        basic_salary_amount: 350_000n,
        note: null,
      }),
    ).toEqual({ kind: 'update', id: 'r1', basic_salary_amount: 350_000n, note: null });
  });

  it('a new note on the same amount updates', () => {
    expect(
      planSalarySet(minOpen, {
        effective_from: '2026-09-01',
        basic_salary_amount: 300_000n,
        note: 'Hired',
      }),
    ).toEqual({ kind: 'update', id: 'r1', basic_salary_amount: 300_000n, note: 'Hired' });
  });

  it('keeps amounts as bigint up to the wire ceiling', () => {
    expect(
      planSalarySet(minOpen, {
        effective_from: '2026-09-01',
        basic_salary_amount: 9_007_199_254_740_991n,
      }),
    ).toMatchObject({ kind: 'update', basic_salary_amount: 9_007_199_254_740_991n });
  });
});
