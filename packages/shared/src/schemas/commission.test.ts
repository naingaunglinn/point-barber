import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { CommissionPlanStatus as Status } from '../constants/status.js';
import {
  CommissionLimits,
  assignmentWithdrawSchema,
  commissionPlanCreateSchema as create,
  commissionPlanNewVersionSchema as newVersion,
  commissionPlanUpdateSchema as update,
  commissionPlansQuerySchema as plansQuery,
  commissionPreviewQuerySchema as previewQuery,
  planAssignmentCreateSchema as assign,
  planAssignmentUpdateSchema as assignmentUpdate,
  planAssignmentsQuerySchema as assignmentsQuery,
} from './commission.js';

// add-commission-plans task 1.5 — the P5.COM / P5.CPA / P5.CMS request schemas at each limit
// (API-ERR-03 · CG-API-03 · API-DATA-02): name 150/151, 10/11 tiers, note 1,000/1,001, 1500.5 and -1
// amounts, a blank reason. A rate that breaks a rule is not a shape error (422 `tiers_invalid`).

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const ID = '0199b2a4-6c00-7000-8000-000000000001';
const AT = '2026-10-05T10:00:00.123+06:30';
const POINT = [
  { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
  { from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
];

describe('commissionPlanCreateSchema (P5.COM.02)', () => {
  it('takes the Point plan; a missing to_amount is null; blank names are trimmed', () => {
    const body = create.parse({
      name_mm: '  Point v2  ',
      tiers: [{ from_amount: 0, rate_percent: 12.5 }],
    });
    expect(body.name_mm).toBe('Point v2');
    expect(body.tiers).toStrictEqual([{ from_amount: 0, to_amount: null, rate_percent: 12.5 }]);
    expect(create.parse({ name_mm: 'Point', tiers: POINT }).tiers).toStrictEqual(POINT);
  });

  it('name 150 passes, 151 and blank fail', () => {
    const tiers = POINT;
    expect(
      create.safeParse({ name_mm: 'a'.repeat(CommissionLimits.NAME_MAX), tiers }).success,
    ).toBe(true);
    expect(fails(create, { name_mm: 'a'.repeat(151), tiers })).toStrictEqual(['name_mm:too_big']);
    expect(fails(create, { name_mm: '   ', tiers })).toStrictEqual(['name_mm:too_small']);
    expect(fails(create, { name_mm: 'x', name_en: 'a'.repeat(151), tiers })).toStrictEqual([
      'name_en:too_big',
    ]);
  });

  it('10 tiers pass, 11 and none fail', () => {
    const tier = { from_amount: 0, rate_percent: 10 };
    expect(create.safeParse({ name_mm: 'x', tiers: Array(10).fill(tier) }).success).toBe(true);
    expect(fails(create, { name_mm: 'x', tiers: Array(11).fill(tier) })).toStrictEqual([
      'tiers:too_big',
    ]);
    expect(fails(create, { name_mm: 'x', tiers: [] })).toStrictEqual(['tiers:too_small']);
    expect(fails(create, { name_mm: 'x' })).toStrictEqual(['tiers:invalid_type']);
  });

  it('1500.5 and -1 are shape errors, whole amounts are not', () => {
    const at = (start: number) => ({
      name_mm: 'x',
      tiers: [{ from_amount: start, rate_percent: 10 }],
    });
    expect(fails(create, at(1500.5))).toStrictEqual(['tiers.0.from_amount:invalid_type']);
    expect(fails(create, at(-1))).toStrictEqual(['tiers.0.from_amount:too_small']);
    expect(create.safeParse(at(1500)).success).toBe(true);
    expect(
      fails(create, { name_mm: 'x', tiers: [{ from_amount: 0, to_amount: -5, rate_percent: 1 }] }),
    ).toStrictEqual(['tiers.0.to_amount:too_small']);
  });

  it('leaves a rule-breaking rate to validateTiers (100.01 and 12.505 parse)', () => {
    for (const rate of [100.01, 12.505, 0, 100]) {
      expect(
        create.safeParse({ name_mm: 'x', tiers: [{ from_amount: 0, rate_percent: rate }] }).success,
      ).toBe(true);
    }
    expect(
      fails(create, { name_mm: 'x', tiers: [{ from_amount: 0, rate_percent: '15' }] }),
    ).toStrictEqual(['tiers.0.rate_percent:invalid_type']);
  });

  it('strips unknown members', () => {
    const body = create.parse({ name_mm: 'x', tiers: POINT, status: 0, id: ID });
    expect(Object.keys(body).sort()).toStrictEqual(['name_mm', 'tiers']);
  });
});

describe('commissionPlanUpdateSchema (P5.COM.04) and commissionPlanNewVersionSchema (P5.COM.05)', () => {
  it('needs expected_updated_at and nothing else', () => {
    expect(update.parse({ expected_updated_at: AT })).toStrictEqual({ expected_updated_at: AT });
    expect(fails(update, { name_mm: 'x' })).toStrictEqual(['expected_updated_at:invalid_type']);
    expect(fails(update, { expected_updated_at: '2026-10-05 10:00' })).toStrictEqual([
      'expected_updated_at:invalid_format',
    ]);
  });

  it('status is 0 or 1; a plan list is bounded like a create', () => {
    expect(update.parse({ expected_updated_at: AT, status: Status.INACTIVE }).status).toBe(0);
    expect(fails(update, { expected_updated_at: AT, status: 2 })).toStrictEqual([
      'status:invalid_value',
    ]);
    expect(fails(update, { expected_updated_at: AT, tiers: [] })).toStrictEqual([
      'tiers:too_small',
    ]);
  });

  it('a new version may be an empty body (the default name is the service)', () => {
    expect(newVersion.parse({})).toStrictEqual({});
    expect(newVersion.parse({ name_mm: 'Point v2', tiers: POINT }).tiers).toHaveLength(2);
    expect(fails(newVersion, { name_mm: 'a'.repeat(151) })).toStrictEqual(['name_mm:too_big']);
  });
});

describe('planAssignmentCreateSchema (P5.CPA.02) and planAssignmentUpdateSchema (P5.CPA.03)', () => {
  const base = { employee_id: ID, commission_plan_id: ID, effective_from: '2026-09-01' };

  it('takes the required members; branch and end are optional or null', () => {
    expect(assign.parse(base)).toStrictEqual(base);
    expect(assign.parse({ ...base, branch_id: null, effective_to: null }).branch_id).toBeNull();
    expect(fails(assign, { ...base, effective_from: '2026-9-1' })).toStrictEqual([
      'effective_from:invalid_format',
    ]);
    expect(fails(assign, { ...base, employee_id: 'x' })).toStrictEqual([
      'employee_id:invalid_format',
    ]);
  });

  it('note 1,000 passes and 1,001 fails, on create and on update', () => {
    expect(assign.safeParse({ ...base, note: 'n'.repeat(CommissionLimits.NOTE_MAX) }).success).toBe(
      true,
    );
    expect(fails(assign, { ...base, note: 'n'.repeat(1001) })).toStrictEqual(['note:too_big']);
    expect(
      fails(assignmentUpdate, { expected_updated_at: AT, note: 'n'.repeat(1001) }),
    ).toStrictEqual(['note:too_big']);
  });

  it('update: null reopens the row and an absent member is left alone', () => {
    expect(assignmentUpdate.parse({ expected_updated_at: AT, effective_to: null })).toStrictEqual({
      expected_updated_at: AT,
      effective_to: null,
    });
    expect(assignmentUpdate.parse({ expected_updated_at: AT })).toStrictEqual({
      expected_updated_at: AT,
    });
    expect(fails(assignmentUpdate, { effective_to: '2026-10-31' })).toStrictEqual([
      'expected_updated_at:invalid_type',
    ]);
  });
});

describe('assignmentWithdrawSchema (P5.CPA.04)', () => {
  it('trims the reason; a blank or missing one fails', () => {
    expect(assignmentWithdrawSchema.parse({ reason: '  Wrong start date ' })).toStrictEqual({
      reason: 'Wrong start date',
    });
    expect(fails(assignmentWithdrawSchema, { reason: '   ' })).toStrictEqual(['reason:too_small']);
    expect(fails(assignmentWithdrawSchema, {})).toStrictEqual(['reason:invalid_type']);
  });
});

describe('the list and preview queries', () => {
  it('commission plans: ACTIVE only by default, status repeatable, 2 refused', () => {
    expect(plansQuery.parse({})).toStrictEqual({
      status: [Status.ACTIVE],
      include_archived: false,
    });
    expect(plansQuery.parse({ status: ['0', '1'], include_archived: 'true' })).toStrictEqual({
      status: [0, 1],
      include_archived: true,
    });
    for (const status of ['2', '', 'x'])
      expect(fails(plansQuery, { status })[0]).toMatch(/^status/);
  });

  it('assignments: current and future by default; filters are ids and a date', () => {
    expect(assignmentsQuery.parse({})).toStrictEqual({ include_ended: false });
    expect(assignmentsQuery.parse({ active_on: '2026-09-30', employee_id: ID }).active_on).toBe(
      '2026-09-30',
    );
    expect(fails(assignmentsQuery, { active_on: '30/09/2026' })).toStrictEqual([
      'active_on:invalid_format',
    ]);
    expect(fails(assignmentsQuery, { branch_id: 'B3' })).toStrictEqual([
      'branch_id:invalid_format',
    ]);
  });

  it('preview: month YYYY-MM only', () => {
    expect(previewQuery.parse({ month: '2026-09' })).toStrictEqual({ month: '2026-09' });
    for (const month of ['2026-13', '2026-9', '2026-00', '202609', '2026-09-01'])
      expect(fails(previewQuery, { month })).toStrictEqual(['month:invalid_format']);
    expect(fails(previewQuery, {})).toStrictEqual(['month:invalid_type']);
  });
});
