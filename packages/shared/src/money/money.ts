import { normalizeDigits } from '../text/digits.js';
import type { Mmk } from './mmk.js';

// The one money module (CG-MONEY-02 · add-shared-ui-components design D4): parsing what a person
// typed, the wire conversion of `_amount` fields (API-DATA-02) and sums. Money never passes
// through a float.

const MAX_WIRE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_WIRE = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * The largest cash change of a non-cash over-transfer: 10,000 Ks (owner 01/Nov/2026 sheet WR1 · D-PAY-05 ·
 * API Part 4 v1.4 P4-RULE-10 #12). A named constant, not a settings key: FINISH refuses a larger change
 * with 422 `change_too_large`, and the checkout shows no "Change to return" above it.
 */
export const MAX_OVER_TRANSFER_CHANGE_AMOUNT = 10_000n as Mmk;

/** Digits with optional single comma or space separators: `7,000`, `7000`, `7 000`. */
const AMOUNT_TEXT = /^\d+(?:[, ]\d+)*$/;

/**
 * Whole kyats from typed or pasted text (AD-FORM-11): `7,000`, `7000`, `7 000` and `၇,၀၀၀` give
 * 7000; empty text gives null (not 0); a decimal point, a sign or a letter gives `amount_invalid`.
 */
export function parseMoneyInput(text: string): Mmk | null | 'amount_invalid' {
  const trimmed = normalizeDigits(text).trim();
  if (trimmed === '') return null;
  if (!AMOUNT_TEXT.test(trimmed)) return 'amount_invalid';
  return BigInt(trimmed.replace(/[, ]/g, '')) as Mmk;
}

/** The JSON integer of an `_amount` field → Mmk; throws unless it is a safe integer. */
export function moneyFromWire(amount: number): Mmk {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`An amount on the wire must be a safe integer, got ${amount}`);
  }
  return BigInt(amount) as Mmk;
}

/** Mmk → the JSON integer of an `_amount` field; throws outside the safe-integer range. */
export function moneyToWire(amount: Mmk): number {
  if (amount > MAX_WIRE || amount < MIN_WIRE) {
    throw new RangeError(`The amount ${amount} is outside the safe-integer range of the wire`);
  }
  return Number(amount);
}

/** The sum of whole-kyat amounts (5,000 + 6,000 = 11,000). */
export function sumMoney(amounts: readonly Mmk[]): Mmk {
  return amounts.reduce<bigint>((total, amount) => total + amount, 0n) as Mmk;
}

/** The difference of two amounts; negative when `b` is larger (8,000 − 10,000 = −2,000). */
export function subtractMoney(a: Mmk, b: Mmk): Mmk {
  return (a - b) as Mmk;
}

/**
 * A line total: the unit amount times a whole quantity (2,000 × 3 = 6,000). Throws unless the
 * quantity is a non-negative safe integer — a quantity is a count, never a fraction.
 */
export function multiplyMoney(amount: Mmk, quantity: number): Mmk {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`A quantity must be a whole number ≥ 0, got ${quantity}`);
  }
  return (amount * BigInt(quantity)) as Mmk;
}

/** The larger of two amounts — `maxMoney(total − paid, 0)` is the remaining amount. */
export function maxMoney(a: Mmk, b: Mmk): Mmk {
  return a >= b ? a : b;
}

/** The amount with the opposite sign — a deduction shown as `-1,000 Ks` (a receipt's discount line). */
export function negateMoney(amount: Mmk): Mmk {
  return -amount as Mmk;
}

/** The smaller of two amounts — a discount is cut to the eligible amount with `minMoney(discount, eligible)`. */
export function minMoney(a: Mmk, b: Mmk): Mmk {
  return a <= b ? a : b;
}

/** The rounding units of `sales.discount_round_to_amount` (design D12 · owner B6). */
export const DISCOUNT_ROUND_TO_CHOICES = [1, 50, 100, 500] as const;

/**
 * A percent of an amount, rounded to the nearest multiple of `roundTo`, a tie going up (P4-RULE-06 ·
 * design D4): `floor((amount × percent + 50 × R) / (100 × R)) × R`, bigint division of a non-negative
 * number. 11,000 at 15 % → 1,650 → 1,700 (R = 100). Throws unless `roundTo` is 1, 50, 100 or 500 and
 * `percent` is a whole number of 0 – 100.
 */
export function percentOfRounded(amount: Mmk, percent: number, roundTo: number): Mmk {
  if (!DISCOUNT_ROUND_TO_CHOICES.some((choice) => choice === roundTo)) {
    throw new RangeError(`The rounding unit must be 1, 50, 100 or 500, got ${roundTo}`);
  }
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`A percent must be a whole number of 0 – 100, got ${percent}`);
  }
  if (amount < 0n)
    throw new RangeError(`An amount to take a percent of must be ≥ 0, got ${amount}`);
  const unit = BigInt(roundTo);
  return (((amount * BigInt(percent) + 50n * unit) / (100n * unit)) * unit) as Mmk;
}

/**
 * Splits `total` over `weights` by the largest-remainder method (P4-RULE-06 · D-PAY-04 · design D4):
 * each share starts at floor(total × w / W), the kyats left over go one each to the largest remainders,
 * a tie to the lower index. Σ shares = total; every share is within 1 kyat of the exact proportion.
 * Weights are ≥ 0; all-zero weights (or none) share nothing, which needs `total` = 0.
 */
export function allocateLargestRemainder(total: Mmk, weights: readonly Mmk[]): Mmk[] {
  if (total < 0n || weights.some((weight) => weight < 0n)) {
    throw new RangeError('A total and its weights must be ≥ 0');
  }
  const sum = sumMoney(weights);
  if (sum === 0n) {
    if (total !== 0n) throw new RangeError('A total above 0 needs a weight above 0');
    return weights.map(() => 0n as Mmk);
  }
  const shares = weights.map((weight) => (total * weight) / sum);
  const rests = weights.map((weight) => (total * weight) % sum);
  let left = total - shares.reduce((a, b) => a + b, 0n);
  const order = weights
    .map((_, index) => index)
    .sort((a, b) => {
      const rest = rests[a] as bigint;
      const other = rests[b] as bigint;
      if (rest === other) return a - b;
      return rest > other ? -1 : 1;
    });
  for (const index of order) {
    if (left === 0n) break;
    shares[index] = (shares[index] as bigint) + 1n;
    left -= 1n;
  }
  return shares as Mmk[];
}

const MAX_RATE_HUNDREDTHS = 10_000n;

/**
 * A rate in hundredths of a percent from a whole percent (10 % → 1,000n, 100 % → 10,000n). Throws unless the
 * percent is a whole number from 0 to 100 (TS-2 = A — add-tax-service-charge design D1).
 */
export function ratePercentToHundredths(percent: number): bigint {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`A rate must be a whole percent from 0 to 100, got ${percent}`);
  }
  return BigInt(percent) * 100n;
}

/**
 * A percentage of a whole-kyat amount, rounded half up to the whole kyat with integer arithmetic only
 * (D-PAY-08 · P4-RULE-06 · add-tax-service-charge design D1): `(base × rate + 5,000) / 10,000`, where the
 * rate is in hundredths of a percent (1,000n = 10 %). 12,100 at 500 → 605; 11,550 at 500 → 578 (577.5 up).
 * Throws unless the base is ≥ 0 and the rate is from 0 to 10,000.
 */
export function chargeOf(base: Mmk, rateHundredths: bigint): Mmk {
  if (base < 0n) throw new RangeError(`The base of a charge must be ≥ 0, got ${base}`);
  if (rateHundredths < 0n || rateHundredths > MAX_RATE_HUNDREDTHS) {
    throw new RangeError(
      `A rate must be from 0 to 10,000 hundredths of a percent, got ${rateHundredths}`,
    );
  }
  return ((base * rateHundredths + 5_000n) / 10_000n) as Mmk;
}

/**
 * `total ÷ count` as a whole kyat, half up (16,666.67 → 16,667) — the average per visit of reports ① and ②
 * (add-reports-sales owner RS-M1 = A · CG-MONEY-05), on integers, never a float. Null when `count` is 0
 * ("no visit, no average"). A negative total (a refund larger than the period's sales) rounds away from
 * zero at the half, as `changePercent` does. The rule ID goes at the call site.
 */
export function divideMoneyHalfUp(total: Mmk, count: bigint): Mmk | null {
  if (count <= 0n) return null;
  const negative = total < 0n;
  const top = negative ? -total : total;
  let quotient = top / count;
  if (2n * (top % count) >= count) quotient += 1n;
  return (negative && quotient !== 0n ? -quotient : quotient) as Mmk;
}
