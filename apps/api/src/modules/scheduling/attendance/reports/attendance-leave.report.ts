import { Injectable } from '@nestjs/common';
import {
  type AttendanceLeaveQuery,
  type Metric,
  type ReportColumn,
  attendanceLeaveQuerySchema,
} from '@point/shared';

import type { Tx } from '../../../../common/database/transaction-runner.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportRegistry,
  type ReportScopeValue,
  ReportTables,
} from '../../../platform/index.js';
import {
  AttendanceBoardRepository,
  SUMMARY_EMPLOYEES_MAX,
} from '../../repositories/attendance-board.repository.js';
import {
  AttendanceReportRepository,
  type DayFiguresRow,
} from '../../repositories/attendance-report.repository.js';
import { monthCounts } from '../attendance-board-rules.js';

// Report ⑧ Attendance & leave (add-reports-operations part D · design D4 · P8.RPT.09 · P8-RULE-15 ⑧ · P5.ATR.08 ·
// P5-RULE-07 · D-LV-03 / 05 · D-ATT-06 · owner OP-S1 = A · OP7 ★): registered at module start by `scheduling` on the
// shell of `platform/reports`. `by_employee_month` is the same four grouped statements as `AttendanceBoard.summary`
// (shifts, records, exceptions of the month) run through the same `monthCounts` rule, so ⑧'s row of an employee equals
// P5.ATR.08 for the same branches; a current month counts the dates up to today. No pay and no coordinate is read.

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.attendance.${key}`,
});

const BY_EMPLOYEE_COLUMNS: readonly ReportColumn[] = [
  column('month', 'string'),
  column('employee', 'employee'),
  column('scheduled_days', 'count'),
  column('present_days', 'count'),
  column('late_count', 'count'),
  column('late_minutes', 'minutes'),
  column('early_leave_count', 'count'),
  column('absent_days', 'quantity'),
  column('incomplete_count', 'count'),
  column('manual_entries_count', 'count'),
  column('voided_count', 'count'),
  column('exceptions_open', 'count'),
  column('exceptions_excused', 'count'),
  column('exceptions_confirmed', 'count'),
  column('exceptions_leave', 'count'),
  column('exceptions_void', 'count'),
];

const LEAVE_COLUMNS: readonly ReportColumn[] = [
  column('leave_type', 'string'),
  column('approved_days', 'quantity'),
  column('pending_days', 'quantity'),
  column('half_days', 'count'),
];

const metric = (key: string, value: number, unit: Metric['unit']): Metric => ({
  key,
  value,
  unit,
  comparison: null,
});

const lastDayOf = (month: string): string => {
  const [year, number] = month.split('-').map(Number);
  const day = new Date(Date.UTC(year ?? 0, number ?? 0, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
};

interface Row extends Record<string, unknown> {
  readonly month: string;
  readonly employee: { id: string; name_mm: string; name_en: string | null };
  readonly late_count: number;
  readonly late_minutes: number;
  readonly early_leave_count: number;
  readonly absent_days: number;
  readonly incomplete_count: number;
  readonly manual_entries_count: number;
  readonly exceptions_open: number;
}

interface Gathered {
  readonly rows: Row[];
  readonly leave: readonly {
    leave_type: unknown;
    approved_days: number;
    pending_days: number;
    half_days: number;
  }[];
  readonly cut: boolean;
}

@Injectable()
export class AttendanceLeaveReport {
  constructor(
    private readonly board: AttendanceBoardRepository,
    private readonly repository: AttendanceReportRepository,
  ) {}

  /** Registers ⑧ on the report shell (called by `SchedulingModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  /**
   * One day's figures for the branches read — what the tile `attendance_today` of row 65 reads (P8-RULE-16 ·
   * P8-RULE-14: a tile equals its report). For today they count the same employees as P5.ATR.09.
   */
  async dayFigures(
    db: Tx,
    input: { readonly scope: Pick<ReportScopeValue, 'branch_ids'>; readonly date: string },
  ): Promise<DayFiguresRow> {
    return this.repository.dayFigures(db, input.scope.branch_ids, input.date);
  }

  private definition(): ReportDefinition<AttendanceLeaveQuery> {
    return {
      key: 'attendance_leave',
      number: 8,
      code: 'report_attendance_leave.view',
      level: 'branch',
      monthly: true,
      compare: false,
      defaultPreset: 'today',
      filters: ['employee_id'],
      details: ['exceptions'],
      defaultDetail: null,
      querySchema: attendanceLeaveQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: async (ctx) => this.metrics(await this.gather(ctx)),
    };
  }

  private async gather(ctx: ReportContext<AttendanceLeaveQuery>): Promise<Gathered> {
    const branchIds = ctx.scope.branch_ids;
    const employeeIds =
      ctx.query.employee_id === undefined || ctx.query.employee_id.length === 0
        ? undefined
        : ctx.query.employee_id;
    const rows: Row[] = [];
    let cut = false;
    // One statement after the other: the report's snapshot is a single connection.
    for (const month of ctx.months) {
      const from = `${month}-01`;
      const to = month === ctx.today.slice(0, 7) ? ctx.today : lastDayOf(month);
      if (from > ctx.today) continue;
      const filter = {
        scope: branchIds,
        from,
        to,
        ...(employeeIds === undefined ? {} : { employee_ids: employeeIds }),
      };
      const found = await this.board.employeesOfMonth(ctx.db, filter);
      if (found.length > SUMMARY_EMPLOYEES_MAX) cut = true;
      const ids = found.slice(0, SUMMARY_EMPLOYEES_MAX);
      if (ids.length === 0) continue;
      const scoped = { ...filter, employee_ids: ids };
      const shifts = await this.board.shiftsOfMonth(ctx.db, scoped);
      const records = await this.board.recordsOfMonth(ctx.db, scoped);
      const exceptions = await this.board.exceptionsOfMonth(ctx.db, scoped);
      const voided = await this.repository.voidedByEmployee(ctx.db, {
        branchIds,
        from,
        to,
        employeeIds: ids,
      });
      const names = new Map(
        (await this.repository.employeeNames(ctx.db, ids)).map((name) => [name.id, name]),
      );
      for (const id of ids) {
        const counts = monthCounts({
          shift_dates: shifts.filter((row) => row.employee_id === id).map((row) => row.shift_date),
          records: records.filter((row) => row.employee_id === id),
          exceptions: exceptions.filter((row) => row.employee_id === id),
        });
        rows.push({
          month,
          employee: names.get(id) ?? { id, name_mm: '', name_en: null },
          scheduled_days: counts.scheduled_days,
          present_days: counts.present_days,
          late_count: counts.late_count,
          late_minutes: counts.late_minutes,
          early_leave_count: counts.early_leave_count,
          absent_days: counts.absent_days,
          incomplete_count: counts.incomplete_count,
          manual_entries_count: counts.manual_count,
          voided_count: voided.get(id) ?? 0,
          exceptions_open: counts.exceptions_by_status.open,
          exceptions_excused: counts.exceptions_by_status.excused,
          exceptions_confirmed: counts.exceptions_by_status.confirmed,
          exceptions_leave: counts.exceptions_by_status.leave,
          exceptions_void: counts.exceptions_by_status.void,
        });
      }
    }
    rows.sort(
      (a, b) =>
        a.month.localeCompare(b.month) ||
        a.employee.name_mm.localeCompare(b.employee.name_mm) ||
        a.employee.id.localeCompare(b.employee.id),
    );
    const first = ctx.months[0];
    const leave =
      first === undefined || `${first}-01` > ctx.today
        ? []
        : await this.repository.leaveByType(ctx.db, {
            branchIds,
            from: `${first}-01`,
            to: this.lastDate(ctx),
            employeeIds,
          });
    return { rows, leave, cut };
  }

  /** The last date counted: the end of the last month, or today when that month is the current one. */
  private lastDate(ctx: ReportContext<AttendanceLeaveQuery>): string {
    return ctx.period.to < ctx.today ? ctx.period.to : ctx.today;
  }

  private metrics(g: Gathered): Metric[] {
    const sum = (
      key:
        | 'late_count'
        | 'late_minutes'
        | 'early_leave_count'
        | 'absent_days'
        | 'incomplete_count'
        | 'manual_entries_count'
        | 'exceptions_open',
    ): number => g.rows.reduce((total, row) => total + row[key], 0);
    return [
      metric('late_count', sum('late_count'), 'count'),
      metric('late_minutes', sum('late_minutes'), 'minutes'),
      metric('absent_days', sum('absent_days'), 'days'),
      metric('early_leave_count', sum('early_leave_count'), 'count'),
      metric('incomplete_count', sum('incomplete_count'), 'count'),
      metric('manual_entries_count', sum('manual_entries_count'), 'count'),
      metric('open_exceptions_count', sum('exceptions_open'), 'count'),
      metric(
        'leave_days',
        g.leave.reduce((total, row) => total + row.approved_days, 0),
        'days',
      ),
    ];
  }

  private async run(ctx: ReportContext<AttendanceLeaveQuery>): Promise<ReportBody> {
    const g = await this.gather(ctx);
    const detail =
      ctx.query.detail === 'exceptions'
        ? await ReportTables.page(
            ctx.db,
            this.repository.exceptionsSpec({
              branchIds: ctx.scope.branch_ids,
              from: ctx.period.from,
              to: this.lastDate(ctx),
              employeeIds:
                ctx.query.employee_id === undefined || ctx.query.employee_id.length === 0
                  ? undefined
                  : ctx.query.employee_id,
            }),
            { sort: undefined, cursor: ctx.query.cursor, limit: ctx.query.limit },
          )
        : null;
    return {
      summary: this.metrics(g),
      breakdowns: [
        ReportTables.breakdown(
          'by_employee_month',
          BY_EMPLOYEE_COLUMNS,
          g.rows.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'leave_by_type',
          LEAVE_COLUMNS,
          g.leave.map((row) => ({ ...row })),
        ),
      ],
      detail,
      flags: [],
      notes: g.cut ? [{ code: 'employees_cut', params: { max: SUMMARY_EMPLOYEES_MAX } }] : [],
    };
  }
}
