import {
  type CommissionPlan,
  CommissionPlanStatus,
  type Grant,
  type MeResponse,
  ScopeType,
  commissionPlanSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { meOf } from './pos-fixtures';

// add-commission-plans — the people and plans of the Money › Commission plans tests (spec-fixtures §2 · design
// D10): U Kyaw Zin is Admin at company scope (the five private codes), Ma Hnin the seed Manager of B3 and Ko Aung
// a Barber of B3 hold none, Ko Zaw holds the five at B1 only ("Commission editor" at branch scope — a private
// code of a branch-scope holder counts for nothing, P5-RULE-01). Each plan is parsed with the strict response
// schema, so a test never feeds a screen a shape the API cannot answer.

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});

const CODES = [
  'commission.view',
  'commission.create',
  'commission.update',
  'commission.delete',
  'commission.assign',
] as const;

export const COMMISSION_PEOPLE: Readonly<
  Record<'kyawZin' | 'viewer' | 'hnin' | 'aung' | 'zaw', MeResponse>
> = {
  kyawZin: meOf({ grants: CODES.map(company) }),
  /** `commission.view` only, at company scope: the list and the values as text. */
  viewer: meOf({ grants: [company('commission.view')] }),
  hnin: meOf({ grants: [at('branch.view', FIXTURE_IDS.branches.B3)] }),
  aung: meOf({ grants: [at('sale.create', FIXTURE_IDS.branches.B3)] }),
  zaw: meOf({ grants: CODES.map((code) => at(code, FIXTURE_IDS.branches.B1)) }),
};

const plan = (id: string, members: Partial<CommissionPlan>): CommissionPlan =>
  commissionPlanSchema.parse({
    id,
    name_mm: 'Point ပုံမှန်',
    name_en: null,
    description_mm: null,
    status: CommissionPlanStatus.ACTIVE,
    archived_at: null,
    in_use: false,
    active_assignment_count: 0,
    created_at: '2026-10-01T09:00:00.000+06:30',
    updated_at: '2026-10-05T10:00:00.123+06:30',
    tiers: [
      { tier_order: 1, from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
      { tier_order: 2, from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
    ],
    ...members,
  });

export const PLAN_IDS = {
  point: '0199a3f2-0000-7000-8c01-000000000001',
  v2: '0199a3f2-0000-7000-8c01-000000000002',
  flat: '0199a3f2-0000-7000-8c01-000000000003',
} as const;

export const PLANS = {
  /** The seeded plan: two tiers, no assignment. */
  point: plan(PLAN_IDS.point, {}),
  /** In use by Ko Aung's open row: its tiers are locked. */
  v2: plan(PLAN_IDS.v2, {
    name_mm: 'Point v2',
    name_en: 'Point v2',
    in_use: true,
    active_assignment_count: 1,
  }),
  /** INACTIVE, one open tier of 12.5 %. */
  flat: plan(PLAN_IDS.flat, {
    name_mm: 'Flat 12.5',
    name_en: null,
    status: CommissionPlanStatus.INACTIVE,
    tiers: [{ tier_order: 1, from_amount: 0, to_amount: null, rate_percent: 12.5 }],
  }),
} as const;
