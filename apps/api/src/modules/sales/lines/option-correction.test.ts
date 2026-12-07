import { describe, expect, it } from 'vitest';

import { optionCorrectionPath } from './option-correction.js';

// add-option-services task 5.3 — the correction path of design D8 (P4-RULE-01 · OS-2).
describe('optionCorrectionPath', () => {
  it('35,000 against a line of 25,000 is an undercharge: difference_sale', () => {
    expect(optionCorrectionPath(35000n, 25000n)).toBe('difference_sale');
  });

  it('25,000 against a line of 35,000 is an overcharge: refund', () => {
    expect(optionCorrectionPath(25000n, 35000n)).toBe('refund');
  });

  it('an equal price offers no path', () => {
    expect(optionCorrectionPath(25000n, 25000n)).toBeNull();
  });

  it('a combination without a price offers no path', () => {
    expect(optionCorrectionPath(null, 25000n)).toBeNull();
  });
});
