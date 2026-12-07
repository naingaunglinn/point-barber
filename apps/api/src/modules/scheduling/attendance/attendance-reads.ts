import { Inject, Injectable } from '@nestjs/common';
import {
  ATTENDANCE_READ_MAX,
  type AttendanceEvidence,
  type AttendanceEvidenceQuery,
  type AttendanceExceptionPage,
  AttendanceExceptionStatus,
  type AttendanceExceptionsQuery,
  type AttendanceRecord,
  type AttendanceRecordPage,
  type AttendanceRecordsQuery,
  ErrorCode,
  toMmtIso,
  todayMmt,
} from '@point/shared';
import type { Logger } from 'pino';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { Assignments, DisplayNames, PeopleDirectory } from '../../people/index.js';
import { AttendanceExceptionsRepository } from '../repositories/attendance-exceptions.repository.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { AttendanceListView } from './attendance-list-view.js';
import { AttendanceRecordView } from './attendance-record-view.js';
import { EvidenceVisitsRegistry } from './evidence-visits.js';
import { AttendanceExceptionView } from './exception-view.js';

// The managers' reads of attendance (P5.ATR.01 / 02 / 07 and P5.EXC.01 — add-attendance-records design D8 ·
// P5-RULE-13 / 18 · API-PERM-03). Who may call them is the guard's (`attendance.view⁺`); the rows are those of the
// branches the caller's `attendance.*` grants cover (`scope`), and a `branch_id` outside it is an empty page
// (reading 12). No list query selects a coordinate (CG-SEC-07). The summary and the "who is in" read come with part A5.

@Injectable()
export class AttendanceReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly records: AttendanceRepository,
    private readonly exceptions: AttendanceExceptionsRepository,
    private readonly shifts: ShiftsRepository,
    private readonly assignments: Assignments,
    private readonly directory: PeopleDirectory,
    private readonly names: DisplayNames,
    private readonly view: AttendanceRecordView,
    private readonly listView: AttendanceListView,
    private readonly exceptionView: AttendanceExceptionView,
    private readonly evidenceVisits: EvidenceVisitsRegistry,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** P5.ATR.01 — `from` defaults to today and `to` to `from` (AR8 ★); `to` before `from` is 400 `end_before_start`. */
  async list(query: AttendanceRecordsQuery, scope: ReadScope): Promise<AttendanceRecordPage> {
    const from = query.from ?? todayMmt(this.clock.now());
    const to = query.to ?? from;
    if (to < from) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'to', code: ErrorCode.END_BEFORE_START }],
      });
    }
    if (query.branch_id !== undefined && !inReadScope(scope, query.branch_id)) return emptyPage();
    const rows = await this.records.page(this.prisma, {
      scope,
      from,
      to,
      include_voided: query.include_voided,
      ...(query.branch_id === undefined ? {} : { branch_id: query.branch_id }),
      ...(query.employee_id === undefined ? {} : { employee_id: query.employee_id }),
      ...(query.method === undefined ? {} : { method: query.method }),
      ...(query.open === undefined ? {} : { open: query.open }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.listView.many(page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  /**
   * P5.ATR.02 — the full record. The four coordinates are selected only when the caller's employee is the
   * record's or the caller holds `attendance.update` for its branch (P5-RULE-13); for everyone else they are null.
   */
  async get(id: string): Promise<AttendanceRecord> {
    const keys = isUuid(id) ? await this.records.keysOf(this.prisma, id) : null;
    if (keys === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const context = RequestContext.current();
    const withCoordinates =
      context?.employee_id === keys.employee_id ||
      context?.grants?.covers('attendance.update', keys.branch_id) === true;
    const row = await this.records.detail(this.prisma, id, withCoordinates);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.view.one(this.prisma, row);
  }

  /**
   * P5.ATR.07 — that day's visits, shifts and records of one employee at the branches of the scope. The caller must
   * cover one of the employee's assignments active on `date`, else 404 (reading 11).
   */
  async evidence(query: AttendanceEvidenceQuery, scope: ReadScope): Promise<AttendanceEvidence> {
    const db = this.prisma;
    const periods = await this.assignments.assignmentsOf(db, query.employee_id, {
      from: query.date,
      to: query.date,
    });
    if (!periods.some((period) => inReadScope(scope, period.branch_id))) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
    const [userId, names] = await Promise.all([
      this.directory.userIdOfEmployee(db, query.employee_id),
      this.names.ofEmployees([query.employee_id], await this.names.callerLocale()),
    ]);
    const [visits, shifts, records] = await Promise.all([
      this.evidenceVisits.visits.evidenceOf(db, {
        employee_id: query.employee_id,
        user_id: userId,
        date: query.date,
        branch_ids: scope,
      }),
      this.shifts.activeShifts(db, {
        employee_ids: [query.employee_id],
        from: query.date,
        to: query.date,
      }),
      this.records.ofEmployeeOn(db, {
        employee_id: query.employee_id,
        date: query.date,
        scope,
        take: ATTENDANCE_READ_MAX + 1,
      }),
    ]);
    if (visits.length > ATTENDANCE_READ_MAX || records.length > ATTENDANCE_READ_MAX) {
      this.log.warn(
        { employee_id: query.employee_id, cap: ATTENDANCE_READ_MAX },
        'AttendanceReads.evidence: the cap was hit',
      );
    }
    return {
      employee: { id: query.employee_id, display_name: names.get(query.employee_id) ?? '' },
      date: query.date,
      visits: visits.slice(0, ATTENDANCE_READ_MAX).map((visit) => ({
        visit_id: visit.visit_id,
        branch_id: visit.branch_id,
        status: visit.status,
        started_at: toMmtIso(visit.started_at),
        completed_at: visit.completed_at === null ? null : toMmtIso(visit.completed_at),
        finished_at: visit.finished_at === null ? null : toMmtIso(visit.finished_at),
        role: visit.role,
      })),
      shifts: shifts
        .filter((shift) => inReadScope(scope, shift.branch_id))
        .map((shift) => ({
          id: shift.id,
          branch_id: shift.branch_id,
          starts_at: toMmtIso(shift.starts_at),
          ends_at: toMmtIso(shift.ends_at),
        })),
      records: await this.listView.many(records.slice(0, ATTENDANCE_READ_MAX)),
    };
  }

  /**
   * P5.EXC.01 — status `OPEN` unless asked otherwise, `from` defaulting to today (OpenAPI) with no upper bound
   * when `to` is absent; each row with its payroll effect, `locked` and `changed_after_resolution` (AR5 ★).
   */
  async exceptionList(
    query: AttendanceExceptionsQuery,
    scope: ReadScope,
  ): Promise<AttendanceExceptionPage> {
    const from = query.from ?? todayMmt(this.clock.now());
    if (query.to !== undefined && query.to < from) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'to', code: ErrorCode.END_BEFORE_START }],
      });
    }
    if (query.branch_id !== undefined && !inReadScope(scope, query.branch_id)) {
      return { items: [], next_cursor: null, total: null };
    }
    const rows = await this.exceptions.page(this.prisma, {
      scope,
      from,
      statuses: query.status ?? [AttendanceExceptionStatus.OPEN],
      ...(query.to === undefined ? {} : { to: query.to }),
      ...(query.branch_id === undefined ? {} : { branch_id: query.branch_id }),
      ...(query.employee_id === undefined ? {} : { employee_id: query.employee_id }),
      ...(query.type === undefined ? {} : { types: query.type }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const dates = page.map((row) => row.business_date).sort();
    return {
      items: await this.exceptionView.many(this.prisma, page, {
        from: dates[0] ?? from,
        to: dates.at(-1) ?? from,
      }),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }
}

const emptyPage = (): AttendanceRecordPage => ({ items: [], next_cursor: null, total: null });
