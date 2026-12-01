import {
  commissionPlanSchema,
  commissionPreviewItemSchema,
  planAssignmentSchema,
  tierCommission,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type AssignmentRow,
  type PlanRow,
  type TierRow,
  toCommissionPlanDto,
  toPlanAssignmentDto,
  toPreviewItemDto,
} from './commission-dto.js';

// add-commission-plans task 1.6 — the DTO mappers (design D8 · API-IDEM-04 · CG-API-03): instants in the
// millisecond Myanmar form the client echoes as `expected_updated_at`, money as JSON integers, and every
// answer valid against its response schema.

const MMT_MILLIS = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}\+06:30$/;
const ID = '0199b2a4-6c00-7000-8000-000000000001';
const WROTE = new Date('2026-10-05T03:30:00.123Z'); // 10:00:00.123 in Myanmar

const plan: PlanRow = {
  id: ID,
  name_mm: 'Point ပုံမှန်',
  name_en: null,
  description_mm: null,
  status: 1,
  archived_at: null,
  created_at: WROTE,
  updated_at: new Date('2026-10-05T03:35:00.456Z'),
};
const tiers: TierRow[] = [
  { tier_order: 1, from_amount: 0n, to_amount: 2_250_000n, rate_percent: '15.00' },
  { tier_order: 2, from_amount: 2_250_000n, to_amount: null, rate_percent: '20.00' },
];
const employee = { id: ID, display_name: 'Ko Aung', employee_code: 'E004' };
const row: AssignmentRow = {
  id: ID,
  branch_id: null,
  effective_from: new Date('2026-09-01T00:00:00Z'),
  effective_to: null,
  note: null,
  created_at: WROTE,
  updated_at: WROTE,
};
const refs = {
  employee,
  plan: { id: ID, name_mm: plan.name_mm, name_en: null },
  assigned_by: { user_id: ID, display_name: 'U Kyaw Zin' },
};

describe('add-commission-plans · DTO mappers', () => {
  it('a plan keeps the milliseconds of created_at and updated_at in the Myanmar form', () => {
    const dto = toCommissionPlanDto(plan, tiers, { in_use: true, active_assignment_count: 1 });
    expect(dto.created_at).toBe('2026-10-05T10:00:00.123+06:30');
    expect(dto.updated_at).toBe('2026-10-05T10:05:00.456+06:30');
    expect(dto.created_at).toMatch(MMT_MILLIS);
    expect(dto.updated_at).toMatch(MMT_MILLIS);
    expect(commissionPlanSchema.parse(dto)).toStrictEqual(dto);
  });

  it('a plan with whole-second times still carries .000', () => {
    const dto = toCommissionPlanDto(
      {
        ...plan,
        updated_at: new Date('2026-10-05T03:30:00Z'),
        archived_at: new Date('2026-10-05T03:30:00Z'),
      },
      tiers,
      { in_use: false, active_assignment_count: 0 },
    );
    expect(dto.updated_at).toMatch(MMT_MILLIS);
    expect(dto.archived_at).toBe('2026-10-05T10:00:00.000+06:30');
  });

  it('tiers go out as integers and numbers; assignments appear on the detail only', () => {
    const list = toCommissionPlanDto(plan, tiers, { in_use: false, active_assignment_count: 0 });
    expect(list.tiers).toStrictEqual([
      { tier_order: 1, from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
      { tier_order: 2, from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
    ]);
    expect('assignments' in list).toBe(false);
    const assignment = toPlanAssignmentDto(row, refs, false);
    const detail = toCommissionPlanDto(plan, tiers, { in_use: true, active_assignment_count: 1 }, [
      assignment,
    ]);
    expect(detail.assignments).toStrictEqual([assignment]);
  });

  it('an assignment: dates are calendar dates, instants are milliseconds, `used` is passed', () => {
    const dto = toPlanAssignmentDto(
      { ...row, effective_to: new Date('2026-09-30T00:00:00Z'), note: 'Wrong start date' },
      refs,
      true,
    );
    expect(dto.effective_from).toBe('2026-09-01');
    expect(dto.effective_to).toBe('2026-09-30');
    expect(dto.updated_at).toMatch(MMT_MILLIS);
    expect(dto.created_at).toMatch(MMT_MILLIS);
    expect(dto.used).toBe(true);
    expect(planAssignmentSchema.parse(dto)).toStrictEqual(dto);
    expect(toPlanAssignmentDto(row, refs, false).effective_to).toBeNull();
  });

  it('a preview item: integers on the wire and a reversal of 0 until payroll runs exist', () => {
    const result = tierCommission(
      tiers.map((tier) => ({ ...tier, rate_percent: tier.rate_percent.toString() })),
      2_270_000n,
    );
    const dto = toPreviewItemDto({
      employee,
      assignment_id: ID,
      branch_id: null,
      window_from: '2026-09-01',
      window_to: '2026-09-30',
      commissionable_amount: 2_270_000n,
      result,
    });
    expect(dto.commissionable_amount).toBe(2_270_000);
    expect(dto.commission_amount).toBe(341_500);
    expect(dto.effective_rate_percent).toBe(15.0441);
    expect(dto.tier_breakdown.map((tier) => tier.commission_amount)).toStrictEqual([
      337_500, 4_000,
    ]);
    expect(dto.reversal_amount).toBe(0);
    expect(commissionPreviewItemSchema.parse(dto)).toStrictEqual(dto);
  });

  it('refuses an amount outside the safe-integer range of the wire', () => {
    const huge = { ...tiers[0], from_amount: 2n ** 60n } as TierRow;
    expect(() =>
      toCommissionPlanDto(plan, [huge], { in_use: false, active_assignment_count: 0 }),
    ).toThrow(RangeError);
  });
});
