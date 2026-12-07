import { Injectable } from '@nestjs/common';
import {
  type AttendanceRecord,
  type ClockInBody,
  type ClockOutBody,
  ClockOutSource,
  ErrorCode,
  plusDays,
  toMmtIso,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Assignments, BranchLocations, type BranchLocation } from '../../people/index.js';
import { Audit, SettingsReader } from '../../platform/index.js';
import {
  type AttendanceRecordRow,
  AttendanceRepository,
} from '../repositories/attendance.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { AttendanceDetector } from './attendance-detector.js';
import { AttendanceEvents } from './attendance-events.js';
import { AttendanceLock } from './attendance-lock.js';
import { callerEmployee } from './caller.js';
import { AttendanceRecordView, type AttendanceWarning } from './attendance-record-view.js';
import { distanceMeters } from './geo.js';
import { QrTokens } from './qr-tokens.js';
import {
  type WorkBlock,
  blockOfShift,
  blocksOf,
  earlyLeaveMinutes,
  lateMinutes,
  matchBlock,
} from './work-blocks.js';

// The own clock-in (P5.ATT.02 · P5-RULE-13 / 14 · add-attendance-clock design D3 / D4 / D6). One transaction:
// the settings, the token, the assignment, then the per-employee attendance lock, the open record (replay,
// 409, auto switch or stale close), the position, the shift match, the insert, the detector and the audit
// row. Every refusal rolls back, so nothing is written (P5-RULE-13). The server's clock is the only time:
// the request has no employee and no time (D-ATT-06).

export const ATTENDANCE_CLOCK_IN = 'attendance.clock_in';
export const ATTENDANCE_CLOCK_OUT = 'attendance.clock_out';
export const ATTENDANCE_AUTO_SWITCH = 'attendance.auto_switch';

const ENTITY = 'attendance_records';
/** A repeat clock-in this soon after the first answers the same record (P5-RULE-13 · API-IDEM-02). */
export const REPLAY_WINDOW_MS = 120_000;

/** The last second of a Myanmar day, appended to its date (D4: the close of a record with no block). */
const END_OF_DAY = 'T23:59:59+06:30';

@Injectable()
export class ClockService {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly tokens: QrTokens,
    private readonly assignments: Assignments,
    private readonly locations: BranchLocations,
    private readonly lock: AttendanceLock,
    private readonly records: AttendanceRepository,
    private readonly shifts: ShiftsRepository,
    private readonly detector: AttendanceDetector,
    private readonly view: AttendanceRecordView,
    private readonly audit: Audit,
    private readonly events: AttendanceEvents,
  ) {}

  /** P5.ATT.02 — 201 with the new record; 200 with the same record when it repeats within 120 s. */
  clockIn(body: ClockInBody): Promise<AttendanceRecord> {
    const caller = callerEmployee();
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const today = todayMmt(now);

      // Steps 1 – 3: refusals that read none of the employee's records and take no lock.
      const mode = await this.settings.effective([
        'attendance.qr_required',
        'attendance.gps_required',
        'attendance.max_gps_accuracy_meters',
        'attendance.default_radius_meters',
      ]);
      if (!mode['attendance.qr_required'])
        throw new ProblemException(ErrorCode.MANUAL_ONLY_MODE, 422);
      const token = await this.tokens.findByToken(tx, body.qr_token);
      if (token === null) throw new ProblemException(ErrorCode.QR_INVALID, 422);
      if (token.revoked_at !== null) {
        const replacement = await this.tokens.activeOf(tx, token.branch_id);
        throw new ProblemException(
          replacement === null ? ErrorCode.QR_INVALID : ErrorCode.QR_REVOKED,
          422,
        );
      }
      const branchId = token.branch_id;
      const assigned = await this.assignments.isActiveAndAssigned(tx, {
        employee_id: caller.employee_id,
        branch_id: branchId,
        date: today,
      });
      if (!assigned) throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);

      // Step 4 – 5: the lock, then the open record of today at this branch (replay or 409).
      await this.lock.acquire(tx, caller.employee_id);
      const open = await this.records.openForUpdate(tx, caller.employee_id);
      if (open !== null && open.business_date === today && open.branch_id === branchId) {
        if (now.getTime() - open.clock_in_at.getTime() > REPLAY_WINDOW_MS) {
          throw new ProblemException(ErrorCode.ALREADY_CLOCKED_IN, 409, {
            context: { record_id: open.id },
          });
        }
        markReplayed();
        this.audit.skip();
        return this.view.one(tx, open);
      }

      // Steps 6 – 7: the position and the limits.
      const location = await this.locations.location(tx, branchId);
      if (location === null || location.latitude === null || location.longitude === null) {
        throw new ProblemException(ErrorCode.BRANCH_LOCATION_MISSING, 422);
      }
      const distance = distanceMeters(
        { latitude: body.latitude, longitude: body.longitude },
        { latitude: location.latitude, longitude: location.longitude },
      );
      if (mode['attendance.gps_required']) {
        enforceLimits({
          accuracy: body.accuracy_meters,
          maxAccuracy: mode['attendance.max_gps_accuracy_meters'],
          distance,
          radius: radiusOf(location, mode['attendance.default_radius_meters']),
          branchId,
        });
      }

      // Step 8: another branch's record of today (auto switch) or any earlier date's (stale close).
      const warnings: AttendanceWarning[] = [];
      if (open !== null) warnings.push(await this.closeBefore(tx, open, today, now, caller));

      // Step 9: the shift this clock-in belongs to, at the token's branch, today or the next date.
      const shifts = await this.shifts.activeShifts(tx, {
        employee_ids: [caller.employee_id],
        branch_id: branchId,
        from: today,
        to: plusDays(today, 1),
      });
      const matched = await this.records.matchedShiftIds(
        tx,
        caller.employee_id,
        shifts.map((shift) => shift.id),
      );
      const match = matchBlock(blocksOf(shifts), now, matched);

      // Steps 10 – 12: the record, LATE beyond the grace, the audit row.
      const late = match === null ? 0 : lateMinutes(match.shift, now);
      const row = await this.records.insertClockIn(tx, {
        id: uuidV7(now.getTime()),
        employee_id: caller.employee_id,
        branch_id: branchId,
        business_date: today,
        clock_in_at: now,
        qr_token_id: token.id,
        latitude: body.latitude,
        longitude: body.longitude,
        distance_meters: distance,
        device_label: await this.deviceLabel(tx),
        schedule_shift_id: match?.shift.id ?? null,
        late_minutes: late,
      });
      if (match === null) {
        warnings.push({ code: 'no_shift_today' });
      } else if ((await this.detector.atClockIn(tx, row, match.shift, late)) !== null) {
        warnings.push({ code: 'late', params: { minutes: late } });
      }
      await this.audit.emit({
        action: ATTENDANCE_CLOCK_IN,
        entity_type: ENTITY,
        entity_id: row.id,
        branch_id: branchId,
        after: {
          id: row.id,
          branch_id: branchId,
          business_date: today,
          clock_in_at: toMmtIso(now),
          method: row.method,
          schedule_shift_id: row.schedule_shift_id,
          late_minutes: late,
          clock_in_distance_meters: distance,
          accuracy_meters: body.accuracy_meters,
        },
      });
      await this.events.clocked(tx, {
        record_id: row.id,
        employee_id: row.employee_id,
        employee_user_id: caller.user_id,
        branch_id: branchId,
        action: 'in',
        at: now,
        actor_user_id: caller.user_id,
      });
      return this.view.one(tx, row, warnings);
    });
  }

  /**
   * P5.ATT.03 — closes the caller's open record of today at now with the position (design D5 · owner C10).
   * Without one: the latest record closed within 120 s answers 200 as it was, else 409 `not_clocked_in`. An
   * open record of an earlier date stays open (the next clock-in, a manager or the rule closes it).
   */
  clockOut(body: ClockOutBody): Promise<AttendanceRecord> {
    const caller = callerEmployee();
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const today = todayMmt(now);
      const mode = await this.settings.effective([
        'attendance.gps_required',
        'attendance.max_gps_accuracy_meters',
        'attendance.default_radius_meters',
      ]);
      await this.lock.acquire(tx, caller.employee_id);
      const open = await this.records.openForUpdate(tx, caller.employee_id);
      if (open === null || open.business_date !== today) {
        const latest = await this.records.latestOf(tx, caller.employee_id);
        const closedAt = latest?.clock_out_at ?? null;
        if (
          latest !== null &&
          closedAt !== null &&
          now.getTime() - closedAt.getTime() <= REPLAY_WINDOW_MS
        ) {
          markReplayed();
          this.audit.skip();
          return this.view.one(tx, latest);
        }
        throw new ProblemException(ErrorCode.NOT_CLOCKED_IN, 409);
      }

      const location = await this.locations.location(tx, open.branch_id);
      const hasPosition =
        location !== null && location.latitude !== null && location.longitude !== null;
      const distance = hasPosition
        ? distanceMeters(
            { latitude: body.latitude, longitude: body.longitude },
            { latitude: location.latitude, longitude: location.longitude },
          )
        : null;
      if (mode['attendance.gps_required']) {
        enforceLimits({
          accuracy: body.accuracy_meters,
          maxAccuracy: mode['attendance.max_gps_accuracy_meters'],
          distance,
          radius: radiusOf(location, mode['attendance.default_radius_meters']),
          branchId: open.branch_id,
        });
      }

      const block = await this.blockOf(tx, open);
      const early = block === null ? null : earlyLeaveMinutes(block, now);
      const closed = await this.records.close(
        tx,
        open.id,
        {
          clock_out_at: now,
          clock_out_source: ClockOutSource.SELF,
          latitude: body.latitude,
          longitude: body.longitude,
          distance_meters: distance,
          early_leave_minutes: early?.minutes ?? 0,
        },
        now,
      );
      const warnings: AttendanceWarning[] = [];
      if (
        early !== null &&
        (await this.detector.atClockOut(tx, closed, early.shift, early.minutes)) !== null
      ) {
        warnings.push({ code: 'early_leave', params: { minutes: early.minutes } });
      }
      await this.audit.emit({
        action: ATTENDANCE_CLOCK_OUT,
        entity_type: ENTITY,
        entity_id: closed.id,
        branch_id: closed.branch_id,
        after: {
          id: closed.id,
          branch_id: closed.branch_id,
          business_date: closed.business_date,
          clock_out_at: toMmtIso(now),
          clock_out_source: ClockOutSource.SELF,
          early_leave_minutes: closed.early_leave_minutes,
          clock_out_distance_meters: distance,
          accuracy_meters: body.accuracy_meters,
        },
      });
      await this.events.clocked(tx, {
        record_id: closed.id,
        employee_id: closed.employee_id,
        employee_user_id: caller.user_id,
        branch_id: closed.branch_id,
        action: 'out',
        at: now,
        actor_user_id: caller.user_id,
      });
      return this.view.one(tx, closed, warnings);
    });
  }

  /**
   * Design D4: closes the employee's open record before a clock-in elsewhere or after a day change.
   * A record of an earlier date is closed at its block's end, else at 23:59:59 of its date, never before
   * its clock-in and never after `now`, by the automatic rule (source 3), and the detector writes its
   * INCOMPLETE. A record of today at another branch is closed at its block's end when that has passed
   * (source 3), else now (source 1, EARLY_LEAVE by the grace). The audit row `attendance.auto_switch`
   * names the closed record's branch.
   */
  private async closeBefore(
    tx: Tx,
    open: AttendanceRecordRow,
    today: string,
    now: Date,
    caller: { readonly user_id: string },
  ): Promise<AttendanceWarning> {
    const block = await this.blockOf(tx, open);
    const stale = open.business_date < today;
    let closedAt: Date;
    let source: number;
    let early: ReturnType<typeof earlyLeaveMinutes> = null;
    if (stale) {
      const fallback = new Date(`${open.business_date}${END_OF_DAY}`);
      closedAt = new Date(
        Math.min(
          now.getTime(),
          Math.max(open.clock_in_at.getTime(), (block?.ends_at ?? fallback).getTime()),
        ),
      );
      source = ClockOutSource.AUTO_SHIFT_END;
    } else if (block !== null && block.ends_at.getTime() < now.getTime()) {
      closedAt = new Date(Math.max(open.clock_in_at.getTime(), block.ends_at.getTime()));
      source = ClockOutSource.AUTO_SHIFT_END;
    } else {
      closedAt = now;
      source = ClockOutSource.SELF;
      early = block === null ? null : earlyLeaveMinutes(block, now);
    }
    const closed = await this.records.close(
      tx,
      open.id,
      {
        clock_out_at: closedAt,
        clock_out_source: source,
        latitude: null,
        longitude: null,
        distance_meters: null,
        early_leave_minutes: early?.minutes ?? 0,
      },
      now,
    );
    if (stale) {
      await this.detector.atStaleClose(tx, closed);
    } else if (early !== null) {
      await this.detector.atClockOut(tx, closed, early.shift, early.minutes);
    }
    await this.audit.emit({
      action: ATTENDANCE_AUTO_SWITCH,
      entity_type: ENTITY,
      entity_id: closed.id,
      branch_id: closed.branch_id,
      after: {
        id: closed.id,
        branch_id: closed.branch_id,
        business_date: closed.business_date,
        clock_out_at: toMmtIso(closedAt),
        clock_out_source: source,
        early_leave_minutes: closed.early_leave_minutes,
      },
    });
    // The closed record is announced as `auto_out` to the employee and the viewers of ITS branch (D7a).
    await this.events.clocked(tx, {
      record_id: closed.id,
      employee_id: closed.employee_id,
      employee_user_id: caller.user_id,
      branch_id: closed.branch_id,
      action: 'auto_out',
      at: closedAt,
      actor_user_id: caller.user_id,
    });
    return {
      code: 'previous_record_closed',
      params: {
        record_id: closed.id,
        branch_id: closed.branch_id,
        clock_out_at: toMmtIso(closedAt),
      },
    };
  }

  /** The work block of a record's matched shift, recomputed from the shifts of its date and the next. */
  private async blockOf(tx: Tx, record: AttendanceRecordRow): Promise<WorkBlock | null> {
    if (record.schedule_shift_id === null) return null;
    const shifts = await this.shifts.activeShifts(tx, {
      employee_ids: [record.employee_id],
      branch_id: record.branch_id,
      from: record.business_date,
      to: plusDays(record.business_date, 1),
    });
    return blockOfShift(blocksOf(shifts), record.schedule_shift_id);
  }

  private async deviceLabel(tx: Tx): Promise<string | null> {
    const sessionId = RequestContext.current()?.session_id;
    return sessionId === undefined ? null : this.records.sessionDeviceLabel(tx, sessionId);
  }
}

/** Marks the response as a replay: 200 with `Idempotent-Replayed: true` (the interceptor reads the flag). */
function markReplayed(): void {
  const context = RequestContext.current();
  if (context !== undefined) context.idempotent_replayed = true;
}

/** The branch's radius, else the company default (P5-RULE-13). */
function radiusOf(location: BranchLocation | null, fallback: number): number {
  return location?.radius_meters ?? fallback;
}

/** Design D3 step 7 — only while `attendance.gps_required` is on (D-ATT-01). */
function enforceLimits(input: {
  accuracy: number;
  maxAccuracy: number;
  distance: number | null;
  radius: number;
  branchId: string;
}): void {
  if (input.accuracy > input.maxAccuracy) {
    throw new ProblemException(ErrorCode.GPS_INACCURATE, 422, {
      context: { accuracy_meters: input.accuracy, max_meters: input.maxAccuracy },
    });
  }
  if (input.distance !== null && input.distance > input.radius) {
    throw new ProblemException(ErrorCode.TOO_FAR, 422, {
      context: {
        distance_meters: input.distance,
        radius_meters: input.radius,
        branch_id: input.branchId,
      },
    });
  }
}
