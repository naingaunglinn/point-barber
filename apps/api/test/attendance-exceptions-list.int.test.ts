import { randomUUID } from 'node:crypto';

import {
  AttendanceExceptionStatus as Status,
  AttendanceExceptionType as Type,
  PayrollRunStatus,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { B, type Caller, E, at, shiftAt } from './helpers/attendance-clock.js';
import { LT, leaveRow } from './helpers/leave-types.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-attendance-records task 2.5 — P5.EXC.01 (P5-RULE-16 · F-P5-05 · AR5 ★ · readings 13 / 14): OPEN by default,
// the repeatable filters, the order and the paging, the payroll effect of each type and status, `locked` for a
// date inside a finalized run and `changed_after_resolution` from `updated_at > resolved_at`. Monday 05/Oct/2026,
// 10:30 AM; September is FINALIZED.
type Item = {
  id: string;
  employee: { id: string };
  business_date: string;
  exception_type: number;
  status: number;
  payroll_effect: string;
  locked: boolean;
  changed_after_resolution: boolean;
  minutes: number | null;
};
type Page = { items: Item[]; next_cursor: string | null };

let t: SeededApp;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let min = '';
let aungLate = '';
const ids: Record<string, string> = {};

const get = (caller: Caller, query: string) =>
  t.http.get(`/api/v1/attendance/exceptions${query}`).set('Cookie', caller.cookie);
const page = async (query: string, caller = hnin): Promise<Page> =>
  (await get(caller, query)).body as Page;

/** A shift, a record and a LATE / EARLY_LEAVE exception of the person on the date. */
async function lateOf(
  who: 'E004' | 'E005',
  date: string,
  options: {
    minutes?: number;
    status?: (typeof Status)[keyof typeof Status];
    type?: (typeof Type)[keyof typeof Type];
  } = {},
): Promise<string> {
  const shiftId = await shiftAt(t, who, B.B3, date, '10:00', '20:00');
  const recordId = await attendanceRecord(t.prisma, {
    who,
    branch: B.B3,
    in: `${date}T10:12:00+06:30`,
    out: `${date}T20:00:00+06:30`,
  });
  return exceptionRow(t.prisma, {
    who,
    branch: B.B3,
    date,
    type: options.type ?? Type.LATE,
    minutes: options.minutes ?? 12,
    shiftId,
    recordId,
    ...(options.status === undefined ? {} : { status: options.status }),
  });
}

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:30:00+06:30') });
  [hnin, zaw, aung] = await Promise.all([t.signIn('E002'), t.signIn('E003'), t.signIn('E004')]);
  at(t, '2026-10-05T10:30:00');
  // The FINALIZED run of September (payroll_runs_status_fields_chk).
  const by = FIXTURE_IDS.users.E001;
  const done = new Date('2026-10-01T09:00:00+06:30');
  await t.prisma.payroll_runs.create({
    data: {
      id: randomUUID(),
      company_id: (await t.prisma.companies.findFirstOrThrow()).id,
      period_start: new Date('2026-09-01T00:00:00Z'),
      period_end: new Date('2026-09-30T00:00:00Z'),
      status: PayrollRunStatus.FINALIZED,
      created_by_user_id: by,
      calculated_at: done,
      calculated_by_user_id: by,
      rules_snapshot: {},
      finalized_at: done,
      finalized_by_user_id: by,
    },
  });
  min = await lateOf('E005', '2026-10-05');
  aungLate = await lateOf('E004', '2026-10-05', { minutes: 7, status: Status.EXCUSED });
});
afterAll(async () => {
  await t.close();
});

describe('add-attendance-records · attendance · The exceptions list carries its payroll effect', () => {
  it('Scenario: The open ones at B3 — only Ko Min’s LATE of 12, deducted, not locked', async () => {
    const res = await page('?branch_id=' + B.B3);
    expect(res.items).toMatchObject([
      {
        id: min,
        employee: { id: E.E005 },
        exception_type: Type.LATE,
        status: Status.OPEN,
        minutes: 12,
        payroll_effect: 'deducted',
        locked: false,
        changed_after_resolution: false,
      },
    ]);
    expect(res.next_cursor).toBeNull();
    expect(res.items.map((item) => item.id)).not.toContain(aungLate);
  });

  it('Scenario: A September exception — status 1 and 3 from 01/Sep to 30/Sep returns the CONFIRMED LATE, locked', async () => {
    ids.sep = await lateOf('E005', '2026-09-29', { status: Status.CONFIRMED });
    const res = await page('?status=1&status=3&from=2026-09-01&to=2026-09-30');
    expect(res.items).toMatchObject([
      { id: ids.sep, business_date: '2026-09-29', locked: true, payroll_effect: 'deducted' },
    ]);
  });

  it('the payroll effect per type and status — OPEN / CONFIRMED deducted; EXCUSED, LEAVE, VOID not; INCOMPLETE never', async () => {
    const record = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: '2026-10-03T10:00:00+06:30',
      out: '2026-10-03T20:00:00+06:30',
    });
    const absentShift = await shiftAt(t, 'E004', B.B3, '2026-10-02', '09:00', '21:00');
    const absentLeaveShift = await shiftAt(t, 'E004', B.B3, '2026-10-01', '09:00', '21:00');
    const absentVoidShift = await shiftAt(t, 'E004', B.B3, '2026-09-30', '09:00', '21:00');
    const rows: [string, string][] = [
      [
        'absent open',
        await exceptionRow(t.prisma, {
          who: 'E004',
          branch: B.B3,
          date: '2026-10-02',
          type: Type.ABSENT,
          shiftId: absentShift,
        }),
      ],
      [
        'incomplete',
        await exceptionRow(t.prisma, {
          who: 'E005',
          branch: B.B3,
          date: '2026-10-03',
          type: Type.INCOMPLETE,
          recordId: record,
        }),
      ],
      [
        'absent leave',
        await exceptionRow(t.prisma, {
          who: 'E004',
          branch: B.B3,
          date: '2026-10-01',
          type: Type.ABSENT,
          shiftId: absentLeaveShift,
          status: Status.LEAVE,
          leaveId: await leaveRow(t.prisma, {
            employee: 'E004',
            typeId: LT.SICK_LEAVE,
            status: 2,
            start: '2026-10-01',
          }),
        }),
      ],
      [
        'absent void',
        await exceptionRow(t.prisma, {
          who: 'E004',
          branch: B.B3,
          date: '2026-09-30',
          type: Type.ABSENT,
          shiftId: absentVoidShift,
          status: Status.VOID,
        }),
      ],
    ];
    const all = await page(
      '?status=0&status=1&status=2&status=3&status=4&from=2026-09-01&limit=100',
    );
    const effects = Object.fromEntries(
      rows.map(([name, id]) => [name, all.items.find((item) => item.id === id)?.payroll_effect]),
    );
    expect(effects).toStrictEqual({
      'absent open': 'deducted',
      incomplete: 'not_deductible',
      'absent leave': 'not_deducted',
      'absent void': 'not_deducted',
    });
    expect(all.items.find((item) => item.id === aungLate)?.payroll_effect).toBe('not_deducted');
    expect(all.items.find((item) => item.id === ids.sep)?.payroll_effect).toBe('deducted');
  });

  it('the type filter repeats, and the board orders by date desc, detection desc, id', async () => {
    const res = await page(
      '?status=0&status=1&status=2&status=3&status=4&from=2026-09-01&limit=100&type=3&type=4',
    );
    expect(new Set(res.items.map((item) => item.exception_type))).toStrictEqual(
      new Set([Type.ABSENT, Type.INCOMPLETE]),
    );
    const all = await page(
      '?status=0&status=1&status=2&status=3&status=4&from=2026-09-01&limit=100',
    );
    const dates = all.items.map((item) => item.business_date);
    expect(dates).toStrictEqual([...dates].sort().reverse());
  });

  it('Scenario: changed after resolution — a CONFIRMED LATE touched after it was resolved is flagged; a new one is not', async () => {
    const id = await lateOf('E004', '2026-10-04', { status: Status.CONFIRMED });
    await t.prisma.attendance_exceptions.update({
      where: { id },
      data: { updated_at: new Date('2026-10-05T10:00:00+06:30') },
    });
    const res = await page('?status=3&from=2026-10-04&to=2026-10-04');
    expect(res.items).toMatchObject([
      { id, status: Status.CONFIRMED, changed_after_resolution: true },
    ]);
    const untouched = await page('?status=2');
    expect(untouched.items.find((item) => item.id === aungLate)?.changed_after_resolution).toBe(
      false,
    );
  });

  it('cursor paging — 25 of 27, then 2, none twice', async () => {
    const shifts: string[] = [];
    for (let day = 1; day <= 27; day += 1) {
      const date = `2026-08-${String(day).padStart(2, '0')}`;
      shifts.push(date);
      await exceptionRow(t.prisma, {
        who: 'E004',
        branch: B.B3,
        date,
        type: Type.ABSENT,
        shiftId: await shiftAt(t, 'E004', B.B3, date, '09:00', '21:00'),
      });
    }
    const query = '?from=2026-08-01&to=2026-08-31';
    const first = await page(query);
    expect(first.items).toHaveLength(25);
    const second = await page(`${query}&cursor=${first.next_cursor ?? ''}`);
    expect(second.items).toHaveLength(2);
    expect(second.next_cursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(27);
  });

  it('Scenario: another branch and a barber — Ko Zaw gets an empty page, Ko Aung 403; to before from is 400', async () => {
    expect((await page(`?branch_id=${B.B3}`, zaw)).items).toStrictEqual([]);
    expect((await get(aung, '')).status).toBe(403);
    const bad = await get(hnin, '?from=2026-10-05&to=2026-10-01');
    expect([bad.status, bad.body.errors]).toStrictEqual([
      400,
      [{ field: 'to', code: 'end_before_start' }],
    ]);
  });
});
