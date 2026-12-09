import { randomUUID } from 'node:crypto';

import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  ClockOutSource,
  DayPortion,
  LeaveStatus,
  ManualReason,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { exceptionRow } from './attendance-manager.js';
import { leaveRow } from './leaves.js';

// add-reports-operations task 1.7 (design "Scenario rows" — attendance and leave) — the shifts, records, exceptions and
// leaves of Ko Min (E005) and Ko Aung (E004) at B3 in October 2026, written directly so the report ⑧ tests start from
// the figures of the design: Ko Min scheduled 4 (01, 02, 03, 05/Oct), present 2, LATE 15 min, ABSENT 1, INCOMPLETE 1,
// manual 1, exceptions OPEN 3 / EXCUSED 1; Ko Aung scheduled 3, present 3, LATE 12 min, OPEN 1; leaves Paid 01/Oct FULL
// and 02/Oct MORNING APPROVED, Sick (Ko Min) 04/Oct PENDING, Paid 08/Oct APPROVED. Test data only, never seeded.

const { branches, employees, users, leaveTypes } = FIXTURE_IDS;
const B3 = branches.B3;
const mmt = (day: string, time: string): Date => new Date(`${day}T${time}:00+06:30`);
const dateColumn = (day: string): Date => new Date(`${day}T00:00:00Z`);

export interface AttendanceScenario {
  /** Ids of the exceptions by name. */
  readonly exceptions: Readonly<
    Record<'minAbsent01' | 'minAbsent02' | 'minIncomplete03' | 'minLate05' | 'aungLate03', string>
  >;
}

async function shiftOf(
  prisma: PrismaService,
  who: 'E004' | 'E005',
  day: string,
  from = '10:00',
): Promise<string> {
  const id = randomUUID();
  await prisma.schedule_shifts.create({
    data: {
      id,
      employee_id: employees[who],
      branch_id: B3,
      shift_date: dateColumn(day),
      starts_at: mmt(day, from),
      ends_at: mmt(day, '20:00'),
      source: 2,
    },
  });
  return id;
}

async function qrToken(prisma: PrismaService): Promise<string> {
  const found = await prisma.branch_attendance_qr_tokens.findFirst({
    where: { branch_id: B3, revoked_at: null },
    select: { id: true },
  });
  if (found !== null) return found.id;
  const id = randomUUID();
  await prisma.branch_attendance_qr_tokens.create({
    data: {
      id,
      branch_id: B3,
      token: `report8-${id.slice(0, 8)}`,
      created_by_user_id: users.E001,
    },
  });
  return id;
}

interface RecordInput {
  readonly who: 'E004' | 'E005';
  readonly day: string;
  readonly from: string;
  readonly to: string | null;
  readonly shiftId: string | null;
  readonly manual?: boolean;
  readonly autoClosed?: boolean;
}

async function record(prisma: PrismaService, input: RecordInput, token: string): Promise<string> {
  const id = randomUUID();
  const base = {
    id,
    employee_id: employees[input.who],
    branch_id: B3,
    business_date: dateColumn(input.day),
    clock_in_at: mmt(input.day, input.from),
    clock_out_at: input.to === null ? null : mmt(input.day, input.to),
    clock_out_source:
      input.to === null
        ? null
        : input.autoClosed === true
          ? ClockOutSource.AUTO_SHIFT_END
          : ClockOutSource.SELF,
    schedule_shift_id: input.shiftId,
  };
  await prisma.attendance_records.create({
    data:
      input.manual === true
        ? {
            ...base,
            method: 2,
            manual_reason: ManualReason.PHONE_UNAVAILABLE,
            entered_by_user_id: users.E002,
          }
        : {
            ...base,
            method: 1,
            qr_token_id: token,
            clock_in_latitude: 16.7804,
            clock_in_longitude: 96.16,
            clock_in_distance_meters: 20,
          },
  });
  return id;
}

/** The attendance and leave rows of design.md "Scenario rows"; returns the exception ids. */
export async function seedAttendanceScenario(prisma: PrismaService): Promise<AttendanceScenario> {
  const token = await qrToken(prisma);
  const min01 = await shiftOf(prisma, 'E005', '2026-10-01');
  const min02 = await shiftOf(prisma, 'E005', '2026-10-02');
  const min03 = await shiftOf(prisma, 'E005', '2026-10-03');
  const min05 = await shiftOf(prisma, 'E005', '2026-10-05');
  const aung02 = await shiftOf(prisma, 'E004', '2026-10-02', '13:00');
  const aung03 = await shiftOf(prisma, 'E004', '2026-10-03');
  const aung05 = await shiftOf(prisma, 'E004', '2026-10-05');

  const minRecord03 = await record(
    prisma,
    {
      who: 'E005',
      day: '2026-10-03',
      from: '10:00',
      to: '20:00',
      shiftId: min03,
      autoClosed: true,
    },
    token,
  );
  const minRecord05 = await record(
    prisma,
    { who: 'E005', day: '2026-10-05', from: '10:15', to: null, shiftId: min05, manual: true },
    token,
  );
  await record(
    prisma,
    { who: 'E004', day: '2026-10-02', from: '13:00', to: '20:00', shiftId: aung02 },
    token,
  );
  const aungRecord03 = await record(
    prisma,
    { who: 'E004', day: '2026-10-03', from: '10:12', to: '20:00', shiftId: aung03 },
    token,
  );
  await record(
    prisma,
    { who: 'E004', day: '2026-10-05', from: '10:00', to: null, shiftId: aung05 },
    token,
  );

  const exceptions = {
    minAbsent01: await exceptionRow(prisma, {
      who: 'E005',
      branch: B3,
      date: '2026-10-01',
      type: AttendanceExceptionType.ABSENT,
      status: AttendanceExceptionStatus.EXCUSED,
      shiftId: min01,
      reason: 'Family emergency',
    }),
    minAbsent02: await exceptionRow(prisma, {
      who: 'E005',
      branch: B3,
      date: '2026-10-02',
      type: AttendanceExceptionType.ABSENT,
      shiftId: min02,
    }),
    minIncomplete03: await exceptionRow(prisma, {
      who: 'E005',
      branch: B3,
      date: '2026-10-03',
      type: AttendanceExceptionType.INCOMPLETE,
      recordId: minRecord03,
    }),
    minLate05: await exceptionRow(prisma, {
      who: 'E005',
      branch: B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.LATE,
      minutes: 15,
      shiftId: min05,
      recordId: minRecord05,
    }),
    aungLate03: await exceptionRow(prisma, {
      who: 'E004',
      branch: B3,
      date: '2026-10-03',
      type: AttendanceExceptionType.LATE,
      minutes: 12,
      shiftId: aung03,
      recordId: aungRecord03,
    }),
  };

  await leaveRow(prisma, { employee: 'E004', start: '2026-10-01', status: LeaveStatus.APPROVED });
  await leaveRow(prisma, {
    employee: 'E004',
    start: '2026-10-02',
    portion: DayPortion.MORNING,
    status: LeaveStatus.APPROVED,
  });
  await leaveRow(prisma, {
    employee: 'E005',
    start: '2026-10-04',
    typeId: leaveTypes.SICK_LEAVE,
    status: LeaveStatus.PENDING,
  });
  await leaveRow(prisma, { employee: 'E004', start: '2026-10-08', status: LeaveStatus.APPROVED });
  return { exceptions };
}
