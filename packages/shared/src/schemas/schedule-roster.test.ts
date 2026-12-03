import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import {
  CONFLICT_REASONS,
  conflictsQuerySchema,
  dayResetRequestSchema,
  scheduleConflictSchema,
  shiftArchiveSchema,
  shiftCreateSchema,
  shiftUpdateSchema,
} from './schedule.js';

// add-schedule-roster task 2.1 — the bodies and the query of P2.SHF.03 / 04 / 05 / 07 / 08 (API Part 2
// v1.6 · design D2 · Part 2 §13b: a schema error before any 422). Ko Aung at B3 (spec-fixtures §2).
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';

/** The `errors[]` the API answers for a schema failure: the catalogue code or the Zod issue name. */
function fieldErrorsOf(schema: z.ZodType, value: unknown): { field: string; code: string }[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({
    field: issue.path.join('.'),
    code: issue.message.startsWith(CATALOGUE_CODE_PREFIX)
      ? issue.message.slice(CATALOGUE_CODE_PREFIX.length)
      : issue.code,
  }));
}

const create = (start: string, end: string) => ({
  employee_id: KO_AUNG,
  branch_id: B3,
  shift_date: '2026-10-11',
  start_time: start,
  end_time: end,
});

describe('add-schedule-roster · scheduling · A manual shift is checked like a pattern segment — schema', () => {
  it('accepts a shift whose end is after its start', () => {
    expect(shiftCreateSchema.safeParse(create('10:00', '16:00')).success).toBe(true);
  });

  it('Scenario: End before start — 400 end_before_start on end_time (also an equal end)', () => {
    expect(fieldErrorsOf(shiftCreateSchema, create('16:00', '15:00'))).toStrictEqual([
      { field: 'end_time', code: 'end_before_start' },
    ]);
    expect(fieldErrorsOf(shiftCreateSchema, create('16:00', '16:00'))).toStrictEqual([
      { field: 'end_time', code: 'end_before_start' },
    ]);
  });

  it('a malformed time is its own issue, not an order failure', () => {
    expect(fieldErrorsOf(shiftCreateSchema, create('9:00', '16:00'))).toStrictEqual([
      { field: 'start_time', code: 'invalid_format' },
    ]);
  });
});

describe('add-schedule-roster · scheduling · A shift is edited — schema', () => {
  const stamp = '2026-10-05T10:00:00.123+06:30';

  it('needs one of branch, start and end', () => {
    expect(fieldErrorsOf(shiftUpdateSchema, { expected_updated_at: stamp })).toStrictEqual([
      { field: '', code: 'too_small' },
    ]);
    expect(
      shiftUpdateSchema.safeParse({ end_time: '17:00', expected_updated_at: stamp }).success,
    ).toBe(true);
  });

  it('needs expected_updated_at, with its offset', () => {
    expect(fieldErrorsOf(shiftUpdateSchema, { end_time: '17:00' })).toStrictEqual([
      { field: 'expected_updated_at', code: 'invalid_type' },
    ]);
    expect(
      fieldErrorsOf(shiftUpdateSchema, { end_time: '17:00', expected_updated_at: '2026-10-05' }),
    ).toStrictEqual([{ field: 'expected_updated_at', code: 'invalid_format' }]);
  });

  it('checks the order only when both times are sent', () => {
    expect(
      fieldErrorsOf(shiftUpdateSchema, {
        start_time: '17:00',
        end_time: '09:00',
        expected_updated_at: stamp,
      }),
    ).toStrictEqual([{ field: 'end_time', code: 'end_before_start' }]);
    expect(
      shiftUpdateSchema.safeParse({ start_time: '17:00', expected_updated_at: stamp }).success,
    ).toBe(true);
  });
});

describe('add-schedule-roster · scheduling · Remove, reset and conflicts — schema', () => {
  it('a removal note is at most 500 characters and optional', () => {
    expect(shiftArchiveSchema.safeParse({}).success).toBe(true);
    expect(shiftArchiveSchema.safeParse({ note: 'x'.repeat(500) }).success).toBe(true);
    expect(fieldErrorsOf(shiftArchiveSchema, { note: 'x'.repeat(501) })).toStrictEqual([
      { field: 'note', code: 'too_big' },
    ]);
  });

  it('a reset names an employee and a date', () => {
    expect(
      dayResetRequestSchema.safeParse({ employee_id: KO_AUNG, date: '2026-10-08' }).success,
    ).toBe(true);
    expect(fieldErrorsOf(dayResetRequestSchema, { employee_id: KO_AUNG })).toStrictEqual([
      { field: 'date', code: 'invalid_type' },
    ]);
  });

  it('Scenario: The 42-date limit — 42 dates pass, a 43rd is too_big on to, an earlier to is end_before_start', () => {
    const query = (to: string) => ({ branch_id: B3, from: '2026-10-05', to });
    expect(conflictsQuerySchema.safeParse(query('2026-11-15')).success).toBe(true);
    expect(fieldErrorsOf(conflictsQuerySchema, query('2026-11-16'))).toStrictEqual([
      { field: 'to', code: 'too_big' },
    ]);
    expect(fieldErrorsOf(conflictsQuerySchema, query('2026-10-04'))).toStrictEqual([
      { field: 'to', code: 'end_before_start' },
    ]);
  });

  it('the seven reasons are listed in the order of a booking’s items', () => {
    expect(CONFLICT_REASONS).toStrictEqual([
      'no_shift',
      'on_leave',
      'branch_closed',
      'not_eligible',
      'not_assigned',
      'employee_inactive',
      'service_inactive',
    ]);
    const item = {
      booking_id: '0199a3f2-0000-7000-8003-00000000b001',
      employee_id: KO_AUNG,
      branch_id: B3,
      starts_at: '2026-10-09T16:00:00+06:30',
      ends_at: '2026-10-09T16:30:00+06:30',
      reason: 'no_shift',
    };
    expect(scheduleConflictSchema.safeParse(item).success).toBe(true);
    expect(scheduleConflictSchema.safeParse({ ...item, reason: 'other' }).success).toBe(false);
  });
});
