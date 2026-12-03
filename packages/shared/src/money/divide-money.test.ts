import { describe, expect, it } from 'vitest';

import type { Mmk } from './mmk.js';
import { divideMoneyHalfUp, moneyFromWire } from './money.js';

// add-reports-sales task 3.5 / 4.1 — owner RS-M1 = A: the average per visit is a whole kyat, half up
// (16,666.67 → 16,667), the rounding of service charge and tax. CG-MONEY-05: no float.
const mmk = (value: bigint): Mmk => moneyFromWire(Number(value));

describe('divideMoneyHalfUp', () => {
  it('an exact quotient stays: 24,000 ÷ 2 = 12,000', () => {
    expect(divideMoneyHalfUp(mmk(24_000n), 2n)).toBe(12_000n);
  });

  it('27,000 ÷ 3 = 9,000 and 33,000 ÷ 4 = 8,250', () => {
    expect(divideMoneyHalfUp(mmk(27_000n), 3n)).toBe(9_000n);
    expect(divideMoneyHalfUp(mmk(33_000n), 4n)).toBe(8_250n);
  });

  it('50,000 ÷ 3 = 16,666.67 → 16,667', () => {
    expect(divideMoneyHalfUp(mmk(50_000n), 3n)).toBe(16_667n);
  });

  it('rounds at .49 down, at .50 up and at .51 up', () => {
    // 1,001 ÷ 2 = 500.5 → 501; 2,001 ÷ 4 = 500.25 → 500; 2,003 ÷ 4 = 500.75 → 501
    expect(divideMoneyHalfUp(mmk(1_001n), 2n)).toBe(501n);
    expect(divideMoneyHalfUp(mmk(2_001n), 4n)).toBe(500n);
    expect(divideMoneyHalfUp(mmk(2_003n), 4n)).toBe(501n);
    // .49 / .50 / .51 exactly: 49 ÷ 100 = 0.49, 50 ÷ 100 = 0.50, 51 ÷ 100 = 0.51
    expect(divideMoneyHalfUp(mmk(49n), 100n)).toBe(0n);
    expect(divideMoneyHalfUp(mmk(50n), 100n)).toBe(1n);
    expect(divideMoneyHalfUp(mmk(51n), 100n)).toBe(1n);
  });

  it('is null without a visit (a count of 0), never a division by zero', () => {
    expect(divideMoneyHalfUp(mmk(12_000n), 0n)).toBeNull();
  });

  it('a negative total rounds away from zero at the half, as the percent helper does', () => {
    expect(divideMoneyHalfUp(mmk(-1_001n), 2n)).toBe(-501n);
    expect(divideMoneyHalfUp(mmk(-2_001n), 4n)).toBe(-500n);
  });

  it('zero stays 0, never -0', () => {
    expect(divideMoneyHalfUp(mmk(0n), 3n)).toBe(0n);
  });
});
