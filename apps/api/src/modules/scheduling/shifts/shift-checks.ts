import type { AssignmentPeriod } from '../../people/index.js';

// The checks of a single-day shift write that need no database (add-schedule-roster design D3 step 8 ·
// P2-RULE-07 · D-SCH-02 · owner PT4): the assignment of the branch on the date, and the cross-branch gap
// to the employee's other active shifts of that date.

/** A shift (or a candidate) as the gap rule sees it. */
export interface ShiftSpan {
  readonly id: string;
  readonly branch_id: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
}

export interface GapFailure {
  readonly needed: number;
  readonly actual: number;
  /** The id of the existing shift the gap is measured from. */
  readonly after_segment: string;
}

const MINUTE = 60_000;

/**
 * The first (by start) other shift at a different branch that lies fewer than `needed` minutes from
 * `candidate`; null when every one is far enough. Shifts at the same branch may touch. A shift that
 * overlaps the candidate is left to the database EXCLUDE (409 `shift_overlap`).
 */
export function crossBranchGap(
  candidate: ShiftSpan,
  others: readonly ShiftSpan[],
  needed: number,
): GapFailure | null {
  const ordered = [...others].sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime());
  for (const other of ordered) {
    if (other.branch_id === candidate.branch_id || other.id === candidate.id) continue;
    const overlaps = candidate.starts_at < other.ends_at && other.starts_at < candidate.ends_at;
    if (overlaps) continue;
    const actual =
      other.ends_at <= candidate.starts_at
        ? (candidate.starts_at.getTime() - other.ends_at.getTime()) / MINUTE
        : (other.starts_at.getTime() - candidate.ends_at.getTime()) / MINUTE;
    if (actual < needed) return { needed, actual, after_segment: other.id };
  }
  return null;
}

/** The employee has an assignment of `branchId` effective on `date` (both ends inclusive). */
export function assignedOn(
  assignments: readonly AssignmentPeriod[],
  branchId: string,
  date: string,
): boolean {
  return assignments.some(
    (row) =>
      row.branch_id === branchId &&
      row.effective_from <= date &&
      (row.effective_to === null || date <= row.effective_to),
  );
}
