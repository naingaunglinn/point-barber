import { describe, expect, it } from 'vitest';

import { guardFormula } from './guard-formula.js';

// add-data-export task 2.5 — spec "A text cell that could run as a formula is prefixed" (P8-RULE-08 ·
// ADR-015 decision 5 · CG-SEC-04).
describe('guardFormula', () => {
  it('Scenario: Four hostile names', () => {
    expect(['=1+1', '+959', '-2', '@Ma Su'].map(guardFormula)).toStrictEqual([
      "'=1+1",
      "'+959",
      "'-2",
      "'@Ma Su",
    ]);
  });

  it('prefixes a text that begins with TAB or CR', () => {
    expect(guardFormula('\tcmd')).toBe("'\tcmd");
    expect(guardFormula('\rcmd')).toBe("'\rcmd");
  });

  it('Scenario: A name that only looks similar', () => {
    expect(guardFormula('Ma Su = Ko Phyo')).toBe('Ma Su = Ko Phyo');
    expect(guardFormula('Ko Phyo - Ma Su')).toBe('Ko Phyo - Ma Su');
  });

  it('never changes a number, a boolean, a date or null', () => {
    const day = new Date('2026-10-05T00:00:00Z');
    expect(guardFormula(-3000)).toBe(-3000);
    expect(guardFormula(0)).toBe(0);
    expect(guardFormula(true)).toBe(true);
    expect(guardFormula(day)).toBe(day);
    expect(guardFormula(null)).toBeNull();
  });

  it('leaves an empty text and Myanmar text alone', () => {
    expect(guardFormula('')).toBe('');
    expect(guardFormula('မသီရိ')).toBe('မသီရိ');
  });
});
