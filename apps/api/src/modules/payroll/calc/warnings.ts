import { PayrollWarningCode } from '@point/shared';

// The run and entry warnings of Calculate (P5-RULE-06 #7 · "The run lists its warnings by code"): pure
// functions of facts the calculation already holds. `stale` is read live from the fingerprint and
// `period_gap` belongs to Create, so neither is built here.

export interface Warning {
  readonly code: PayrollWarningCode;
  readonly params: Record<string, unknown>;
}

export interface EntryWarningFacts {
  readonly employee_id: string;
  /** OPEN LATE, EARLY_LEAVE and ABSENT exceptions of this employee in the period (INCOMPLETE is not). */
  readonly open_exceptions: number;
  readonly no_salary: boolean;
  readonly capped: boolean;
  readonly override_stale: boolean;
  readonly override_dropped: boolean;
  /** The employee's status is not ACTIVE. */
  readonly resigned: boolean;
}

export interface WarningFacts {
  readonly period_end: string;
  /** Today in Myanmar time, `YYYY-MM-DD`. */
  readonly today: string;
  readonly entries: readonly EntryWarningFacts[];
  /** PENDING leaves overlapping the period. */
  readonly pending_leaves: number;
  /** Non-ACTIVE employees (with or without an entry) and what they still owe after this run. */
  readonly leavers: readonly { readonly employee_id: string; readonly outstanding: bigint }[];
  /** `ClosingGate.openDays`; null when no gate is registered (row 44), which omits the warning. */
  readonly closings_open: readonly { branch_id: string; dates: string[] }[] | null;
  readonly reopened_not_recalculated: boolean;
}

const sorted = (ids: readonly string[]): string[] => [...ids].sort();

/** The warnings of the run, in the order the spec lists them; a code with nothing to say is absent. */
export function runWarnings(facts: WarningFacts): Warning[] {
  const out: Warning[] = [];
  const count = facts.entries.reduce((sum, entry) => sum + entry.open_exceptions, 0);
  if (count > 0) out.push({ code: PayrollWarningCode.OPEN_EXCEPTIONS, params: { count } });
  if (facts.closings_open !== null && facts.closings_open.length > 0) {
    out.push({ code: PayrollWarningCode.CLOSINGS_OPEN, params: { items: facts.closings_open } });
  }
  if (facts.period_end >= facts.today) {
    out.push({ code: PayrollWarningCode.PERIOD_NOT_ENDED, params: {} });
  }
  const listed = (code: PayrollWarningCode, pick: (entry: EntryWarningFacts) => boolean) => {
    const employees = sorted(facts.entries.filter(pick).map((entry) => entry.employee_id));
    if (employees.length > 0) out.push({ code, params: { employees } });
  };
  listed(PayrollWarningCode.NO_SALARY, (entry) => entry.no_salary);
  listed(PayrollWarningCode.CAPPED, (entry) => entry.capped);
  const left = sorted(
    facts.leavers.filter((leaver) => leaver.outstanding > 0n).map((leaver) => leaver.employee_id),
  );
  if (left.length > 0)
    out.push({ code: PayrollWarningCode.EMPLOYEES_LEFT, params: { employees: left } });
  if (facts.pending_leaves > 0) {
    out.push({ code: PayrollWarningCode.PENDING_LEAVES, params: { count: facts.pending_leaves } });
  }
  listed(PayrollWarningCode.OVERRIDE_DROPPED, (entry) => entry.override_dropped);
  listed(PayrollWarningCode.OVERRIDE_STALE, (entry) => entry.override_stale);
  if (facts.reopened_not_recalculated) {
    out.push({ code: PayrollWarningCode.REOPENED_NOT_RECALCULATED, params: {} });
  }
  return out;
}

/** The warnings of one entry: only `open_exceptions`, `capped`, `no_salary`, `override_stale`, `resigned`. */
export function entryWarnings(entry: EntryWarningFacts): Warning[] {
  const out: Warning[] = [];
  if (entry.open_exceptions > 0) {
    out.push({
      code: PayrollWarningCode.OPEN_EXCEPTIONS,
      params: { count: entry.open_exceptions },
    });
  }
  if (entry.capped) out.push({ code: PayrollWarningCode.CAPPED, params: {} });
  if (entry.no_salary) out.push({ code: PayrollWarningCode.NO_SALARY, params: {} });
  if (entry.override_stale) out.push({ code: PayrollWarningCode.OVERRIDE_STALE, params: {} });
  if (entry.resigned) out.push({ code: PayrollWarningCode.RESIGNED, params: {} });
  return out;
}
