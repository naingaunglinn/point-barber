import { describe, expect, it } from 'vitest';

import { optionLabel } from './option-label.js';

// add-option-services task 1.1 — P2.OPT.03 · D-DB-04 · AD-RCPT-01.
describe('optionLabel', () => {
  const black = { name_mm: 'အနက်', name_en: 'Black' };
  const short = { name_mm: 'တို', name_en: 'Short' };

  it('Scenario: one value', () => {
    expect(optionLabel([black], 'en')).toBe('Black');
    expect(optionLabel([black], 'my')).toBe('အနက်');
  });

  it('Scenario: two values joined by " · " in the order given', () => {
    expect(optionLabel([black, short], 'en')).toBe('Black · Short');
    expect(optionLabel([black, short], 'my')).toBe('အနက် · တို');
  });

  it('Scenario: a value without name_en falls back to its Myanmar name, per value', () => {
    expect(optionLabel([black, { name_mm: 'တို', name_en: null }], 'en')).toBe('Black · တို');
    expect(optionLabel([black, { name_mm: 'တို', name_en: '  ' }], 'en')).toBe('Black · တို');
  });

  it('is empty without values', () => {
    expect(optionLabel([], 'en')).toBe('');
  });
});
