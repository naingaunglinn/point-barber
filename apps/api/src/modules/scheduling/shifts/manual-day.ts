import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { type DayShift } from '../repositories/shift-writes.repository.js';
import { SHIFT_SOURCE, ShiftsRepository } from '../repositories/shifts.repository.js';

// The manual-day rule (P2-RULE-07 · design D3 step 9): a write of one shift of an employee-date makes the
// date a manual day, so every other active PATTERN shift of it becomes MANUAL — id, times and pattern row
// kept — and generation never touches the day again.

/** The active PATTERN shifts of `day` other than `exceptId` — the rows the conversion touches (RX1). */
export function convertible(day: readonly DayShift[], exceptId: string | null): DayShift[] {
  return day.filter(
    (shift) =>
      shift.archived_at === null && shift.source === SHIFT_SOURCE.PATTERN && shift.id !== exceptId,
  );
}

@Injectable()
export class ManualDay {
  constructor(private readonly shifts: ShiftsRepository) {}

  /** Converts `rows` (from `convertible`) to MANUAL, in the caller's transaction under the schedule lock. */
  async convert(tx: Tx, rows: readonly DayShift[], at: Date): Promise<void> {
    await this.shifts.convertToManual(
      tx,
      rows.map((shift) => shift.id),
      at,
    );
  }
}
