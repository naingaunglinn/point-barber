import { describe, expect, it } from 'vitest';

import { phoneDigits, phoneSearchDigits } from './phone-search.js';

// add-employee-management task 2.6 — the digit normalisation of the search (design D8).
describe('phone search digits', () => {
  it.each([
    ['09 7800 0010', '95978000010'],
    ['+95 9 7800 0010', '95978000010'],
    ['978000010', '978000010'],
    ['၀၉ ၇၈၀၀ ၀၀၁၀', '95978000010'],
    ['(09) 7800-0010', '95978000010'],
    ['', ''],
  ])('%s → %s', (text, expected) => {
    expect(phoneDigits(text)).toBe(expected);
  });

  it('runs the phone branch from 3 digits of the typed text', () => {
    expect(phoneSearchDigits('ko')).toBeNull();
    expect(phoneSearchDigits('e00')).toBeNull();
    expect(phoneSearchDigits('097')).toBe('9597');
    expect(phoneSearchDigits('+95')).toBeNull();
    expect(phoneSearchDigits('978')).toBe('978');
  });
});
