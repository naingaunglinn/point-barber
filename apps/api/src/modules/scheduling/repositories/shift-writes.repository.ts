import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { SHIFT_SOURCE } from './shifts.repository.js';

// The single-day writes' reads and writes of `schedule_shifts` (add-schedule-roster design D3 · D4):
// one employee-date at a time, always after `ScheduleLock`. The rows come back with `employee_id`,
// `archived_at` and `updated_at`, which the write path and the `Shift` DTO need.

const dayShiftSchema = z.object({
  id: z.uuid(),
  employee_id: z.uuid(),
  branch_id: z.uuid(),
  shift_date: z.string(),
  starts_at: z.date(),
  ends_at: z.date(),
  source: z.number(),
  schedule_pattern_id: z.uuid().nullable(),
  archived_at: z.date().nullable(),
  updated_at: z.date(),
});

/** A stored shift of one employee and date, active or archived. */
export type DayShift = z.infer<typeof dayShiftSchema>;

@Injectable()
export class ShiftWritesRepository {
  /** One shift by id, no lock; null when there is none. */
  async find(tx: Tx, id: string): Promise<DayShift | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, employee_id, branch_id, shift_date::text AS shift_date, starts_at, ends_at, source,
             schedule_pattern_id, archived_at, updated_at
      FROM schedule_shifts WHERE id = ${id}::uuid`;
    const [row] = z.array(dayShiftSchema).parse(rows);
    return row ?? null;
  }

  /** Every shift of the employee on `date`, active and archived, `FOR UPDATE` (design D3 step 7). */
  async day(tx: Tx, employeeId: string, date: string): Promise<DayShift[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, employee_id, branch_id, shift_date::text AS shift_date, starts_at, ends_at, source,
             schedule_pattern_id, archived_at, updated_at
      FROM schedule_shifts
      WHERE employee_id = ${employeeId}::uuid AND shift_date = ${date}::date
      ORDER BY starts_at, archived_at IS NOT NULL, id
      FOR UPDATE`;
    return z.array(dayShiftSchema).parse(rows);
  }

  /** A MANUAL shift (`source` 2): the 23P01 of the EXCLUDE surfaces as 409 `shift_overlap`. */
  async insertManual(
    tx: Tx,
    row: {
      readonly id: string;
      readonly employee_id: string;
      readonly branch_id: string;
      readonly shift_date: string;
      readonly starts_at: Date;
      readonly ends_at: Date;
    },
    at: Date,
  ): Promise<void> {
    await tx.$executeRaw`
      INSERT INTO schedule_shifts
        (id, employee_id, branch_id, shift_date, starts_at, ends_at, source, created_at, updated_at)
      VALUES (${row.id}::uuid, ${row.employee_id}::uuid, ${row.branch_id}::uuid, ${row.shift_date}::date,
              ${row.starts_at}, ${row.ends_at}, ${SHIFT_SOURCE.MANUAL}, ${at}, ${at})`;
  }

  /** New branch and times, `source` 2; the pattern row stays for traceability (P2.SHF.04). */
  async updateManual(
    tx: Tx,
    id: string,
    row: { readonly branch_id: string; readonly starts_at: Date; readonly ends_at: Date },
    at: Date,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE schedule_shifts
      SET branch_id = ${row.branch_id}::uuid, starts_at = ${row.starts_at}, ends_at = ${row.ends_at},
          source = ${SHIFT_SOURCE.MANUAL}, updated_at = ${at}
      WHERE id = ${id}::uuid`;
  }

  /** The archived MANUAL row that marks a removed shift (P2.SHF.05 · P2-RULE-07 · D-DAT-05). */
  async archiveAsMarker(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.$executeRaw`
      UPDATE schedule_shifts
      SET archived_at = ${at}, source = ${SHIFT_SOURCE.MANUAL}, updated_at = ${at}
      WHERE id = ${id}::uuid`;
  }

  /** The markers of a reset become plain history: `source` 1 on archived `source` 2 rows (P2.SHF.08). */
  async markersToHistory(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await tx.$executeRaw`
      UPDATE schedule_shifts SET source = ${SHIFT_SOURCE.PATTERN}, updated_at = ${at}
      WHERE id = ANY(${ids}::uuid[]) AND archived_at IS NOT NULL AND source = ${SHIFT_SOURCE.MANUAL}`;
  }

  /** The active shifts of a date as the generator leaves them, by start — the answer of the reset. */
  async activeOn(tx: Tx, employeeId: string, date: string): Promise<DayShift[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, employee_id, branch_id, shift_date::text AS shift_date, starts_at, ends_at, source,
             schedule_pattern_id, archived_at, updated_at
      FROM schedule_shifts
      WHERE employee_id = ${employeeId}::uuid AND shift_date = ${date}::date AND archived_at IS NULL
      ORDER BY starts_at, id`;
    return z.array(dayShiftSchema).parse(rows);
  }
}
