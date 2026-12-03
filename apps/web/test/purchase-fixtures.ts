import {
  type Grant,
  type MeResponse,
  type Purchase,
  type PurchaseListItem,
  BranchStatus,
  PurchaseStatus,
  ScopeType,
  purchaseListItemSchema,
  purchaseSchema,
} from '@point/shared';

import { IDS, meOf } from './pos-fixtures';
import { STOCK_IDS } from './stock-fixtures';

// add-purchases part B — whole DTOs of the purchase screens' tests (the scenario rows of design D13: P1 is Ma
// Hnin's draft at Point 3.0, P2 U Kyaw Zin's at three branches). Each builder parses its result with the strict
// response schema, so a test never feeds a screen a shape the API cannot answer.

export const PURCHASE_IDS = {
  B1: STOCK_IDS.B1,
  B2: '0199a3f2-0000-7000-8001-0000000000b2',
  B3: IDS.B3,
  P1: '0199a3f2-0000-7000-800b-000000000001',
  P2: '0199a3f2-0000-7000-800b-000000000002',
  SHWE_HLA: '0199a3f2-0000-7000-800c-000000000001',
  GOLDEN_COMB: '0199a3f2-0000-7000-800c-000000000002',
  L1: '0199a3f2-0000-7000-800d-000000000001',
  L2: '0199a3f2-0000-7000-800d-000000000002',
  L3: '0199a3f2-0000-7000-800d-000000000003',
  L4: '0199a3f2-0000-7000-800d-000000000004',
  HNIN_USER: '0199a3f2-0000-7000-8002-00000000e002',
  KYAW_ZIN_USER: '0199a3f2-0000-7000-8002-00000000e001',
} as const;

const HNIN_REF = { user_id: PURCHASE_IDS.HNIN_USER, display_name: 'Ma Hnin' };
const KYAW_ZIN_REF = { user_id: PURCHASE_IDS.KYAW_ZIN_USER, display_name: 'U Kyaw Zin' };
const UPDATED = '2026-10-05T09:00:00.000+06:30';

/** The actions of a purchase nobody may act on (POSTED, CANCELLED, or a partly hidden one). */
export const NO_ACTIONS = {
  can_edit: false,
  can_request_post: false,
  can_post: false,
  can_cancel: false,
} as const;
/** `post_requested` of P1: sent to admin by Ma Hnin at 9:15 AM. */
export const SENT = {
  at: '2026-10-05T09:15:00+06:30',
  by: { user_id: PURCHASE_IDS.HNIN_USER, display_name: 'Ma Hnin' },
} as const;
/** POSTED by U Kyaw Zin at 10:00 AM. */
export const POSTED_BY_ADMIN = {
  status: PurchaseStatus.POSTED,
  posted_at: '2026-10-05T10:00:00.000+06:30',
  posted_by: KYAW_ZIN_REF,
  actions: NO_ACTIONS,
} as const;

/** CANCELLED at 9:30 AM. */
export const CANCELLED_AT_930 = {
  status: PurchaseStatus.CANCELLED,
  cancelled_at: '2026-10-05T09:30:00.000+06:30',
  actions: NO_ACTIONS,
} as const;

export const SHWE_HLA = { id: PURCHASE_IDS.SHWE_HLA, name: 'Shwe Hla Trading' };

const BRANCHES = [
  ['B1', PURCHASE_IDS.B1, 'ပွိုင့် ၁.၀', 'Point 1.0'],
  ['B2', PURCHASE_IDS.B2, 'ပွိုင့် ၂.၀', 'Point 2.0'],
  ['B3', PURCHASE_IDS.B3, 'ပွိုင့် ၃.၀', 'Point 3.0'],
] as const;

const grant = (code: string, ...branchIds: string[]): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: branchIds,
});
const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });

const branchesOf = (...ids: string[]): MeResponse['branches_in_scope'] =>
  BRANCHES.filter(([, id]) => ids.includes(id)).map(([code, id, name_mm, name_en]) => ({
    id,
    code,
    name_mm,
    name_en,
    phone: null,
    status: BranchStatus.ACTIVE,
    is_public: true,
  }));

/** Ma Hnin, the manager of B3: the four purchase CRUD codes there (owner D2 — no `purchase.post`). */
export const HNIN: MeResponse = meOf({
  grants: ['purchase.view', 'purchase.create', 'purchase.update', 'purchase.delete'].map((code) =>
    grant(code, PURCHASE_IDS.B3),
  ),
  branches_in_scope: branchesOf(PURCHASE_IDS.B3),
});
/** U Kyaw Zin, the Admin: every purchase code at company scope, three branches. */
export const KYAW_ZIN: MeResponse = meOf({
  grants: [
    'purchase.view',
    'purchase.create',
    'purchase.update',
    'purchase.delete',
    'purchase.post',
  ].map(company),
  branches_in_scope: branchesOf(PURCHASE_IDS.B1, PURCHASE_IDS.B2, PURCHASE_IDS.B3),
});
/** Ko Zaw: the CRUD codes at B1 only, so a purchase with lines at B2 and B3 is a partial view. */
export const ZAW: MeResponse = meOf({
  grants: ['purchase.view', 'purchase.create', 'purchase.update', 'purchase.delete'].map((code) =>
    grant(code, PURCHASE_IDS.B1),
  ),
  branches_in_scope: branchesOf(PURCHASE_IDS.B1),
});
/** The "B3 poster": `purchase.view` and `purchase.post` at B3 and no stock code. */
export const POSTER: MeResponse = meOf({
  grants: ['purchase.view', 'purchase.post'].map((code) => grant(code, PURCHASE_IDS.B3)),
  branches_in_scope: branchesOf(PURCHASE_IDS.B3),
});
/** Ko Aung, a barber of B3: no purchase code. */
export const AUNG: MeResponse = meOf({ grants: [grant('stock.usage', PURCHASE_IDS.B3)] });

const PRODUCTS = {
  HAIR_COLOUR_BLACK: {
    id: STOCK_IDS.HAIR_COLOUR_BLACK,
    name_mm: 'ဆံပင်ဆေး အနက်',
    name_en: 'Hair colour black',
    sku: 'HC-BLK',
    category_id: STOCK_IDS.HAIR_CARE,
  },
  SHAMPOO: {
    id: STOCK_IDS.SHAMPOO,
    name_mm: 'ခေါင်းလျှော်ရည်',
    name_en: 'Shampoo',
    sku: null,
    category_id: STOCK_IDS.HAIR_CARE,
  },
  POMADE: {
    id: STOCK_IDS.POMADE,
    name_mm: 'ပိုမိတ်',
    name_en: 'Pomade',
    sku: 'PMD-001',
    category_id: STOCK_IDS.STYLING,
  },
} as const;

/** One `totals_by_branch` row. */
export const totalOf = (
  branchId: string,
  lineCount: number,
  quantity: number,
  amount: number,
  expenseId: string | null = null,
) => ({
  branch_id: branchId,
  line_count: lineCount,
  quantity,
  amount,
  expense_id: expenseId,
});

export function itemOf(
  id: string,
  branchId: string,
  product: keyof typeof PRODUCTS,
  quantity: number,
  unitCost: number,
) {
  return {
    id,
    branch_id: branchId,
    product: { ...PRODUCTS[product], is_sellable: false },
    quantity,
    unit_cost_amount: unitCost,
    line_total_amount: quantity * unitCost,
  };
}

/** P1: Ma Hnin's DRAFT at B3 — Hair colour black 5 × 9,000 and Shampoo 8 × 5,000 (total 85,000). */
export function purchaseOf(overrides: Partial<Purchase> = {}): Purchase {
  return purchaseSchema.parse({
    id: PURCHASE_IDS.P1,
    status: PurchaseStatus.DRAFT,
    supplier: SHWE_HLA,
    invoice_reference: 'INV-0042',
    purchased_at: '2026-10-05T08:30:00+06:30',
    business_date: '2026-10-05',
    notes: 'Monthly order',
    items: [
      itemOf(PURCHASE_IDS.L1, PURCHASE_IDS.B3, 'HAIR_COLOUR_BLACK', 5, 9_000),
      itemOf(PURCHASE_IDS.L2, PURCHASE_IDS.B3, 'SHAMPOO', 8, 5_000),
    ],
    totals_by_branch: [
      { branch_id: PURCHASE_IDS.B3, line_count: 2, quantity: 13, amount: 85_000, expense_id: null },
    ],
    other_branches: [],
    partial_view: false,
    total_amount: 85_000,
    created_by: HNIN_REF,
    created_at: '2026-10-05T09:00:00+06:30',
    post_requested: null,
    posted_at: null,
    posted_by: null,
    cancelled_at: null,
    actions: { can_edit: true, can_request_post: true, can_post: false, can_cancel: true },
    warnings: [],
    updated_at: UPDATED,
    ...overrides,
  });
}

/** P2: U Kyaw Zin's DRAFT at B1, B2 and B3 (Pomade 5 × 6,000 at B1 and B3, Shampoo 5 × 5,000 at B3, a free line at B2). */
export function purchaseP2(overrides: Partial<Purchase> = {}): Purchase {
  return purchaseOf({
    id: PURCHASE_IDS.P2,
    invoice_reference: null,
    notes: null,
    purchased_at: '2026-10-05T10:30:00+06:30',
    items: [
      itemOf(PURCHASE_IDS.L1, PURCHASE_IDS.B1, 'POMADE', 5, 6_000),
      itemOf(PURCHASE_IDS.L4, PURCHASE_IDS.B2, 'HAIR_COLOUR_BLACK', 1, 0),
      itemOf(PURCHASE_IDS.L2, PURCHASE_IDS.B3, 'POMADE', 5, 6_000),
      itemOf(PURCHASE_IDS.L3, PURCHASE_IDS.B3, 'SHAMPOO', 5, 5_000),
    ],
    totals_by_branch: [
      { branch_id: PURCHASE_IDS.B1, line_count: 1, quantity: 5, amount: 30_000, expense_id: null },
      { branch_id: PURCHASE_IDS.B2, line_count: 1, quantity: 1, amount: 0, expense_id: null },
      { branch_id: PURCHASE_IDS.B3, line_count: 2, quantity: 10, amount: 55_000, expense_id: null },
    ],
    total_amount: 85_000,
    created_by: KYAW_ZIN_REF,
    actions: { can_edit: true, can_request_post: true, can_post: true, can_cancel: true },
    ...overrides,
  });
}

export function listItemOf(overrides: Partial<PurchaseListItem> = {}): PurchaseListItem {
  return purchaseListItemSchema.parse({
    id: PURCHASE_IDS.P1,
    status: PurchaseStatus.DRAFT,
    supplier: SHWE_HLA,
    invoice_reference: 'INV-0042',
    purchased_at: '2026-10-05T08:30:00+06:30',
    business_date: '2026-10-05',
    branch_ids: [PURCHASE_IDS.B3],
    line_count: 2,
    total_amount: 85_000,
    partial_view: false,
    created_by: HNIN_REF,
    post_requested_at: null,
    posted_at: null,
    ...overrides,
  });
}

export const SUPPLIERS = {
  items: [SHWE_HLA, { id: PURCHASE_IDS.GOLDEN_COMB, name: 'Golden Comb Supplies' }],
};
