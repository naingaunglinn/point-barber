import {
  type Grant,
  type MeResponse,
  type StockTransfer,
  type TransferListItem,
  BranchStatus,
  EmployeeStatus,
  ReceiverType,
  ScopeType,
  StockTransferStatus,
  employeePickSchema,
  stockTransferSchema,
  transferListItemSchema,
} from '@point/shared';

import { IDS, meOf } from './pos-fixtures';
import { STOCK_IDS, levelOf } from './stock-fixtures';

// add-stock-transfers part B — whole DTOs of the transfer screens' tests (spec-fixtures: T1 = B1 → B3, Ko Aung
// receives, Pomade 5, sent by Ko Zaw at 10:00 AM; T2 = B3 → B1 to all B1 staff). Each builder parses its result
// with the strict response schema, so a test never feeds a screen a shape the API cannot answer.

export const TRANSFER_IDS = {
  B1: STOCK_IDS.B1,
  B3: IDS.B3,
  T1: '0199a3f2-0000-7000-8015-000000000001',
  T2: '0199a3f2-0000-7000-8015-000000000002',
  L1: '0199a3f2-0000-7000-8016-000000000001',
  L2: '0199a3f2-0000-7000-8016-000000000002',
  ZAW_USER: '0199a3f2-0000-7000-8002-00000000e003',
  ZAW: '0199a3f2-0000-7000-8003-00000000e003',
  AUNG: IDS.AUNG,
  AUNG_USER: IDS.AUNG_USER,
  HTET: '0199a3f2-0000-7000-8003-00000000e006',
} as const;

const branch = (id: string, code: string, mm: string, en: string) => ({
  id,
  code,
  name_mm: mm,
  name_en: en,
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
});
export const B1_BRANCH = branch(TRANSFER_IDS.B1, 'B1', 'ပွိုင့် ၁.၀', 'Point 1.0');
export const B3_BRANCH = branch(TRANSFER_IDS.B3, 'B3', 'ပွိုင့် ၃.၀', 'Point 3.0');
/** `GET /v1/branches` — every branch of the company (P1.BR.01). */
export const BRANCHES = { items: [B1_BRANCH, B3_BRANCH] };

const grant = (code: string, ...branchIds: string[]): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: branchIds,
});
const SIX = [
  'transfer.view',
  'transfer.create',
  'transfer.update',
  'transfer.delete',
  'transfer.send',
  'transfer.receive',
];

/** Ko Zaw, the manager of B1: the six transfer codes at B1 (he drafts and sends T1). */
export const ZAW: MeResponse = meOf({
  user: { ...meOf().user, id: TRANSFER_IDS.ZAW_USER },
  employee: {
    id: TRANSFER_IDS.ZAW,
    employee_code: 'E003',
    name_mm: 'ကိုဇော်',
    name_en: 'Ko Zaw',
    photo_url: null,
    status: EmployeeStatus.ACTIVE,
  },
  grants: SIX.map((code) => grant(code, TRANSFER_IDS.B1)),
  branches_in_scope: [B1_BRANCH],
  assigned_branch_ids: [TRANSFER_IDS.B1],
});
/** Ma Hnin, the manager of B3: the six transfer codes at B3. */
export const HNIN_TRANSFERS: MeResponse = meOf({
  grants: SIX.map((code) => grant(code, TRANSFER_IDS.B3)),
});
/** Ko Aung, a barber of B3: no transfer code — he receives through Today. */
export const AUNG_NO_CODE: MeResponse = meOf({ grants: [grant('stock.usage', TRANSFER_IDS.B3)] });

const pomade = levelOf('POMADE').product;
const shampoo = levelOf('SHAMPOO').product;

/** The pickable employees of B3 (P1.EMP.09). */
export const B3_PEOPLE = {
  items: [
    {
      id: TRANSFER_IDS.AUNG,
      employee_code: 'E004',
      name_mm: 'ကိုအောင်',
      name_en: 'Ko Aung',
      photo_url: null,
      display_name: 'Ko Aung',
      branch_ids: [TRANSFER_IDS.B3],
    },
  ].map((person) => employeePickSchema.parse(person)),
};

const AT = '2026-10-05T10:00:00.000+06:30';

/** T1 at DRAFT (Ko Zaw's can_edit, can_send, can_cancel), the other states by overrides. */
export function transferOf(overrides: Partial<StockTransfer> = {}): StockTransfer {
  return stockTransferSchema.parse({
    id: TRANSFER_IDS.T1,
    status: StockTransferStatus.DRAFT,
    from_branch_id: TRANSFER_IDS.B1,
    to_branch_id: TRANSFER_IDS.B3,
    receiver_type: ReceiverType.EMPLOYEE,
    receiver_employee: { id: TRANSFER_IDS.AUNG, display_name: 'Ko Aung' },
    notes: 'For the weekend',
    items: [
      {
        id: TRANSFER_IDS.L1,
        product: pomade,
        quantity_sent: 5,
        quantity_received: null,
        difference: null,
        difference_reason: null,
        flag: null,
      },
    ],
    totals: { sent: 5, received: null, short: 0, over: 0 },
    created_by: { user_id: TRANSFER_IDS.ZAW_USER, display_name: 'Ko Zaw' },
    created_at: '2026-10-05T09:30:00.000+06:30',
    sent_at: null,
    sent_by: null,
    received_at: null,
    received_by: null,
    cancelled_at: null,
    can_receive: false,
    actions: { can_edit: true, can_send: true, can_cancel: true },
    updated_at: '2026-10-05T09:30:00.000+06:30',
    ...overrides,
  });
}

/** T1 SENT by Ko Zaw at 10:00 AM, readable by Ma Hnin (no action) and receivable by Ko Aung. */
export function sentTransferOf(overrides: Partial<StockTransfer> = {}): StockTransfer {
  return transferOf({
    status: StockTransferStatus.SENT,
    sent_at: AT,
    sent_by: { user_id: TRANSFER_IDS.ZAW_USER, display_name: 'Ko Zaw' },
    can_receive: true,
    actions: { can_edit: false, can_send: false, can_cancel: false },
    updated_at: AT,
    ...overrides,
  });
}

/** A second line, Shampoo 2, for the tests that need two. */
export const SHAMPOO_LINE = {
  id: TRANSFER_IDS.L2,
  product: shampoo,
  quantity_sent: 2,
  quantity_received: null,
  difference: null,
  difference_reason: null,
  flag: null,
} as const;

export function listItemOf(overrides: Partial<TransferListItem> = {}): TransferListItem {
  return transferListItemSchema.parse({
    id: TRANSFER_IDS.T1,
    status: StockTransferStatus.SENT,
    from_branch_id: TRANSFER_IDS.B1,
    to_branch_id: TRANSFER_IDS.B3,
    receiver_type: ReceiverType.EMPLOYEE,
    receiver_employee: { id: TRANSFER_IDS.AUNG, display_name: 'Ko Aung' },
    line_count: 1,
    quantity_sent: 5,
    quantity_received: null,
    flags: ['in_transit'],
    created_at: '2026-10-05T09:30:00.000+06:30',
    sent_at: AT,
    received_at: null,
    ...overrides,
  });
}
