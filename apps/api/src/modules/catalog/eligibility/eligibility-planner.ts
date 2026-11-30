import { type BusinessDate, plusDays } from '@point/shared';

// The write of one (employee, branch, service) pair of P2.ELG.02 as a pure function (add-service-
// eligibility design D3 step 5 · P2-RULE-04 · P2-RULE-06 · owner EL1): the non-archived rows of the pair
// and one item go in, the row changes come out. Never a delete; an earlier row is never re-opened; every
// update and archive precedes the insert, so `eligibility_one_open` never sees two open rows.

export interface EligibilityRowState {
  readonly id: string;
  readonly effective_from: BusinessDate;
  /** null = open. */
  readonly effective_to: BusinessDate | null;
  readonly home_allowed: boolean;
}

export interface EligibilityPlanItem {
  readonly eligible: boolean;
  /** Omitted keeps the current value, false for a new row. */
  readonly home_allowed?: boolean | undefined;
}

export type EligibilityWrite =
  | {
      readonly kind: 'update';
      readonly id: string;
      readonly effective_to: BusinessDate | null;
      readonly home_allowed?: boolean;
    }
  | { readonly kind: 'archive'; readonly id: string }
  | {
      readonly kind: 'insert';
      readonly effective_from: BusinessDate;
      readonly effective_to: BusinessDate | null;
      readonly home_allowed: boolean;
    };

/** The state of the pair on the date, as the audit row records it. */
export interface EligibilityState {
  readonly eligible: boolean;
  readonly home_allowed: boolean;
}

export interface EligibilityPlan {
  readonly writes: readonly EligibilityWrite[];
  readonly before: EligibilityState;
  readonly after: EligibilityState;
}

/** A row is effective on `date` when `from ≤ date ≤ to` (open end = no end; both ends inclusive). */
const effectiveOn = (row: EligibilityRowState, date: BusinessDate): boolean =>
  row.effective_from <= date && (row.effective_to === null || row.effective_to >= date);

/** `rows` = the non-archived rows of the pair; `date` = the request's `effective_from`. */
export function planEligibility(
  rows: readonly EligibilityRowState[],
  item: EligibilityPlanItem,
  date: BusinessDate,
): EligibilityPlan {
  const sorted = [...rows].sort((a, b) => (a.effective_from < b.effective_from ? -1 : 1));
  const current = sorted.find((row) => effectiveOn(row, date));
  const later = sorted.filter((row) => row.effective_from > date);
  const before: EligibilityState = {
    eligible: current !== undefined,
    home_allowed: current?.home_allowed ?? false,
  };

  if (!item.eligible) {
    const writes: EligibilityWrite[] = [];
    if (current !== undefined) {
      writes.push(
        current.effective_from < date
          ? { kind: 'update', id: current.id, effective_to: plusDays(date, -1) }
          : { kind: 'archive', id: current.id },
      );
    }
    for (const row of later) writes.push({ kind: 'archive', id: row.id });
    return { writes, before, after: { eligible: false, home_allowed: false } };
  }

  const home = item.home_allowed ?? current?.home_allowed ?? false;
  const after: EligibilityState = { eligible: true, home_allowed: home };
  if (current !== undefined && current.home_allowed === home) return { writes: [], before, after };
  const next = later[0];
  const effectiveTo = next === undefined ? null : plusDays(next.effective_from, -1);
  if (current?.effective_from === date) {
    return {
      writes: [{ kind: 'update', id: current.id, home_allowed: home, effective_to: effectiveTo }],
      before,
      after,
    };
  }
  const writes: EligibilityWrite[] = [];
  if (current !== undefined) {
    writes.push({ kind: 'update', id: current.id, effective_to: plusDays(date, -1) });
  }
  writes.push({
    kind: 'insert',
    effective_from: date,
    effective_to: effectiveTo,
    home_allowed: home,
  });
  return { writes, before, after };
}
