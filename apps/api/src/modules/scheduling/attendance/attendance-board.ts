import { Inject, Injectable } from '@nestjs/common';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  type AttendanceSummary,
  type AttendanceSummaryQuery,
  type AttendanceToday,
  type AttendanceTodayQuery,
  type TodayAttendanceItem,
  toMmtIso,
  todayMmt,
} from '@point/shared';
import type { Logger } from 'pino';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { READ_ROW_CEILING } from '../../../common/limits.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { DisplayNames } from '../../people/index.js';
import { SettingsReader } from '../../platform/index.js';
import { leaveInterval } from '../leave/leave-interval.rule.js';
import {
  AttendanceBoardRepository,
  SUMMARY_EMPLOYEES_MAX,
} from '../repositories/attendance-board.repository.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import { AttendanceListView } from './attendance-list-view.js';
import { toCode } from './attendance-record-view.js';
import { monthCounts, todayState } from './attendance-board-rules.js';
import { blocksOf } from './work-blocks.js';

// P5.ATR.08 (the month's counts) and P5.ATR.09 ("who is in" today) — add-attendance-records design D8 · AR2 ★ ·
// AR3 ★ · P5-RULE-07. Who may call them is the guard's (`attendance.view⁺`, the branch of `today` covered); the rows
// are those of the branches the caller's `attendance.*` grants cover (`scope`). Reads only; the rules are pure
// (`attendance-board-rules.ts`). A summary answers at most `SUMMARY_EMPLOYEES_MAX` employees and logs a warn line when
// it cuts.

const lastDayOf = (month: string): string => {
  const [year, number] = month.split('-').map(Number);
  const day = new Date(Date.UTC(year ?? 0, number ?? 0, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
};

@Injectable()
export class AttendanceBoard {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly board: AttendanceBoardRepository,
    private readonly records: AttendanceRepository,
    private readonly leaves: LeavesRepository,
    private readonly settings: SettingsReader,
    private readonly names: DisplayNames,
    private readonly listView: AttendanceListView,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** P5.ATR.08 — `month` defaults to the current MMT month; the current month counts the dates up to today only. */
  async summary(query: AttendanceSummaryQuery, scope: ReadScope): Promise<AttendanceSummary> {
    const today = todayMmt(this.clock.now());
    const month = query.month ?? today.slice(0, 7);
    if (query.branch_id !== undefined && !inReadScope(scope, query.branch_id)) {
      return { month, items: [] };
    }
    const filter = {
      scope,
      from: `${month}-01`,
      to: month === today.slice(0, 7) ? today : lastDayOf(month),
      ...(query.branch_id === undefined ? {} : { branch_id: query.branch_id }),
    };
    const found = await this.board.employeesOfMonth(this.prisma, {
      ...filter,
      ...(query.employee_id === undefined ? {} : { employee_ids: [query.employee_id] }),
    });
    if (found.length > SUMMARY_EMPLOYEES_MAX) {
      this.log.warn(
        { cap: SUMMARY_EMPLOYEES_MAX, month },
        'AttendanceBoard.summary: more employees than the cap, the answer is cut',
      );
    }
    const ids = found.slice(0, SUMMARY_EMPLOYEES_MAX);
    if (ids.length === 0) return { month, items: [] };
    const scoped = { ...filter, employee_ids: ids };
    const [shifts, records, exceptions, names] = await Promise.all([
      this.board.shiftsOfMonth(this.prisma, scoped),
      this.board.recordsOfMonth(this.prisma, scoped),
      this.board.exceptionsOfMonth(this.prisma, scoped),
      this.names.ofEmployees(ids, await this.names.callerLocale()),
    ]);
    const items = ids.map((id) => ({
      employee: { id, display_name: names.get(id) ?? '' },
      ...monthCounts({
        shift_dates: shifts.filter((row) => row.employee_id === id).map((row) => row.shift_date),
        records: records.filter((row) => row.employee_id === id),
        exceptions: exceptions.filter((row) => row.employee_id === id),
      }),
    }));
    items.sort(
      (a, b) =>
        a.employee.display_name.localeCompare(b.employee.display_name) ||
        a.employee.id.localeCompare(b.employee.id),
    );
    return { month, items };
  }

  /** P5.ATR.09 — one item per employee with a shift or a record at the branch today, the state of AR2 ★. */
  async today(query: AttendanceTodayQuery, scope: ReadScope): Promise<AttendanceToday> {
    const now = this.clock.now();
    const date = todayMmt(now);
    if (!inReadScope(scope, query.branch_id)) return { date, items: [] };
    const db = this.prisma;
    const [shifts, records, open, values] = await Promise.all([
      this.board.shiftsAt(db, query.branch_id, date),
      this.records.page(db, {
        scope: [query.branch_id],
        branch_id: query.branch_id,
        from: date,
        to: date,
        include_voided: false,
        take: READ_ROW_CEILING,
      }),
      this.board.openAt(db, query.branch_id, date),
      this.settings.effective(['payroll.late_grace_minutes', 'leave.half_day_cutoff_time']),
    ]);
    const all = [...new Set([...shifts, ...records].map((row) => row.employee_id))].sort();
    if (all.length > SUMMARY_EMPLOYEES_MAX) {
      this.log.warn(
        { cap: SUMMARY_EMPLOYEES_MAX, branch_id: query.branch_id },
        'AttendanceBoard.today: more employees than the cap, the answer is cut',
      );
    }
    const ids = all.slice(0, SUMMARY_EMPLOYEES_MAX);
    if (ids.length === 0) return { date, items: [] };
    const [leaves, names] = await Promise.all([
      this.leaves.blocksFor(db, { employee_ids: ids, from: date, to: date }),
      this.names.ofEmployees(ids, await this.names.callerLocale()),
    ]);
    const built = await Promise.all(
      ids.map(async (id): Promise<{ at: number; item: TodayAttendanceItem }> => {
        const blocks = blocksOf(shifts.filter((row) => row.employee_id === id));
        const own = records.filter((row) => row.employee_id === id);
        const briefs = open.filter((row) => row.employee_id === id);
        const first = blocks[0];
        const coversFirst =
          first !== undefined &&
          leaves
            .filter((leave) => leave.employee_id === id)
            .some((leave) => {
              const span = leaveInterval(leave, date, values['leave.half_day_cutoff_time']);
              return (
                span !== null &&
                span.start < first.ends_at.getTime() &&
                span.end > first.starts_at.getTime()
              );
            });
        const [latest] = own;
        return {
          at: first?.starts_at.getTime() ?? latest?.clock_in_at.getTime() ?? 0,
          item: {
            employee: { id, display_name: names.get(id) ?? '' },
            state: todayState({
              now,
              grace: values['payroll.late_grace_minutes'],
              blocks,
              records: own,
              leave_covers_first_block: coversFirst,
              has_absent: briefs.some(
                (row) => row.exception_type === AttendanceExceptionType.ABSENT,
              ),
            }),
            blocks: blocks.map((block) => ({
              starts_at: toMmtIso(block.starts_at),
              ends_at: toMmtIso(block.ends_at),
            })),
            record: latest === undefined ? null : ((await this.listView.many([latest]))[0] ?? null),
            open_exceptions: briefs.map((row) => ({
              id: row.id,
              exception_type: toCode(AttendanceExceptionType, row.exception_type),
              status: toCode(AttendanceExceptionStatus, row.status),
              minutes: row.minutes,
            })),
          },
        };
      }),
    );
    built.sort(
      (a, b) =>
        a.at - b.at || a.item.employee.display_name.localeCompare(b.item.employee.display_name),
    );
    return { date, items: built.map((entry) => entry.item) };
  }
}
