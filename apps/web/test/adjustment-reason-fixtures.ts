import {
  type AdjustmentReason,
  AdjustmentReasonStatus,
  type Grant,
  type MeResponse,
  ScopeType,
  adjustmentReasonSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { meOf } from './pos-fixtures';

// add-product-catalogue — the people and stock adjustment reasons of the Settings › Stock adjustment reasons
// tests (spec "The adjustment reasons screen" · spec-fixtures §9): U Kyaw Zin is Admin at company scope (the four
// codes), Ko Zaw holds the test roles "Catalogue viewer" (view) and "Catalogue editor" (the four codes) at B1
// only, Ma Hnin is the seed Manager of B3 and Ko Aung a Barber of B3 — neither holds a reason code (D-ROLE-09).
// Each reason is parsed with the strict response schema, so a test never feeds the screen an impossible shape.

const CODES = [
  'stock_adjustment_reason.view',
  'stock_adjustment_reason.create',
  'stock_adjustment_reason.update',
  'stock_adjustment_reason.delete',
] as const;
const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});

export const ADJUSTMENT_REASON_PEOPLE: Readonly<
  Record<'kyawZin' | 'viewer' | 'editor' | 'hnin' | 'aung', MeResponse>
> = {
  kyawZin: meOf({ grants: CODES.map(company) }),
  /** "Catalogue viewer" at B1: `stock_adjustment_reason.view` only. */
  viewer: meOf({ grants: [at('stock_adjustment_reason.view', FIXTURE_IDS.branches.B1)] }),
  /** "Catalogue editor" at B1: the four codes, but through a branch-scope assignment. */
  editor: meOf({ grants: CODES.map((code) => at(code, FIXTURE_IDS.branches.B1)) }),
  hnin: meOf({
    grants: [
      at('product.view', FIXTURE_IDS.branches.B3),
      at('supplier.view', FIXTURE_IDS.branches.B3),
    ],
  }),
  aung: meOf({ grants: [at('sale.create', FIXTURE_IDS.branches.B3)] }),
};

const reason = (
  id: string,
  members: Pick<AdjustmentReason, 'name_mm' | 'name_en' | 'sort_order'> & Partial<AdjustmentReason>,
): AdjustmentReason =>
  adjustmentReasonSchema.parse({
    id,
    status: AdjustmentReasonStatus.ACTIVE,
    used_by_setting: null,
    updated_at: '2026-10-05T09:00:00.000+06:30',
    ...members,
  });

const idOf = (n: number) => `0199a3f2-0000-7000-8021-00000000000${n}`;

/** The seeded three: Damaged, Lost, Entry error (design D3 "Scenario rows"). */
export const ADJUSTMENT_REASONS = {
  damaged: reason(idOf(1), { name_mm: 'ပျက်စီး', name_en: 'Damaged', sort_order: 1 }),
  lost: reason(idOf(2), { name_mm: 'ပျောက်', name_en: 'Lost', sort_order: 2 }),
  entryError: reason(idOf(3), {
    name_mm: 'မှတ်သွင်းမှားခြင်း',
    name_en: 'Entry error',
    sort_order: 3,
  }),
  expired: reason(idOf(4), { name_mm: 'သက်တမ်းကုန်', name_en: 'Expired', sort_order: 4 }),
} as const;

export const SEEDED_REASONS: readonly AdjustmentReason[] = [
  ADJUSTMENT_REASONS.damaged,
  ADJUSTMENT_REASONS.lost,
  ADJUSTMENT_REASONS.entryError,
];
