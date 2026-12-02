import { ExpenseCategorySystemCode, FinanceCategoryStatus } from '@point/shared';

// The base seed of the finance master lists (add-finance-master-lists design D3 · tasks 1.6 · 1.8 · 1.9):
// the three system expense categories, the four starter expense categories and the two starter income
// categories of API Part 7 §9. The planners are pure; SystemCategorySeed and StarterCategories insert
// what they return. No source names the categories in Myanmar, so the English wording is stored in both
// columns until the owner gives it (CM4 — proposal reading 5, needs text); the two income names in
// Myanmar are the examples of the DBML note on `income_categories.name_mm` (the owner confirms them).

/** One category row the seed inserts. */
export interface CategoryPreset {
  readonly name_mm: string;
  readonly name_en: string;
  readonly sort_order: number;
  readonly status: FinanceCategoryStatus;
}
export interface SystemCategoryPreset extends CategoryPreset {
  readonly system_code: ExpenseCategorySystemCode;
}

/** The three system expense categories, by code (D-FIN-02 · D-SVC-06). */
export const SYSTEM_CATEGORY_NAMES = [
  [ExpenseCategorySystemCode.SALARY, 'Salary'],
  [ExpenseCategorySystemCode.PRODUCT_PURCHASE, 'Product purchase'],
  [ExpenseCategorySystemCode.HOME_SERVICE_TRANSPORT, 'Home-service transport'],
] as const;

/** What the system step reads: the codes the company holds (archived rows count) and the last place. */
export interface SystemCategoryState {
  readonly present: readonly number[];
  /** The highest `sort_order` of the non-archived expense categories; 0 when there is none. */
  readonly lastSortOrder: number;
}

/**
 * The system categories to insert (design D3 step 1): each code the company lacks, in code order, after
 * the highest non-archived `sort_order`. An existing row is never changed.
 */
export function planSystemCategories(state: SystemCategoryState): readonly SystemCategoryPreset[] {
  let sortOrder = state.lastSortOrder;
  return SYSTEM_CATEGORY_NAMES.filter(([code]) => !state.present.includes(code)).map(
    ([system_code, name]) => ({
      name_mm: name,
      name_en: name,
      system_code,
      sort_order: ++sortOrder,
      status: FinanceCategoryStatus.ACTIVE,
    }),
  );
}

export type ExpenseStarterKey =
  'STAFF_MEALS' | 'ELECTRICITY' | 'SUPPLIES_SERVICES' | 'UNRETURNED_WITHDRAWALS';
export type IncomeStarterKey = 'OLD_EQUIPMENT' | 'OTHER_INCOME';

interface Starter<K extends string> {
  readonly key: K;
  readonly name_mm: string;
  readonly name_en: string;
}

/** The four custom expense categories the eleven reasons point at (proposal reading 3). */
export const EXPENSE_STARTERS: readonly Starter<ExpenseStarterKey>[] = [
  { key: 'STAFF_MEALS', name_mm: 'Staff meals', name_en: 'Staff meals' },
  { key: 'ELECTRICITY', name_mm: 'Electricity', name_en: 'Electricity' },
  {
    key: 'SUPPLIES_SERVICES',
    name_mm: 'Supplies & services (non-stock)',
    name_en: 'Supplies & services (non-stock)',
  },
  {
    key: 'UNRETURNED_WITHDRAWALS',
    name_mm: 'Unreturned withdrawals',
    name_en: 'Unreturned withdrawals',
  },
];

/** The two income categories (D-FIN-01). */
export const INCOME_STARTERS: readonly Starter<IncomeStarterKey>[] = [
  { key: 'OLD_EQUIPMENT', name_mm: 'ပစ္စည်း ရောင်း (ဟောင်း)', name_en: 'Sale of old equipment' },
  { key: 'OTHER_INCOME', name_mm: 'အခြား', name_en: 'Other income' },
];

/** A non-archived category that holds a wanted name. */
export interface ExistingCategory {
  readonly id: string;
  readonly name_mm: string;
  readonly status: number;
  /** Expense categories only; null for an admin's row and for an income category. */
  readonly system_code: number | null;
}

export interface StarterPlan<K extends string> {
  readonly inserts: readonly (CategoryPreset & { readonly key: K })[];
  /** The category ids of the starters that an existing row already covers. */
  readonly reused: Readonly<Partial<Record<K, string>>>;
}

/**
 * The starters to insert and the existing rows to reuse (design D3 step 2): a non-archived row with the
 * wanted `name_mm` is reused only when it is ACTIVE and has no `system_code`; any other same-name row
 * makes the planner throw, naming it, before anything is written (proposal reading 21).
 */
export function planStarterCategories<K extends string>(
  starters: readonly Starter<K>[],
  existing: readonly ExistingCategory[],
  lastSortOrder: number,
): StarterPlan<K> {
  let sortOrder = lastSortOrder;
  const inserts: (CategoryPreset & { key: K })[] = [];
  const reused: Partial<Record<K, string>> = {};
  for (const starter of starters) {
    const row = existing.find((candidate) => candidate.name_mm === starter.name_mm);
    if (row === undefined) {
      inserts.push({
        key: starter.key,
        name_mm: starter.name_mm,
        name_en: starter.name_en,
        sort_order: ++sortOrder,
        status: FinanceCategoryStatus.ACTIVE,
      });
    } else if (row.status === FinanceCategoryStatus.ACTIVE && row.system_code === null) {
      reused[starter.key] = row.id;
    } else {
      throw new Error(
        `finance seed: category "${row.name_mm}" (${row.id}) already exists but is ` +
          `${row.system_code === null ? 'inactive' : 'a system row'}; it cannot be reused`,
      );
    }
  }
  return { inserts, reused };
}
