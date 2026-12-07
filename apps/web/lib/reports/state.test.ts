import { describe, expect, it } from 'vitest';

import { ALL_BRANCHES } from '@point/ui';

import { catalogueOf } from '../../test/report-fixtures';
import { defaultRange, queryOf, rangeOfPreset, searchOf, stateFromSearch } from './state';

// add-reports-sales task 9.2 (tests first — date rules) — the range a report opens on, its end never after today
// (reading 14), and the address that round-trips the state (spec "Reload keeps the filters").
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const item = (key: string) => {
  const found = catalogueOf().items.find((entry) => entry.key === key);
  if (found === undefined) throw new Error(key);
  return found;
};

describe('rangeOfPreset', () => {
  it('This month on 05/Oct ends today, not on 31/Oct', () => {
    expect(rangeOfPreset('thisMonth', '2026-10-05')).toStrictEqual({
      from: '2026-10-01',
      to: '2026-10-05',
    });
  });
  it('This week on Monday 05/Oct is the single day, on Wednesday it ends that day', () => {
    expect(rangeOfPreset('thisWeek', '2026-10-05')).toStrictEqual({
      from: '2026-10-05',
      to: '2026-10-05',
    });
    expect(rangeOfPreset('thisWeek', '2026-10-07')).toStrictEqual({
      from: '2026-10-05',
      to: '2026-10-07',
    });
  });
  it('Last month and Yesterday end before today and are untouched', () => {
    expect(rangeOfPreset('lastMonth', '2026-10-05')).toStrictEqual({
      from: '2026-09-01',
      to: '2026-09-30',
    });
    expect(rangeOfPreset('yesterday', '2026-10-05')).toStrictEqual({
      from: '2026-10-04',
      to: '2026-10-04',
    });
  });
  it('the catalogue preset opens ② on Today and ① on This month (AD-RPT-02)', () => {
    expect(defaultRange(item('barber_performance'), '2026-10-05')).toStrictEqual({
      from: '2026-10-05',
      to: '2026-10-05',
    });
    expect(defaultRange(item('sales'), '2026-10-05')).toStrictEqual({
      from: '2026-10-01',
      to: '2026-10-05',
    });
  });
});

describe('the address', () => {
  it('opens on the default range with every branch for a company-scope caller', () => {
    const state = stateFromSearch(
      new URLSearchParams(''),
      item('barber_performance'),
      '2026-10-05',
      [B3],
      true,
    );
    expect(state).toMatchObject({
      from: '2026-10-05',
      to: '2026-10-05',
      branch: ALL_BRANCHES,
      compare: false,
      filters: {},
    });
  });

  it('round-trips range, branch, compare, filters, detail and sort', () => {
    const search = new URLSearchParams(
      `from=2026-10-04&to=2026-10-05&branch_id=${B3}&compare=true&discount_code_id=a&discount_code_id=b&employee_id=c&detail=refunds&sort=-amount&other=1`,
    );
    const state = stateFromSearch(search, item('discounts_refunds'), '2026-10-05', [B3], true);
    expect(state).toMatchObject({
      from: '2026-10-04',
      to: '2026-10-05',
      branch: B3,
      compare: true,
      filters: { discount_code_id: ['a', 'b'], employee_id: ['c'] },
      detail: 'refunds',
      sort: '-amount',
    });
    const again = searchOf(state, new URLSearchParams('other=1'));
    expect(again.toString()).toBe(
      `other=1&from=2026-10-04&to=2026-10-05&branch_id=${B3}&compare=true&discount_code_id=a&discount_code_id=b&employee_id=c&detail=refunds&sort=-amount`,
    );
  });

  it('drops a branch outside the grant, a filter or a detail the report does not know', () => {
    const search = new URLSearchParams('branch_id=elsewhere&group_by=day&detail=nonsense');
    const state = stateFromSearch(search, item('barber_performance'), '2026-10-05', [B3], false);
    expect(state.branch).toBe(ALL_BRANCHES);
    expect(state.filters).toStrictEqual({});
    expect(state.detail).toBeUndefined();
  });

  it('a branch-scope caller with two branches opens on the first, not on "all"', () => {
    const state = stateFromSearch(
      new URLSearchParams(''),
      item('barber_performance'),
      '2026-10-05',
      [B3, 'b1'],
      false,
    );
    expect(state.branch).toBe(B3);
  });

  it('the request carries the cursor only with a detail and never the preset', () => {
    const state = stateFromSearch(
      new URLSearchParams('detail=visits'),
      item('barber_performance'),
      '2026-10-05',
      [B3],
      true,
    );
    expect(queryOf(state, 'abc')).toBe('from=2026-10-05&to=2026-10-05&detail=visits&cursor=abc');
    expect(queryOf({ ...state, detail: undefined }, 'abc')).toBe('from=2026-10-05&to=2026-10-05');
  });
});
