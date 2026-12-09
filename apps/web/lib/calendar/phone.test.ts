import { describe, expect, it } from 'vitest';

import { phoneColumnId, swipeStep } from './phone';

// add-booking-calendar task 6.1 — which column a phone shows (owner CAL-2 ★) and the 48 px swipe (design D7).

const COLUMNS = [{ employee_id: 'zin' }, { employee_id: 'aung' }, { employee_id: 'min' }];

describe('add-booking-calendar · phoneColumnId', () => {
  it('Scenario: Ko Aung opens on his own column', () => {
    expect(phoneColumnId(COLUMNS, null, 'aung')).toBe('aung');
  });
  it('Scenario: Ma Hnin has no column — the first in order', () => {
    expect(phoneColumnId(COLUMNS, null, 'hnin')).toBe('zin');
    expect(phoneColumnId(COLUMNS, null, null)).toBe('zin');
  });
  it('Scenario: a chip the user pressed wins while it is still a column', () => {
    expect(phoneColumnId(COLUMNS, 'min', 'aung')).toBe('min');
    expect(phoneColumnId(COLUMNS, 'gone', 'aung')).toBe('aung');
  });
  it('Scenario: no column, no id', () => {
    expect(phoneColumnId([], null, 'aung')).toBeNull();
  });
});

describe('add-booking-calendar · swipeStep', () => {
  it('Scenario: 48 px to the left is the next day, to the right the previous day', () => {
    expect(swipeStep(-48, 0)).toBe(1);
    expect(swipeStep(48, 0)).toBe(-1);
  });
  it('Scenario: 47 px, or a swipe more vertical than horizontal, moves nothing', () => {
    expect(swipeStep(-47, 0)).toBe(0);
    expect(swipeStep(-60, 80)).toBe(0);
    expect(swipeStep(-60, 60)).toBe(0);
  });
});
