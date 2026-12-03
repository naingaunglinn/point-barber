import { businessDateOf } from '@point/shared';

// planSalarySet — the pure algorithm of "set a salary" (add-salaries-pay-tab design D3 · P5-RULE-03 ·
// P5-RULE-04 · D-PAYR-02). The service locks the employee's rows, calls this and writes the plan.
// Dates are Myanmar calendar dates `YYYY-MM-DD` (D-PLT-15); amounts are whole MMK as bigint (D-PLT-04).

export interface SalaryRowView {
  readonly id: string;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly basic_salary_amount: bigint;
  readonly note: string | null;
}

export interface SalarySetInput {
  readonly effective_from: string;
  readonly basic_salary_amount: bigint;
  /** `undefined` keeps the stored note; `null` clears it. */
  readonly note?: string | null | undefined;
}

export type SalarySetPlan =
  | { readonly kind: 'noop' }
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly basic_salary_amount: bigint;
      readonly note: string | null;
    }
  | {
      readonly kind: 'insert';
      readonly effective_to: string | null;
      readonly closePrevious: { readonly id: string; readonly effective_to: string } | null;
    };

/** The calendar day before `YYYY-MM-DD`, by UTC arithmetic (no zone is involved in a plain date). */
export function dayBefore(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return businessDateOf(date);
}

/**
 * `rows` are the employee's non-archived rows ordered by `effective_from` (dates compare as text).
 * - the same `effective_from` → `update` (the row keeps its `effective_to`), `noop` when nothing differs;
 * - otherwise → `insert`: the row in force on the date is closed the day before (unless it already
 *   ended earlier, a gap), and the new row ends the day before the next later row, or stays open.
 */
export function planSalarySet(
  rows: readonly SalaryRowView[],
  input: SalarySetInput,
): SalarySetPlan {
  const same = rows.find((row) => row.effective_from === input.effective_from);
  if (same !== undefined) {
    const note = input.note === undefined ? same.note : input.note;
    if (same.basic_salary_amount === input.basic_salary_amount && same.note === note) {
      return { kind: 'noop' };
    }
    return { kind: 'update', id: same.id, basic_salary_amount: input.basic_salary_amount, note };
  }
  const earlier = rows.filter((row) => row.effective_from < input.effective_from);
  const containing = earlier.length === 0 ? undefined : earlier[earlier.length - 1];
  const next = rows.find((row) => row.effective_from > input.effective_from);
  const inForce =
    containing !== undefined &&
    (containing.effective_to === null || containing.effective_to >= input.effective_from);
  return {
    kind: 'insert',
    effective_to: next === undefined ? null : dayBefore(next.effective_from),
    closePrevious: inForce
      ? { id: containing.id, effective_to: dayBefore(input.effective_from) }
      : null,
  };
}
