import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { DayPortion, LeaveStatus } from '../constants/status.js';
import {
  LeaveLimits,
  leaveAffectedBookingSchema,
  leaveApproveSchema,
  leaveCancelSchema,
  leaveCreateSchema,
  leavePageSchema,
  leaveRejectSchema,
  leaveSchema,
  leaveUpdateSchema,
  leavesQuerySchema,
  myLeavesQuerySchema,
} from './leaves.js';

// add-leave-requests task 1.4 — the limits and field codes of design D8 (API-ERR-03 · CG-API-03): spec "Dates
// and day portion of a leave", "A pending leave is edited …", "A pending leave is rejected with a note" and the
// two lists. `errors[].code` is the Zod issue name (or the catalogue code behind `code:`), so they are pinned here.

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};

const TYPE = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e01';
const EMPLOYEE = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e02';
const EXPECTED = '2026-10-05T09:30:00.000+06:30';
const body = (members: Record<string, unknown> = {}) => ({
  leave_type_id: TYPE,
  start_date: '2026-10-08',
  end_date: '2026-10-08',
  day_portion: DayPortion.FULL,
  ...members,
});

describe('add-leave-requests · leave · create schema (task 1.4)', () => {
  it('passes the body of Ko Aung’s request and keeps the optional employee and reason', () => {
    expect(leaveCreateSchema.parse(body())).toStrictEqual(body());
    expect(leaveCreateSchema.parse(body({ employee_id: EMPLOYEE, reason: 'Fever' }))).toStrictEqual(
      body({ employee_id: EMPLOYEE, reason: 'Fever' }),
    );
    expect(leaveCreateSchema.parse(body({ employee_id: null })).employee_id).toBeNull();
  });

  it('dates are YYYY-MM-DD: a date-time, a day that does not exist and a slashed date are refused', () => {
    for (const bad of ['2026-10-08T00:00:00+06:30', '2026-02-30', '08/Oct/2026', '']) {
      expect(issuesOf(leaveCreateSchema, body({ start_date: bad }))).toMatchObject([
        { path: ['start_date'] },
      ]);
    }
    expect(issuesOf(leaveCreateSchema, body({ end_date: undefined }))).toMatchObject([
      { code: 'invalid_type', path: ['end_date'] },
    ]);
  });

  it('end_date 07/Oct before start_date 08/Oct → end_before_start on end_date; the same day passes', () => {
    expect(issuesOf(leaveCreateSchema, body({ end_date: '2026-10-07' }))).toMatchObject([
      { message: 'code:end_before_start', path: ['end_date'] },
    ]);
    expect(leaveCreateSchema.safeParse(body({ end_date: '2026-10-09' })).success).toBe(true);
    expect(leaveCreateSchema.safeParse(body()).success).toBe(true);
  });

  it('day_portion is required and one of 1, 2, 3 — missing and 4 are refused on day_portion', () => {
    for (const portion of [DayPortion.FULL, DayPortion.MORNING, DayPortion.AFTERNOON])
      expect(leaveCreateSchema.safeParse(body({ day_portion: portion })).success).toBe(true);
    expect(issuesOf(leaveCreateSchema, body({ day_portion: undefined }))).toMatchObject([
      { path: ['day_portion'] },
    ]);
    expect(issuesOf(leaveCreateSchema, body({ day_portion: 4 }))).toMatchObject([
      { code: 'invalid_value', path: ['day_portion'] },
    ]);
    expect(issuesOf(leaveCreateSchema, body({ day_portion: 0 }))).toMatchObject([
      { path: ['day_portion'] },
    ]);
  });

  it('a half day over two dates is not a schema error (422 half_day_single_date belongs to the write)', () => {
    expect(
      leaveCreateSchema.safeParse(body({ day_portion: DayPortion.MORNING, end_date: '2026-10-09' }))
        .success,
    ).toBe(true);
  });

  it('reason: 1,000 characters pass, 1,001 → too_big {maximum 1000}, blank → null, trimmed', () => {
    expect(LeaveLimits.REASON_MAX).toBe(1000);
    expect(leaveCreateSchema.parse(body({ reason: 'x'.repeat(1000) })).reason).toHaveLength(1000);
    expect(issuesOf(leaveCreateSchema, body({ reason: 'x'.repeat(1001) }))).toMatchObject([
      { code: 'too_big', maximum: 1000, path: ['reason'] },
    ]);
    expect(leaveCreateSchema.parse(body({ reason: '  ' })).reason).toBeNull();
    expect(leaveCreateSchema.parse(body({ reason: '  Fever  ' })).reason).toBe('Fever');
    expect(leaveCreateSchema.parse(body()).reason).toBeUndefined();
  });

  it('leave_type_id and employee_id must be UUIDs', () => {
    expect(issuesOf(leaveCreateSchema, body({ leave_type_id: 'sick' }))).toMatchObject([
      { path: ['leave_type_id'] },
    ]);
    expect(issuesOf(leaveCreateSchema, body({ employee_id: 'ko-min' }))).toMatchObject([
      { path: ['employee_id'] },
    ]);
  });
});

describe('add-leave-requests · leave · update schema (task 1.4)', () => {
  it('needs expected_updated_at: without it → invalid_type; every other member is optional', () => {
    expect(issuesOf(leaveUpdateSchema, { reason: 'Fever' })).toMatchObject([
      { code: 'invalid_type', path: ['expected_updated_at'] },
    ]);
    expect(leaveUpdateSchema.parse({ expected_updated_at: EXPECTED })).toStrictEqual({
      expected_updated_at: EXPECTED,
    });
  });

  it('takes the create members except employee_id, which is stripped', () => {
    const parsed = leaveUpdateSchema.parse({
      expected_updated_at: EXPECTED,
      employee_id: EMPLOYEE,
      leave_type_id: TYPE,
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      day_portion: DayPortion.MORNING,
      reason: '  ',
    });
    expect(parsed).toStrictEqual({
      expected_updated_at: EXPECTED,
      leave_type_id: TYPE,
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      day_portion: DayPortion.MORNING,
      reason: null,
    });
  });

  it('an end before a start sent together → end_before_start on end_date; one date alone passes', () => {
    expect(
      issuesOf(leaveUpdateSchema, {
        expected_updated_at: EXPECTED,
        start_date: '2026-10-08',
        end_date: '2026-10-07',
      }),
    ).toMatchObject([{ message: 'code:end_before_start', path: ['end_date'] }]);
    expect(
      leaveUpdateSchema.safeParse({ expected_updated_at: EXPECTED, end_date: '2026-10-07' })
        .success,
    ).toBe(true);
  });

  it('reason 1,001 characters → too_big; day_portion 4 refused', () => {
    expect(
      issuesOf(leaveUpdateSchema, { expected_updated_at: EXPECTED, reason: 'x'.repeat(1001) }),
    ).toMatchObject([{ code: 'too_big', maximum: 1000, path: ['reason'] }]);
    expect(
      issuesOf(leaveUpdateSchema, { expected_updated_at: EXPECTED, day_portion: 4 }),
    ).toMatchObject([{ path: ['day_portion'] }]);
  });
});

describe('add-leave-requests · leave · the three notes (task 1.4)', () => {
  it('reject: decision_note is required, 1 – 500 characters', () => {
    expect(LeaveLimits.NOTE_MAX).toBe(500);
    expect(issuesOf(leaveRejectSchema, {})).toMatchObject([
      { code: 'invalid_type', path: ['decision_note'] },
    ]);
    expect(issuesOf(leaveRejectSchema, { decision_note: '' })).toMatchObject([
      { code: 'too_small', minimum: 1, path: ['decision_note'] },
    ]);
    expect(issuesOf(leaveRejectSchema, { decision_note: '   ' })).toMatchObject([
      { code: 'too_small', path: ['decision_note'] },
    ]);
    expect(issuesOf(leaveRejectSchema, { decision_note: 'x'.repeat(501) })).toMatchObject([
      { code: 'too_big', maximum: 500, path: ['decision_note'] },
    ]);
    expect(leaveRejectSchema.parse({ decision_note: 'x'.repeat(500) }).decision_note).toHaveLength(
      500,
    );
  });

  it('approve: decision_note is optional, at most 500 characters', () => {
    expect(leaveApproveSchema.parse({})).toStrictEqual({});
    expect(leaveApproveSchema.parse({ decision_note: 'OK' })).toStrictEqual({
      decision_note: 'OK',
    });
    expect(issuesOf(leaveApproveSchema, { decision_note: 'x'.repeat(501) })).toMatchObject([
      { code: 'too_big', maximum: 500, path: ['decision_note'] },
    ]);
  });

  it('cancel: note is optional, at most 500 characters', () => {
    expect(leaveCancelSchema.parse({})).toStrictEqual({});
    expect(leaveCancelSchema.parse({ note: 'Barber is back' })).toStrictEqual({
      note: 'Barber is back',
    });
    expect(issuesOf(leaveCancelSchema, { note: 'x'.repeat(501) })).toMatchObject([
      { code: 'too_big', maximum: 500, path: ['note'] },
    ]);
  });
});

describe('add-leave-requests · leave · the list queries (task 1.4)', () => {
  it('GET /v1/leaves: defaults, status repeatable 0 – 3, a single status is a list', () => {
    expect(leavesQuerySchema.parse({})).toStrictEqual({ limit: 25 });
    expect(leavesQuerySchema.parse({ status: '1' }).status).toStrictEqual([LeaveStatus.PENDING]);
    expect(leavesQuerySchema.parse({ status: ['0', '3'] }).status).toStrictEqual([0, 3]);
    expect(issuesOf(leavesQuerySchema, { status: '4' })).toMatchObject([{ path: ['status', 0] }]);
    expect(issuesOf(leavesQuerySchema, { status: '' })).toMatchObject([{ path: ['status', 0] }]);
  });

  it('branch_id, employee_id, from, to and cursor are read as written', () => {
    const query = {
      branch_id: TYPE,
      employee_id: EMPLOYEE,
      from: '2026-10-06',
      to: '2026-10-08',
      cursor: 'abc',
      limit: '50',
    };
    expect(leavesQuerySchema.parse(query)).toStrictEqual({ ...query, limit: 50 });
    expect(issuesOf(leavesQuerySchema, { branch_id: 'B3' })).toMatchObject([
      { path: ['branch_id'] },
    ]);
  });

  it('limit is 1 – 100 with 25 by default', () => {
    expect(leavesQuerySchema.parse({ limit: '1' }).limit).toBe(1);
    expect(leavesQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    expect(issuesOf(leavesQuerySchema, { limit: '0' })).toMatchObject([
      { code: 'too_small', path: ['limit'] },
    ]);
    expect(issuesOf(leavesQuerySchema, { limit: '101' })).toMatchObject([
      { code: 'too_big', path: ['limit'] },
    ]);
  });

  it('to before from → end_before_start on to; the same day passes', () => {
    expect(issuesOf(leavesQuerySchema, { from: '2026-10-08', to: '2026-10-06' })).toMatchObject([
      { message: 'code:end_before_start', path: ['to'] },
    ]);
    expect(leavesQuerySchema.safeParse({ from: '2026-10-08', to: '2026-10-08' }).success).toBe(
      true,
    );
    expect(leavesQuerySchema.safeParse({ to: '2026-10-06' }).success).toBe(true);
  });

  it('GET /v1/me/leaves: status, cursor and limit only', () => {
    expect(myLeavesQuerySchema.parse({})).toStrictEqual({ limit: 25 });
    expect(
      myLeavesQuerySchema.parse({ status: '1', cursor: 'abc', limit: '10', employee_id: EMPLOYEE }),
    ).toStrictEqual({ status: [1], cursor: 'abc', limit: 10 });
  });
});

describe('add-leave-requests · leave · the response schemas (task 1.5)', () => {
  const booking = {
    booking_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e10',
    branch_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e11',
    starts_at: '2026-10-08T10:00:00+06:30',
    ends_at: '2026-10-08T10:30:00+06:30',
    customer_name: 'Ma Su',
    status: 1,
  };
  const leave = {
    id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e20',
    employee_id: EMPLOYEE,
    employee: { id: EMPLOYEE, name_mm: 'ကိုအောင်', name_en: 'Ko Aung' },
    leave_type_id: TYPE,
    leave_type: { id: TYPE, name_mm: 'လစာရခွင့်', name_en: 'Paid leave', is_paid: true },
    start_date: '2026-10-08',
    end_date: '2026-10-08',
    day_portion: 1,
    status: 1,
    reason: null,
    requested_by_user_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e30',
    decided_by_user_id: null,
    decided_at: null,
    decision_note: null,
    cancelled_by_user_id: null,
    cancelled_at: null,
    created_at: '2026-10-05T09:00:00+06:30',
    updated_at: '2026-10-05T09:00:00.000+06:30',
  };

  it('an affected booking is BOOKED only (status 1) and carries nothing else', () => {
    expect(leaveAffectedBookingSchema.parse(booking)).toStrictEqual(booking);
    expect(issuesOf(leaveAffectedBookingSchema, { ...booking, status: 3 })).toMatchObject([
      { path: ['status'] },
    ]);
    expect(issuesOf(leaveAffectedBookingSchema, { ...booking, notes: 'x' })).toMatchObject([
      { code: 'unrecognized_keys' },
    ]);
  });

  it('a leave carries the names of its type and employee (LR6); affected_bookings is optional', () => {
    expect(leaveSchema.parse(leave)).toStrictEqual(leave);
    expect(leaveSchema.parse({ ...leave, affected_bookings: [booking] }).affected_bookings).toEqual(
      [booking],
    );
    expect(issuesOf(leaveSchema, { ...leave, employee: undefined })).toMatchObject([
      { path: ['employee'] },
    ]);
    expect(issuesOf(leaveSchema, { ...leave, leave_type: { id: TYPE } })).toMatchObject([
      { path: ['leave_type', 'name_mm'] },
      { path: ['leave_type', 'name_en'] },
      { path: ['leave_type', 'is_paid'] },
    ]);
    expect(issuesOf(leaveSchema, { ...leave, status: 4 })).toMatchObject([{ path: ['status'] }]);
    expect(issuesOf(leaveSchema, { ...leave, extra: 1 })).toMatchObject([
      { code: 'unrecognized_keys' },
    ]);
  });

  it('a page is { items, next_cursor, total } with total null', () => {
    const page = { items: [leave], next_cursor: null, total: null };
    expect(leavePageSchema.parse(page)).toStrictEqual(page);
    expect(leavePageSchema.parse({ ...page, next_cursor: 'abc' }).next_cursor).toBe('abc');
    expect(issuesOf(leavePageSchema, { items: [] })).toMatchObject([
      { path: ['next_cursor'] },
      { path: ['total'] },
    ]);
  });
});
