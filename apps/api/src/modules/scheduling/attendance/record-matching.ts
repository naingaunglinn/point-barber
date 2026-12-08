import { Injectable } from '@nestjs/common';
import { plusDays, todayMmt } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import {
  blockOfShift,
  blocksOf,
  earlyLeaveMinutes,
  lateMinutes,
  matchBlock,
} from './work-blocks.js';

// The shift a manual entry or a correction belongs to and the raw minutes measured against it (add-attendance-records
// design D3 · P5-RULE-14): the same work blocks as the own clock-in (#47 D6) — the shifts of the record's branch on its
// date and the next, the first block no other record matched, the first shift of it that ends after the clock-in. The
// minutes are raw; the grace is applied where an exception is written (`ExpectedExceptions`).

export interface MatchedTimes {
  readonly business_date: string;
  readonly schedule_shift_id: string | null;
  readonly late_minutes: number;
  readonly early_leave_minutes: number;
}

@Injectable()
export class RecordMatching {
  constructor(
    private readonly shifts: ShiftsRepository,
    private readonly records: AttendanceRepository,
  ) {}

  /** The matching of a record's times; `except_record_id` leaves the record itself out of the matched blocks. */
  async match(
    tx: Tx,
    key: {
      readonly employee_id: string;
      readonly branch_id: string;
      readonly clock_in_at: Date;
      readonly clock_out_at: Date | null;
      readonly except_record_id?: string;
    },
  ): Promise<MatchedTimes> {
    const date = todayMmt(key.clock_in_at);
    const shifts = await this.shifts.activeShifts(tx, {
      employee_ids: [key.employee_id],
      branch_id: key.branch_id,
      from: date,
      to: plusDays(date, 1),
    });
    const matched = await this.records.matchedShiftIds(
      tx,
      key.employee_id,
      shifts.map((shift) => shift.id),
      key.except_record_id,
    );
    const match = matchBlock(blocksOf(shifts), key.clock_in_at, matched);
    const early =
      match === null || key.clock_out_at === null
        ? null
        : earlyLeaveMinutes(match.block, key.clock_out_at);
    return {
      business_date: date,
      schedule_shift_id: match?.shift.id ?? null,
      late_minutes: match === null ? 0 : lateMinutes(match.shift, key.clock_in_at),
      early_leave_minutes: early?.minutes ?? 0,
    };
  }

  /** The early-leave minutes of a clock-out against the block of a record's stored shift (0 without one). */
  async earlyOf(
    tx: Tx,
    record: {
      readonly employee_id: string;
      readonly branch_id: string;
      readonly business_date: string;
      readonly schedule_shift_id: string | null;
    },
    clockOutAt: Date,
  ): Promise<number> {
    if (record.schedule_shift_id === null) return 0;
    const shifts = await this.shifts.activeShifts(tx, {
      employee_ids: [record.employee_id],
      branch_id: record.branch_id,
      from: record.business_date,
      to: plusDays(record.business_date, 1),
    });
    const block = blockOfShift(blocksOf(shifts), record.schedule_shift_id);
    return block === null ? 0 : (earlyLeaveMinutes(block, clockOutAt)?.minutes ?? 0);
  }
}
