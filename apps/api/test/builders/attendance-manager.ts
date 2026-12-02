import { randomUUID } from 'node:crypto';

import { AttendanceExceptionStatus, AttendanceExceptionType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { FixturePerson } from '../helpers/seeded.js';

// add-attendance-records — the rows the managers' reads and writes start from, written directly: an exception in
// any state and a visit of the evidence panel. Times are Myanmar Time ISO strings with the +06:30 offset.

const { employees, users } = FIXTURE_IDS;

export interface ExceptionSpec {
  readonly who: FixturePerson;
  readonly branch: string;
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly type: (typeof AttendanceExceptionType)[keyof typeof AttendanceExceptionType];
  readonly status?: (typeof AttendanceExceptionStatus)[keyof typeof AttendanceExceptionStatus];
  /** Required for LATE and EARLY_LEAVE (> 0). */
  readonly minutes?: number;
  /** Required for every type but INCOMPLETE. */
  readonly shiftId?: string;
  /** Required for every type but ABSENT. */
  readonly recordId?: string;
  readonly detectedAt?: string;
  /** Resolved by Ma Hnin at this time (a status other than OPEN). */
  readonly resolvedAt?: string;
  readonly reason?: string;
  readonly leaveId?: string;
  /** `updated_at` — later than `resolvedAt` for a resolved exception "changed after resolution". */
  readonly updatedAt?: string;
}

/** One exception; returns its id. A resolved one is resolved by Ma Hnin (E002). */
export async function exceptionRow(prisma: PrismaService, spec: ExceptionSpec): Promise<string> {
  const id = randomUUID();
  const status = spec.status ?? AttendanceExceptionStatus.OPEN;
  const open = status === AttendanceExceptionStatus.OPEN;
  const detectedAt = new Date(spec.detectedAt ?? `${spec.date}T10:30:00+06:30`);
  // The DB asks a reason of EXCUSED and VOID (attendance_exceptions_resolution_chk).
  const needsReason =
    status === AttendanceExceptionStatus.EXCUSED || status === AttendanceExceptionStatus.VOID;
  const reason = open ? null : (spec.reason ?? (needsReason ? 'Bus broke down' : null));
  await prisma.attendance_exceptions.create({
    data: {
      id,
      employee_id: employees[spec.who],
      branch_id: spec.branch,
      business_date: new Date(`${spec.date}T00:00:00Z`),
      exception_type: spec.type,
      schedule_shift_id: spec.shiftId ?? null,
      attendance_record_id: spec.recordId ?? null,
      minutes: spec.minutes ?? null,
      detected_at: detectedAt,
      status,
      leave_id: spec.leaveId ?? null,
      resolution_reason: reason,
      resolved_by_user_id: open ? null : users.E002,
      resolved_at: open ? null : new Date(spec.resolvedAt ?? `${spec.date}T11:00:00+06:30`),
      // A resolution is the last change of the row unless the test says otherwise.
      updated_at: new Date(
        spec.updatedAt ?? spec.resolvedAt ?? `${spec.date}T${open ? '10:30' : '11:00'}:00+06:30`,
      ),
    },
  });
  return id;
}

export interface VisitSpec {
  readonly performer: FixturePerson;
  /** The user who started it; the performer's own by default. */
  readonly recorder?: FixturePerson;
  readonly branch: string;
  readonly startedAt: string;
  readonly completedAt?: string;
  readonly finishedAt?: string;
}

/** One visit: STARTED, COMPLETED or FINISHED by which times are given; returns its id. */
export async function evidenceVisit(prisma: PrismaService, spec: VisitSpec): Promise<string> {
  const id = randomUUID();
  const startedAt = new Date(spec.startedAt);
  const completed = spec.completedAt === undefined ? null : new Date(spec.completedAt);
  const finished = spec.finishedAt === undefined ? null : new Date(spec.finishedAt);
  const status = finished !== null ? 3 : completed !== null ? 2 : 1;
  const starter = users[spec.recorder ?? spec.performer];
  await prisma.visits.create({
    data: {
      id,
      client_request_id: randomUUID(),
      branch_id: spec.branch,
      performed_by_employee_id: employees[spec.performer],
      proxy_reason: spec.recorder === undefined ? null : 1,
      started_by_user_id: starter,
      started_at: startedAt,
      business_date: new Date(`${spec.startedAt.slice(0, 10)}T00:00:00Z`),
      status,
      completed_at: completed,
      completed_by_user_id: completed === null ? null : starter,
      finished_at: finished,
    },
  });
  return id;
}
