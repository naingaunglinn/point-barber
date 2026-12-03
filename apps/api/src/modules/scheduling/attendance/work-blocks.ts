import type { ActiveShift } from '../repositories/shifts.repository.js';

// Work blocks and the minutes measured against them (P5-RULE-14 · add-attendance-clock design D6 · owner
// C8 / C9 · AC-S2). A work block is the employee's active shifts at one branch on one date, touching
// segments merged (9–13 + 13–20 at one branch = one block). A clock-in matches the first unmatched block
// of its branch whose span — from 120 minutes before its start to its end — contains the clock-in. Pure:
// the callers read the shifts and hand them in.

/** How long before a block's start a clock-in still belongs to it (P5-RULE-14: 120 minutes). */
export const BLOCK_EARLY_MINUTES = 120;

const MINUTE_MS = 60_000;

/** Shifts of one branch on one date that touch end to start, in order. */
export interface WorkBlock {
  readonly branch_id: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  /** The Myanmar date of the block's first shift. */
  readonly shift_date: string;
  readonly shifts: readonly ActiveShift[];
}

/** The shift a clock-in attends inside the block it matched. */
export interface BlockMatch {
  readonly block: WorkBlock;
  readonly shift: ActiveShift;
}

/** The last shift of a block a clock-out attended, with the minutes left of it. */
export interface EarlyLeave {
  readonly shift: ActiveShift;
  readonly minutes: number;
}

/** `blocksOf` for the shifts of one employee on any dates: by date, branch and start. */
export function blocksOf(shifts: readonly ActiveShift[]): WorkBlock[] {
  const ordered = [...shifts].sort(
    (a, b) =>
      a.shift_date.localeCompare(b.shift_date) ||
      a.branch_id.localeCompare(b.branch_id) ||
      a.starts_at.getTime() - b.starts_at.getTime(),
  );
  const groups: ActiveShift[][] = [];
  for (const shift of ordered) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (
      group !== undefined &&
      previous !== undefined &&
      previous.shift_date === shift.shift_date &&
      previous.branch_id === shift.branch_id &&
      previous.ends_at.getTime() === shift.starts_at.getTime()
    ) {
      group.push(shift);
    } else {
      groups.push([shift]);
    }
  }
  return groups
    .map((group) => {
      const first = group[0];
      const last = group.at(-1);
      if (first === undefined || last === undefined) throw new Error('an empty work block');
      return {
        branch_id: first.branch_id,
        starts_at: first.starts_at,
        ends_at: last.ends_at,
        shift_date: first.shift_date,
        shifts: group,
      };
    })
    .sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime());
}

/**
 * The first block (by start) of `blocks` whose span holds `clockInAt` and that holds no shift of
 * `matchedShiftIds` (a block another record of the employee already matched), with the first shift of
 * the block that ends after the clock-in; null when none (`no_shift_today`). The caller passes the blocks
 * of the record's branch.
 */
export function matchBlock(
  blocks: readonly WorkBlock[],
  clockInAt: Date,
  matchedShiftIds: ReadonlySet<string>,
): BlockMatch | null {
  const at = clockInAt.getTime();
  for (const block of blocks) {
    const opens = block.starts_at.getTime() - BLOCK_EARLY_MINUTES * MINUTE_MS;
    if (at < opens || at > block.ends_at.getTime()) continue;
    if (block.shifts.some((shift) => matchedShiftIds.has(shift.id))) continue;
    const shift = block.shifts.find((candidate) => candidate.ends_at.getTime() > at);
    if (shift !== undefined) return { block, shift };
  }
  return null;
}

/** Whole minutes from the shift's start to the clock-in, never below 0 (minutes are floored). */
export function lateMinutes(shift: ActiveShift, clockInAt: Date): number {
  return Math.max(0, Math.floor((clockInAt.getTime() - shift.starts_at.getTime()) / MINUTE_MS));
}

/**
 * The last shift of the block that started before `clockOutAt` (later ones were wholly missed) and the
 * whole minutes from the clock-out to its end, never below 0; null when no shift started yet.
 */
export function earlyLeaveMinutes(block: WorkBlock, clockOutAt: Date): EarlyLeave | null {
  const at = clockOutAt.getTime();
  const shift = [...block.shifts].reverse().find((candidate) => candidate.starts_at.getTime() < at);
  if (shift === undefined) return null;
  return {
    shift,
    minutes: Math.max(0, Math.floor((shift.ends_at.getTime() - at) / MINUTE_MS)),
  };
}

/** The block that holds the shift, or null. */
export function blockOfShift(blocks: readonly WorkBlock[], shiftId: string): WorkBlock | null {
  return blocks.find((block) => block.shifts.some((shift) => shift.id === shiftId)) ?? null;
}
