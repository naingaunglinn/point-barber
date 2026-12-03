import { randomUUID } from 'node:crypto';

import {
  DiscountType,
  ExpensePaidVia,
  ExpenseSource,
  ExpenseStatus,
  ManualIncomeStatus,
  type Mmk,
  PayrollRunStatus,
  RefundKind,
  ScopeType,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { assignRole, type Assignment } from '../helpers/roles.js';
import { buildClosedDay, insertCashOut } from './cash-closing.js';
import { buildExpense, buildManualIncome, methodId } from './finance.js';
import { draftPurchase } from './inventory.js';
import {
  buildCashReturn,
  buildClosedMonth,
  buildFinishedSale,
  buildPayrollRun,
  buildRefund,
} from './pnl.js';
import type { BuiltSale } from './report-scenario.js';

// add-pnl task 1.11 (spec Purpose · brief "Fixture additions" · CG-TEST-04 · CG-TEST-08) — the September and October
// rows of the P&L story as one function, written directly with the builders of `pnl.ts`. It is this change's own
// builder set: the rows of #72's closing story and #79's payroll story are not part of it. B3 September: ten FINISHED
// sales (services 88,000, products 12,000, transport 6,000, service charge 400, tax 420), the Shave refund of 29/Sep and
// the kind 2 change of 25/Sep, the incomes and expenses of the Purpose. October: B3 four sales of 05/Oct (44,000), B1 ten
// Haircuts at 6,000, B2 ten at 7,000, the refund of 03/Oct, the cash out ⑧ story (50,000 taken 20/Sep, charged on
// 30/Sep, returned on 03/Oct; 30,000 taken 04/Oct), the closings and the September payroll run. Test data only.

const { branches, employees, users, products } = FIXTURE_IDS;
const { B1, B2, B3 } = branches;
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

const at = (day: string, time = '14:00'): Date => new Date(`${day}T${time}:00+06:30`);
const mmk = (n: number): Mmk => BigInt(n) as Mmk;

type Person = 'E004' | 'E005' | 'E006' | 'E007';
const haircut = (price: number, by: Person, extra: object = {}) => ({
  service: 'HAIRCUT' as const,
  name: 'Haircut',
  price,
  by,
  ...extra,
});
const shave = (by: Person, extra: object = {}) => ({
  service: 'SHAVE' as const,
  name: 'Shave',
  price: 3_000,
  by,
  ...extra,
});

export interface PnlStory {
  /** The built sales by receipt number (`B3-2026-SEP-00006`). */
  readonly sales: ReadonlyMap<string, BuiltSale>;
  readonly discountCodeId: string;
  /** The cash out ⑧ of 50,000 taken 20/Sep, its source 5 row, its return of 03/Oct and the reversal row. */
  readonly cashOut50: string;
  readonly source5: string;
  readonly cashReturn50: string;
  readonly reversal: string;
  /** The cash out ⑧ of 30,000 taken by Ko Aung on 04/Oct, not returned. */
  readonly cashOut30: string;
  readonly runId: string;
}

async function categoryId(db: PrismaService, nameEn: string, table: 'expense' | 'income') {
  const where = { name_en: nameEn, archived_at: null };
  const row =
    table === 'expense'
      ? await db.expense_categories.findFirstOrThrow({ where, select: { id: true } })
      : await db.income_categories.findFirstOrThrow({ where, select: { id: true } });
  return row.id;
}

/** Writes the September and October rows of the spec Purpose; call once on a seeded database. */
export async function seedPnlStory(db: PrismaService): Promise<PnlStory> {
  const company = await db.companies.findFirstOrThrow({ select: { id: true } });
  const discountCodeId = randomUUID();
  await db.discount_codes.create({
    data: {
      id: discountCodeId,
      company_id: company.id,
      code: 'PNL1000',
      name_mm: 'PNL1000',
      discount_type: DiscountType.PERCENT,
      discount_percent: 10,
      created_by_user_id: users.E001,
    },
  });

  const sales = new Map<string, BuiltSale>();
  const sale = async (
    receipt: string,
    branch: string,
    day: string,
    lines: Parameters<typeof buildFinishedSale>[1]['lines'],
    extra: Partial<Parameters<typeof buildFinishedSale>[1]> = {},
  ) => {
    sales.set(
      receipt,
      await buildFinishedSale(db, { receipt, branch, at: at(day), lines, ...extra }),
    );
  };

  // September at B3 — services 88,000 · products 12,000 · transport 6,000 · service charge 400 · tax 420.
  await sale('B3-2026-SEP-00001', B3, '2026-09-01', [haircut(8_000, 'E004')]);
  await sale('B3-2026-SEP-00002', B3, '2026-09-07', [haircut(10_000, 'E004')]);
  await sale('B3-2026-SEP-00003', B3, '2026-09-14', [haircut(8_000, 'E004'), shave('E004')]);
  await sale('B3-2026-SEP-00004', B3, '2026-09-21', [haircut(10_000, 'E005')]);
  await sale('B3-2026-SEP-00005', B3, '2026-09-25', [haircut(8_000, 'E005')]);
  await sale('B3-2026-SEP-00006', B3, '2026-09-28', [
    haircut(10_000, 'E004'),
    shave('E004'),
    { service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E004' },
  ]);
  await sale('B3-2026-SEP-00007', B3, '2026-09-20', [
    haircut(8_000, 'E004'),
    { name: 'Home-service transport', price: 6_000, transport: true },
  ]);
  await sale(
    'B3-2026-SEP-00008',
    B3,
    '2026-09-22',
    [haircut(8_000, 'E005', { discount: 727 }), shave('E005', { discount: 273 })],
    { discountCodeId },
  );
  await sale('B3-2026-SEP-00009', B3, '2026-09-30', [
    { product: 'POMADE', name: 'Pomade', price: 12_000 },
  ]);
  sales.set(
    'B3-2026-SEP-00010',
    await buildFinishedSale(db, {
      receipt: 'B3-2026-SEP-00010',
      branch: B3,
      at: at('2026-09-30', '23:59'),
      lines: [haircut(8_000, 'E005')],
      serviceCharge: 400,
      tax: 420,
      visit: false,
    }),
  );
  const s5 = sales.get('B3-2026-SEP-00005');
  const s6 = sales.get('B3-2026-SEP-00006');
  if (s5 === undefined || s6 === undefined) throw new Error('September sales missing');
  await buildRefund(db, {
    saleId: s5.saleId,
    branch: B3,
    kind: RefundKind.OVERPAYMENT_RETURN,
    amount: mmk(2_000),
    receipt: 'B3-RF-2026-SEP-00001',
    businessDate: '2026-09-25',
  });
  await buildRefund(db, {
    saleId: s6.saleId,
    branch: B3,
    kind: RefundKind.SALE_REFUND,
    amount: mmk(3_000),
    receipt: 'B3-RF-2026-SEP-00002',
    businessDate: '2026-09-29',
    items: [{ saleItemId: s6.items[1] ?? '', quantity: 1, amount: mmk(3_000) }],
  });

  // October — B3 (44,000), B1 and B2 on 05/Oct.
  await sale('B3-2026-OCT-00001', B3, '2026-10-05', [haircut(8_000, 'E004')]);
  await sale('B3-2026-OCT-00002', B3, '2026-10-05', [haircut(10_000, 'E004')]);
  await sale('B3-2026-OCT-00003', B3, '2026-10-05', [haircut(8_000, 'E005'), shave('E005')]);
  await sale('B3-2026-OCT-00004', B3, '2026-10-05', [
    haircut(10_000, 'E005'),
    shave('E005'),
    { service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E005' },
  ]);
  for (let n = 1; n <= 10; n += 1) {
    const seq = String(n).padStart(5, '0');
    await sale(`B1-2026-OCT-${seq}`, B1, '2026-10-05', [haircut(6_000, 'E006')]);
    await sale(`B2-2026-OCT-${seq}`, B2, '2026-10-05', [haircut(7_000, 'E007')]);
  }
  await buildRefund(db, {
    saleId: s5.saleId,
    branch: B3,
    kind: RefundKind.SALE_REFUND,
    amount: mmk(8_000),
    receipt: 'B3-RF-2026-OCT-00002',
    businessDate: '2026-10-03',
    items: [{ saleItemId: s5.items[0] ?? '', quantity: 1, amount: mmk(8_000) }],
  });

  // Incomes.
  const other = await categoryId(db, 'Other income', 'income');
  const equipment = await categoryId(db, 'Sale of old equipment', 'income');
  const kbz = await methodId(db, 'KBZPAY');
  const approved = ManualIncomeStatus.APPROVED;
  await buildManualIncome(db, {
    status: approved,
    category: other,
    amount: 10_000n,
    date: '2026-09-29',
    paymentMethod: kbz,
  });
  await buildManualIncome(db, {
    status: ManualIncomeStatus.REJECTED,
    category: other,
    amount: 7_000n,
    date: '2026-09-15',
  });
  await buildManualIncome(db, {
    status: approved,
    category: other,
    amount: 3_000n,
    date: '2026-09-16',
    deleted: {},
  });
  await buildManualIncome(db, { category: equipment, amount: 20_000n, date: '2026-10-05' });
  await buildManualIncome(db, {
    status: approved,
    branch: null,
    category: other,
    amount: 50_000n,
    date: '2026-10-04',
    paymentMethod: kbz,
  });

  // Expenses of September at B3.
  const electricity = await categoryId(db, 'Electricity', 'expense');
  const meals = await categoryId(db, 'Staff meals', 'expense');
  const supplies = await categoryId(db, 'Supplies & services (non-stock)', 'expense');
  const unreturned = await categoryId(db, 'Unreturned withdrawals', 'expense');
  const purchaseCategory = await categoryId(db, 'Product purchase', 'expense');
  const salaryCategory = await categoryId(db, 'Salary', 'expense');
  await buildExpense(db, { category: electricity, amount: 150_000n, date: '2026-09-12' });
  await buildExpense(db, { category: meals, amount: 12_000n, date: '2026-09-15' });
  await buildExpense(db, {
    category: meals,
    amount: 9_000n,
    date: '2026-09-10',
    status: ExpenseStatus.REJECTED,
  });
  await buildExpense(db, {
    category: electricity,
    amount: 4_000n,
    date: '2026-09-11',
    deleted: {},
  });
  await buildExpense(db, {
    category: supplies,
    amount: 30_000n,
    date: '2026-09-29',
    status: ExpenseStatus.PENDING,
  });
  await buildExpense(db, {
    category: salaryCategory,
    amount: 25_000n,
    date: '2026-09-28',
    status: ExpenseStatus.PENDING,
  });
  const { purchaseId } = await draftPurchase(db, {
    supplier: FIXTURE_IDS.suppliers.SHWE_HLA,
    lines: [{ branch: B3, product: products.POMADE, quantity: 1, unitCost: mmk(85_000) }],
  });
  await buildExpense(db, {
    source: ExpenseSource.PURCHASE,
    category: purchaseCategory,
    amount: 85_000n,
    date: '2026-09-28',
    purchaseId,
    createdAt: at('2026-10-02', '10:00'),
  });
  const { runId } = await buildPayrollRun(db, {
    status: PayrollRunStatus.FINALIZED,
    start: '2026-09-01',
    end: '2026-09-30',
    salaries: [{ branch: B3, amount: 400_000n, employee: 'E004' }],
  });

  // The cash out ⑧ story.
  const cashOut50 = await insertCashOut(db, {
    reason: MUST_RETURN,
    amount: 50_000n,
    date: '2026-09-20',
  });
  const source5 = await buildExpense(db, {
    source: ExpenseSource.MUST_RETURN_AUTO,
    category: unreturned,
    amount: 50_000n,
    date: '2026-09-30',
    cashOutId: cashOut50,
  });
  const cashReturn50 = await buildCashReturn(db, {
    cashOutId: cashOut50,
    branch: B3,
    amount: 50_000n,
    date: '2026-10-03',
  });
  const reversal = await buildExpense(db, {
    source: ExpenseSource.CASH_RETURN_REVERSAL,
    category: unreturned,
    amount: -50_000n,
    date: '2026-10-03',
    originalExpenseId: source5,
    cashReturnId: cashReturn50,
  });
  const mealOut = await insertCashOut(db, {
    reason: 'Staff meal',
    amount: 6_000n,
    date: '2026-10-03',
  });
  await buildExpense(db, {
    source: ExpenseSource.CASH_OUT,
    category: meals,
    amount: 6_000n,
    date: '2026-10-03',
    cashOutId: mealOut,
  });
  const cashOut30 = await insertCashOut(db, {
    reason: MUST_RETURN,
    amount: 30_000n,
    date: '2026-10-04',
    takenByName: 'Ko Aung',
  });
  await buildExpense(db, {
    category: meals,
    amount: 12_000n,
    date: '2026-10-05',
    status: ExpenseStatus.PENDING,
    paidVia: ExpensePaidVia.OWNER_PERSONAL,
  });
  await buildExpense(db, {
    branch: B1,
    category: electricity,
    amount: 40_000n,
    date: '2026-10-02',
  });
  await buildExpense(db, {
    branch: null,
    category: supplies,
    amount: 200_000n,
    date: '2026-10-02',
    paidVia: ExpensePaidVia.BANK,
  });

  // Closings: B3 every September day and 01/Oct – 04/Oct; B1 and B2 only 30/Sep.
  await buildClosedMonth(db, { branch: B3, month: '2026-09' });
  await buildClosedMonth(db, { branch: B3, month: '2026-10', through: '2026-10-04' });
  await buildClosedDay(db, B1, '2026-09-30');
  await buildClosedDay(db, B2, '2026-09-30');

  return { sales, discountCodeId, cashOut50, source5, cashReturn50, reversal, cashOut30, runId };
}

/** The test role "Company P&L viewer": `pnl.view` at company scope and nothing else — Ko Min (E005). */
export const companyPnlViewer = (
  db: PrismaService,
  employeeId: string = employees.E005,
): Promise<Assignment> =>
  assignRole(db, {
    name: 'Company P&L viewer',
    employeeId,
    codes: ['pnl.view'],
    scope: ScopeType.COMPANY,
  });
