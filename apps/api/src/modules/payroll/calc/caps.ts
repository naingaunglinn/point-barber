import { type Mmk, maxMoney, subtractMoney, sumMoney } from '@point/shared';

// Net pay never goes below zero (P5-RULE-08 · owner C6 · D-PAYR-04 · D-COM-04 · owner X1 = A). The
// deductions are applied against the remaining gross in one fixed order; computed amounts are capped, an
// amount the admin typed (a MANUAL line or an override of an AUTO line) is never capped, so the caller
// refuses a write whose `net` comes out below 0 (422 `net_negative`, `context.net_amount` = that net).

/** The order of the groups is the order of the rule: (1) … (5). */
export const DeductionGroup = {
  /** LATE, ABSENT, UNPAID_LEAVE — capped at the gross, the excess is not carried. */
  ATTENDANCE: 1,
  /** MANUAL deductions — never capped. */
  MANUAL: 2,
  /** COMMISSION_REVERSAL (this run's reversals plus the carry) — capped, the rest is carried. */
  REVERSAL: 3,
  /** Advance repayments, oldest first — capped, the rest stays on the balance. */
  ADVANCE: 4,
  /** Loan repayments, oldest first — capped, the rest stays on the balance. */
  LOAN: 5,
} as const;
export type DeductionGroup = (typeof DeductionGroup)[keyof typeof DeductionGroup];

export interface DeductionInput {
  readonly id: string;
  readonly group: DeductionGroup;
  /** The computed figure before the cap; for a MANUAL line, its amount. */
  readonly auto: Mmk;
  /** The admin's figure for an AUTO line, or null. */
  readonly override: Mmk | null;
}

export interface CappedLine {
  readonly id: string;
  readonly group: DeductionGroup;
  /** What the line deducts. */
  readonly amount: Mmk;
  /** The capped computed figure of an AUTO line (no override reason needed); null for a MANUAL line. */
  readonly auto_amount: Mmk | null;
  /** True when the cap lowered a computed AUTO line. */
  readonly capped: boolean;
  /** What the line wanted and did not get: carried (reversal), left on the balance (advance, loan), 0 for attendance. */
  readonly left: Mmk;
}

export interface CapResult {
  /** In the order of the input. */
  readonly lines: CappedLine[];
  readonly deduction: Mmk;
  /** Gross minus the deductions; below 0 only when typed amounts exceed the room. */
  readonly net: Mmk;
  /** Some line was capped (the entry warning `capped`). */
  readonly capped: boolean;
}

const ZERO = 0n as Mmk;
const smaller = (a: Mmk, b: Mmk): Mmk => (a <= b ? a : b);

/** Applies the deductions of one entry against its gross in the P5-RULE-08 order. */
export function applyCaps(gross: Mmk, inputs: readonly DeductionInput[]): CapResult {
  const order = inputs
    .map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.group - b.input.group || a.index - b.index);
  const done = new Map<number, CappedLine>();
  let remaining = gross;
  for (const { input, index } of order) {
    let line: CappedLine;
    if (input.group === DeductionGroup.MANUAL) {
      line = {
        id: input.id,
        group: input.group,
        amount: input.auto,
        auto_amount: null,
        capped: false,
        left: ZERO,
      };
    } else {
      const fits = smaller(input.auto, maxMoney(remaining, ZERO));
      const taken = input.override ?? fits;
      line = {
        id: input.id,
        group: input.group,
        amount: taken,
        auto_amount: fits,
        capped: input.override === null && fits < input.auto,
        left:
          input.group === DeductionGroup.ATTENDANCE
            ? ZERO
            : maxMoney(subtractMoney(input.auto, taken), ZERO),
      };
    }
    remaining = subtractMoney(remaining, line.amount);
    done.set(index, line);
  }
  const lines = inputs.map((_, index) => done.get(index) as CappedLine);
  const deduction = sumMoney(lines.map((line) => line.amount));
  return {
    lines,
    deduction,
    net: subtractMoney(gross, deduction),
    capped: lines.some((line) => line.capped),
  };
}
