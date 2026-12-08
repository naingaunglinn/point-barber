import {
  type BusinessDate,
  EmployeeStatus,
  type Mmk,
  PayrollLineKind,
  PayrollLineSource,
  PayrollSystemCode,
  negateMoney,
  subtractMoney,
  sumMoney,
} from '@point/shared';

import type { ActiveAssignment } from '../../commission/index.js';
import type { SaleServiceLine } from '../inputs/payroll-input-ports.js';
import { SalaryProration } from '../salaries/salary-proration.js';
import { type DeductionInput, DeductionGroup, applyCaps } from './caps.js';
import { commissionResults } from './commission-results.js';
import { earnLineCommissions } from './largest-remainder.js';
import {
  type OriginalEarnLine,
  type RefundCandidate,
  type ResultWithReversals,
  type ReversalLine,
  attachReversals,
  reversalLines,
} from './reversal.js';

// The engine of Calculate, part 1 (add-payroll-runs design D2 · P5-RULE-06 · tasks 3.3, 3.10, 3.11, 3.13):
// who gets an entry, the BASIC line, the commission results with their EARN and REVERSAL lines, the
// COMMISSION lines, the COMMISSION_REVERSAL line with the carry, the MANUAL lines and overrides kept from the
// run being rebuilt, and the totals. Pure and bigint only: no database call, no clock, no id (the service
// gives ids when it writes). Attendance, receivables and the other warnings come with part 2.

export interface Category {
  readonly id: string;
  readonly sort_order: number;
  readonly name_mm: string;
  readonly name_en: string | null;
}

/** A MANUAL line of the run being rebuilt; it survives unchanged (same id, text and amount). */
export interface SavedManualLine {
  readonly id: string;
  readonly employee_id: string;
  readonly category_id: string;
  readonly kind: number;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly amount: bigint;
  readonly sort_order: number;
  readonly created_at: Date;
}

/** An override of an AUTO line; `ref` is the assignment (COMMISSION), the receivable (ADVANCE / LOAN) or ''. */
export interface SavedOverride {
  readonly employee_id: string;
  readonly category_id: string;
  readonly ref: string;
  readonly amount: bigint;
  readonly auto_amount: bigint;
  readonly override_reason: string;
  readonly override_by_user_id: string;
}

export interface SavedWork {
  readonly manual: readonly SavedManualLine[];
  readonly overrides: readonly SavedOverride[];
}

export interface SalaryInput {
  readonly employee_id: string;
  readonly basic_salary_amount: Mmk;
  readonly effective_from: BusinessDate;
  readonly effective_to: BusinessDate | null;
}

export interface EngineInput {
  readonly period: { readonly start: BusinessDate; readonly end: BusinessDate };
  /** The system categories by `system_code`. */
  readonly categories: ReadonlyMap<number, Category>;
  readonly salaries: readonly SalaryInput[];
  readonly assignments: readonly ActiveAssignment[];
  readonly lines: readonly SaleServiceLine[];
  readonly refunds: readonly RefundCandidate[];
  readonly originals: readonly OriginalEarnLine[];
  /** Refund items a REVERSAL of another run already holds. */
  readonly reversed: ReadonlySet<string>;
  /** Employees with an attendance record or an OPEN / CONFIRMED exception in the period. */
  readonly attendance_employees: ReadonlySet<string>;
  /** `reversal_outstanding` per employee (runs in status 3 – 5), above 0 only. */
  readonly carry: ReadonlyMap<string, bigint>;
  /** `employees.status` of every employee a source names. */
  readonly statuses: ReadonlyMap<string, number>;
  readonly saved: SavedWork;
}

export interface LineDraft {
  readonly category_id: string;
  readonly kind: number;
  readonly source: number;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly amount: bigint;
  readonly auto_amount: bigint | null;
  readonly override_reason: string | null;
  readonly override_by_user_id: string | null;
  /** The assignment of the commission result the line hangs on (COMMISSION, COMMISSION_REVERSAL), or null. */
  readonly result_assignment_id: string | null;
  readonly sort_order: number;
  /** A MANUAL line keeps its id and `created_at`. */
  readonly keep: { readonly id: string; readonly created_at: Date } | null;
}

export interface EntryDraft {
  readonly employee_id: string;
  readonly basic_salary_amount: bigint;
  readonly lines: readonly LineDraft[];
  readonly gross_amount: bigint;
  readonly deduction_amount: bigint;
  readonly net_amount: bigint;
  readonly no_salary: boolean;
  readonly capped: boolean;
  readonly resigned: boolean;
  readonly override_stale: boolean;
}

export interface ResultDraft extends ResultWithReversals {
  /** The commission of each of `earn_lines` (largest remainder, Σ = `commission_amount`). */
  readonly earn_commissions: readonly bigint[];
}

export interface EngineOutput {
  readonly entries: readonly EntryDraft[];
  readonly results: readonly ResultDraft[];
  /** Reversals of an employee who has another assignment in the period but not the original one: not written. */
  readonly unattached: readonly ReversalLine[];
  /** Employees whose override found no line to land on (run warning `override_dropped`). */
  readonly override_dropped: readonly string[];
  readonly override_stale: readonly string[];
}

const ZERO = 0n as Mmk;
const keyOf = (employee: string, category: string, ref: string): string =>
  `${employee}|${category}|${ref}`;

/** Employees with an entry (P5-RULE-06 #2): a carry alone gives an entry only to an ACTIVE employee. */
export function entryEmployees(
  input: EngineInput,
  results: readonly ResultWithReversals[],
): string[] {
  const ids = new Set<string>();
  for (const row of input.salaries) ids.add(row.employee_id);
  for (const assignment of input.assignments) ids.add(assignment.employee_id);
  for (const line of input.lines) ids.add(line.employee_id);
  for (const id of input.attendance_employees) ids.add(id);
  for (const result of results) if (result.reversals.length > 0) ids.add(result.employee_id);
  for (const line of input.saved.manual) ids.add(line.employee_id);
  for (const [id, amount] of input.carry) {
    if (amount > 0n && input.statuses.get(id) === EmployeeStatus.ACTIVE) ids.add(id);
  }
  return [...ids].sort();
}

export function calculate(input: EngineInput): EngineOutput {
  const { period } = input;
  const reversals = reversalLines(input.refunds, input.originals, period, input.reversed);
  const attached = attachReversals(
    commissionResults(input.assignments, input.lines, period),
    reversals,
    period,
  );
  const results: ResultDraft[] = attached.results.map((result) => ({
    ...result,
    earn_commissions: earnLineCommissions(result.commission_amount, result.earn_lines),
  }));
  const overrides = new Map(
    input.saved.overrides.map((saved) => [
      keyOf(saved.employee_id, saved.category_id, saved.ref),
      saved,
    ]),
  );
  const matched = new Set<string>();
  const entries = entryEmployees(input, results).map((employee) =>
    entryOf(input, employee, results, overrides, matched),
  );
  const dropped = [...overrides]
    .filter(([key]) => !matched.has(key))
    .map(([, saved]) => saved.employee_id);
  return {
    entries: entries.map(({ entry }) => entry),
    results,
    unattached: attached.unattached,
    override_dropped: [...new Set(dropped)].sort(),
    override_stale: entries
      .filter(({ entry }) => entry.override_stale)
      .map(({ entry }) => entry.employee_id),
  };
}

function entryOf(
  input: EngineInput,
  employee: string,
  results: readonly ResultDraft[],
  overrides: ReadonlyMap<string, SavedOverride>,
  matched: Set<string>,
): { entry: EntryDraft } {
  let stale = false;
  const categoryOf = (code: number): Category => {
    const category = input.categories.get(code);
    if (category === undefined) throw new Error(`system payroll category ${code} is missing`);
    return category;
  };
  /** The line of an AUTO figure, with the admin's override re-applied by key (D-PAYR-05). */
  const autoLine = (
    category: Category,
    kind: number,
    ref: string,
    auto: bigint,
    link: string | null,
  ): LineDraft => {
    const key = keyOf(employee, category.id, ref);
    const saved = overrides.get(key);
    if (saved !== undefined) matched.add(key);
    const kept = saved !== undefined && saved.amount !== auto ? saved : null;
    if (saved !== undefined && saved.auto_amount !== auto) stale = true;
    return {
      category_id: category.id,
      kind,
      source: PayrollLineSource.AUTO,
      description_mm: category.name_mm,
      description_en: category.name_en,
      amount: kept?.amount ?? auto,
      auto_amount: auto,
      override_reason: kept?.override_reason ?? null,
      override_by_user_id: kept?.override_by_user_id ?? null,
      result_assignment_id: link,
      sort_order: category.sort_order * 10,
      keep: null,
    };
  };
  const rows = input.salaries.filter((salary) => salary.employee_id === employee);
  const basic = SalaryProration.basicFor(rows, input.period);
  const own = results.filter((result) => result.employee_id === employee);
  const earnings: LineDraft[] = [
    autoLine(categoryOf(PayrollSystemCode.BASIC), PayrollLineKind.EARNING, '', basic, null),
    ...own.map((result) =>
      autoLine(
        categoryOf(PayrollSystemCode.COMMISSION),
        PayrollLineKind.EARNING,
        result.assignment_id,
        result.commission_amount,
        result.assignment_id,
      ),
    ),
  ];
  const manual = input.saved.manual
    .filter((line) => line.employee_id === employee)
    .map((line): LineDraft => ({
      category_id: line.category_id,
      kind: line.kind,
      source: PayrollLineSource.MANUAL,
      description_mm: line.description_mm,
      description_en: line.description_en,
      amount: line.amount,
      auto_amount: null,
      override_reason: null,
      override_by_user_id: null,
      result_assignment_id: null,
      sort_order: line.sort_order,
      keep: { id: line.id, created_at: line.created_at },
    }));
  const lines = [...earnings, ...manual.filter((line) => line.kind === PayrollLineKind.EARNING)];
  const gross = sumMoney(lines.map((line) => line.amount as Mmk));

  // The carry: this run's REVERSALs (positive) plus what earlier runs left outstanding (P5-RULE-02 Carry).
  const reversed = sumMoney(
    own.flatMap((result) =>
      result.reversals.map((line) => negateMoney(line.commission_amount as Mmk)),
    ),
  );
  const owed = sumMoney([reversed, (input.carry.get(employee) ?? ZERO) as Mmk]);
  const holder = own.find((result) => result.reversals.length > 0);
  const deductions: DeductionInput[] = [];
  const manualDeductions = manual.filter((line) => line.kind === PayrollLineKind.DEDUCTION);
  for (const [index, line] of manualDeductions.entries()) {
    deductions.push({
      id: String(index),
      group: DeductionGroup.MANUAL,
      auto: line.amount as Mmk,
      override: null,
    });
  }
  const reversalCategory = categoryOf(PayrollSystemCode.COMMISSION_REVERSAL);
  const hasReversalLine = holder !== undefined || owed > 0n;
  const saved = overrides.get(keyOf(employee, reversalCategory.id, ''));
  if (hasReversalLine) {
    deductions.push({
      id: 'reversal',
      group: DeductionGroup.REVERSAL,
      auto: owed as Mmk,
      override: saved === undefined ? null : (saved.amount as Mmk),
    });
  }
  const capped = applyCaps(gross as Mmk, deductions);
  const deductionLines = [...manualDeductions];
  if (hasReversalLine) {
    const result = capped.lines.at(-1);
    if (result === undefined) throw new Error('the reversal line is missing from the caps');
    deductionLines.push(
      autoLine(
        reversalCategory,
        PayrollLineKind.DEDUCTION,
        '',
        result.auto_amount ?? ZERO,
        holder?.assignment_id ?? null,
      ),
    );
  }
  const deduction = sumMoney(deductionLines.map((line) => line.amount as Mmk));
  return {
    entry: {
      employee_id: employee,
      basic_salary_amount: basic,
      lines: [...lines, ...deductionLines],
      gross_amount: gross,
      deduction_amount: deduction,
      net_amount: subtractMoney(gross as Mmk, deduction as Mmk),
      no_salary: rows.length === 0,
      capped: capped.capped,
      resigned: input.statuses.get(employee) !== EmployeeStatus.ACTIVE,
      override_stale: stale,
    },
  };
}
