import {
  CashOutAccountingType as Type,
  CashOutReasonStatus,
  CashOutReasonSystemCode,
  ReceivableKind,
} from '@point/shared';

import type { StarterCategoryIds } from '../../finance/index.js';

// The base seed of the cash-out reasons (add-finance-master-lists design D3 step 2 · tasks 1.6 · 1.9):
// the eleven reasons of API Part 7 §9 / P7-RULE-13 / D-FIN-08 in their order, `sort_order` 1 … 11. The
// Myanmar names are the ones a source gives (P7-RULE-13, D-SVC-06); where none is given the English text
// is stored in both columns, marked needs text (CM4 — the owner gives the wording at the seed review).
// The planner is pure; CashOutReasonSeed inserts what it returns.

/** The category a reason points at: a key of `StarterCategories.ensure`, or null. */
export type ReasonCategoryKey = keyof StarterCategoryIds;

/** One reason the seed inserts — the members of `cash_out_reasons` it sets. */
export interface CashOutReasonPreset {
  readonly name_mm: string;
  readonly name_en: string;
  readonly accounting_type: Type;
  /** Which seeded category the row uses (types 1 and 4); null otherwise. */
  readonly category: ReasonCategoryKey | null;
  readonly receivable_kind: ReceivableKind | null;
  /** The system row ④ (owner CM6); null for the other ten. */
  readonly system_code: CashOutReasonSystemCode | null;
  readonly sort_order: number;
  readonly status: CashOutReasonStatus;
}

const reason = (
  sort_order: number,
  name_mm: string,
  name_en: string,
  accounting_type: Type,
  extra: {
    category?: ReasonCategoryKey;
    receivable_kind?: ReceivableKind;
    system_code?: CashOutReasonSystemCode;
  } = {},
): CashOutReasonPreset => ({
  name_mm,
  name_en,
  accounting_type,
  category: extra.category ?? null,
  receivable_kind: extra.receivable_kind ?? null,
  system_code: extra.system_code ?? null,
  sort_order,
  status: CashOutReasonStatus.ACTIVE,
});

const NON_STOCK = 'Supplier — non-stock bills';
const TAKINGS = 'Takings to owner / bank';
const STOCK = 'Stock purchase payment — recorded in Stock';
const PAYROLL = 'Salary payment — recorded in Payroll';

export const CASH_OUT_REASON_PRESETS: readonly CashOutReasonPreset[] = [
  reason(1, 'ဝန်ထမ်း ထမင်း', 'Staff meal', Type.EXPENSE, { category: 'STAFF_MEALS' }),
  reason(2, 'မီးဖိုး', 'Electricity', Type.EXPENSE, { category: 'ELECTRICITY' }),
  reason(3, NON_STOCK, NON_STOCK, Type.EXPENSE, { category: 'SUPPLIES_SERVICES' }),
  reason(4, 'Home service ကားခ', 'Home-service transport', Type.EXPENSE, {
    category: 'TRANSPORT',
    system_code: CashOutReasonSystemCode.HOME_SERVICE_TRANSPORT,
  }),
  reason(5, 'လစာ ကြိုထုတ်', 'Salary advance', Type.EMPLOYEE_BALANCE, {
    receivable_kind: ReceivableKind.SALARY_ADVANCE,
  }),
  reason(6, 'ဝန်ထမ်း ချေးငွေ', 'Staff loan', Type.EMPLOYEE_BALANCE, {
    receivable_kind: ReceivableKind.STAFF_LOAN,
  }),
  reason(7, 'ဘဏ်သွင်း', 'Bank deposit', Type.CASH_MOVEMENT),
  reason(
    8,
    'ယာယီ ယူငွေ — ပြန်ထည့်ရန်',
    'Temporary withdrawal — to be returned (owner / staff)',
    Type.MUST_RETURN,
    { category: 'UNRETURNED_WITHDRAWALS' },
  ),
  reason(9, TAKINGS, TAKINGS, Type.CASH_MOVEMENT),
  reason(10, STOCK, STOCK, Type.CASH_MOVEMENT),
  reason(11, PAYROLL, PAYROLL, Type.CASH_MOVEMENT),
];

/** What the planner reads of the company's reasons: one count, archived rows included. */
export interface CashOutReasonSeedState {
  readonly rows: number;
}

/**
 * The reasons to insert (design D3 step 2): a company with no reason at all gets the eleven; a company
 * with any reason, archived or not, gets none — an existing row is never changed, so a rename or an
 * archive survives every start.
 */
export function planCashOutReasonSeed(
  state: CashOutReasonSeedState,
): readonly CashOutReasonPreset[] {
  return state.rows === 0 ? CASH_OUT_REASON_PRESETS : [];
}
