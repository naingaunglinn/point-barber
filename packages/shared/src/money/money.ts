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
export function chargeOf(base: Mmk, rate_hundredths: bigint): Mmk {
  if (base < 0n) throw new RangeError(`The base of a charge must be ≥ 0, got ${base}`);
  if (rate_hundredths < 0n || rate_hundredths > MAX_RATE_HUNDREDTHS) {
    throw new RangeError(
      `A rate must be from 0 to 10,000 hundredths of a percent, got ${rate_hundredths}`,
    );
  }
  return ((base * rate_hundredths + 5_000n) / 10_000n) as Mmk;
}
