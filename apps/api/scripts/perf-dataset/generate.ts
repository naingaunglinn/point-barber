import { FIXTURE_IDS } from '@point/shared/testing';
import { plusDays } from '@point/shared';

import { BATCH_SALES, CUSTOMER_POOL, DATASET_DAYS } from './constants.js';
import {
  type BranchKey,
  BRANCH_KEYS,
  BRANCH_STAFF,
  type PersonKey,
  type SalePlan,
  moneyRowsOf,
  planBranchDay,
} from './plan.js';
import { createPrng } from './prng.js';
import { type Cell, type SqlClient, TableBuffer } from './table-buffer.js';

// The one-year synthetic dataset (add-reports-sales tasks 2.1 and 2.2 · design D15 · RS10 ★ · ADR-015 action item 2).
// A seeded plan (plan.ts) per branch-day becomes visits, sales, lines, payments, refunds, corrections, rejected
// discount requests and the customers of a pool, written in batches with the triggers of DB Parts 4 / 7 on: a sale
// is inserted OPEN, takes its lines, then finishes (the finished guard refuses a line afterwards). Fixture people,
// services and prices only — never real data. Closings, cash outs, expenses and incomes come with the modules
// that write them (#43 – #45), see docs/engineering/perf-dataset.md.

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const KIND = {
  customers: 1,
  visits: 2,
  visitRequests: 3,
  sales: 4,
  saleRequests: 5,
  items: 6,
  payments: 7,
  paymentRequests: 8,
  refunds: 9,
  refundRequests: 10,
  refundItems: 11,
  adjustments: 12,
  requests: 13,
} as const;

/** A deterministic uuid of row `n` of a kind: the same seed gives the same ids. */
const rowId = (kind: number, n: number): string =>
  `${kind.toString(16).padStart(8, '0')}-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

const { branches, employees, users, services, products } = FIXTURE_IDS;
const stamp = (date: string, minute: number): string =>
  `${date}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+06:30`;
/** `2026-10-05` → year 2026, month 10 (no string slicing of dates — check-date-slice). */
const yearMonth = (date: string): { year: number; month: number } => {
  const [year = '0', month = '0'] = date.split('-');
  return { year: Number(year), month: Number(month) };
};
const person = (key: PersonKey): { employee: string; user: string } => ({
  employee: employees[key],
  user: users[key],
});

export interface DatasetCounts {
  customers: number;
  visits: number;
  sales: number;
  sale_items: number;
  payments: number;
  refunds: number;
  refund_items: number;
  sale_adjustments: number;
  discount_requests: number;
  /** sales + sale_items + payments + refunds + refund_items + sale_adjustments (RS10 — about 1,000,000). */
  money_rows: number;
  /** Σ sales.total_amount in whole kyats. */
  total_kyats: bigint;
}

const emptyCounts = (): DatasetCounts => ({
  customers: 0,
  visits: 0,
  sales: 0,
  sale_items: 0,
  payments: 0,
  refunds: 0,
  refund_items: 0,
  sale_adjustments: 0,
  discount_requests: 0,
  money_rows: 0,
  total_kyats: 0n,
});

/** The plan of the whole dataset, branch by branch within each day — the order the rows are written in. */
export function* datasetPlan(seed: number, days: number, endDate: string): Generator<SalePlan> {
  const prng = createPrng(seed);
  const start = plusDays(endDate, -(days - 1));
  for (let offset = 0; offset < days; offset += 1) {
    const date = plusDays(start, offset);
    for (const branch of BRANCH_KEYS)
      yield* planBranchDay(prng, branch, date, endDate, CUSTOMER_POOL);
  }
}

const saleTotal = (sale: SalePlan): number =>
  sale.lines.reduce((sum, line) => sum + line.price - line.discount, 0);

/** The counts a run writes, from the plan alone (no database) — what the full run prints (task 2.3). */
export function planCounts(seed: number, days: number, endDate: string): DatasetCounts {
  const counts = emptyCounts();
  for (const sale of datasetPlan(seed, days, endDate)) {
    counts.sales += 1;
    counts.sale_items += sale.lines.length;
    counts.payments += sale.payments.length;
    if (sale.refundAfterDays !== null) {
      counts.refunds += 1;
      counts.refund_items += 1;
    }
    if (sale.adjustment !== null) counts.sale_adjustments += 1;
    if (sale.performer !== null) counts.visits += 1;
    if (sale.rejectedRequest) counts.discount_requests += 1;
    counts.money_rows += moneyRowsOf(sale);
    counts.total_kyats += BigInt(saleTotal(sale));
  }
  counts.customers = CUSTOMER_POOL;
  return counts;
}

export interface GenerateOptions {
  readonly db: SqlClient;
  readonly seed: number;
  readonly days?: number;
  /** The last business date written, `YYYY-MM-DD` — yesterday on a real run. */
  readonly endDate: string;
  readonly log?: (message: string) => void;
}

interface Buffers {
  visits: TableBuffer;
  sales: TableBuffer;
  items: TableBuffer;
  finish: TableBuffer;
  payments: TableBuffer;
  refunds: TableBuffer;
  refundItems: TableBuffer;
  adjustments: TableBuffer;
  requests: TableBuffer;
}

const col = (name: string, type: string) => ({ name, type });
const text = 'text';

function buffers(): Buffers {
  return {
    visits: TableBuffer.insert('visits', [
      col('id', 'uuid'),
      col('client_request_id', 'uuid'),
      col('branch_id', 'uuid'),
      col('performed_by_employee_id', 'uuid'),
      col('proxy_reason', 'smallint'),
      col('status', 'smallint'),
      col('started_at', 'timestamptz'),
      col('started_by_user_id', 'uuid'),
      col('completed_at', 'timestamptz'),
      col('completed_by_user_id', 'uuid'),
      col('finished_at', 'timestamptz'),
      col('is_late_entry', 'boolean'),
      col('late_entry_reason', 'smallint'),
      col('business_date', 'date'),
    ]),
    sales: TableBuffer.insert('sales', [
      col('id', 'uuid'),
      col('client_request_id', 'uuid'),
      col('branch_id', 'uuid'),
      col('visit_id', 'uuid'),
      col('customer_id', 'uuid'),
      col('status', 'smallint'),
    ]),
    items: TableBuffer.insert('sale_items', [
      col('id', 'uuid'),
      col('sale_id', 'uuid'),
      col('sort_order', 'smallint'),
      col('line_type', 'smallint'),
      col('service_id', 'uuid'),
      col('product_id', 'uuid'),
      col('performed_by_employee_id', 'uuid'),
      col('description_mm', text),
      col('description_en', text),
      col('quantity', 'int'),
      col('list_price_amount', 'bigint'),
      col('unit_price_amount', 'bigint'),
      col('line_discount_amount', 'bigint'),
    ]),
    finish: TableBuffer.update('sales', 'id', [
      col('id', 'uuid'),
      col('status', 'smallint'),
      col('subtotal_amount', 'bigint'),
      col('discount_amount', 'bigint'),
      col('discount_code_id', 'uuid'),
      col('total_amount', 'bigint'),
      col('receipt_number', text),
      col('receipt_year', 'smallint'),
      col('receipt_month', 'smallint'),
      col('receipt_seq', 'int'),
      col('finished_at', 'timestamptz'),
      col('finished_by_user_id', 'uuid'),
      col('business_date', 'date'),
    ]),
    payments: TableBuffer.insert('payments', [
      col('id', 'uuid'),
      col('client_request_id', 'uuid'),
      col('sale_id', 'uuid'),
      col('payment_method_id', 'uuid'),
      col('amount', 'bigint'),
      col('collected_by_employee_id', 'uuid'),
      col('received_at', 'timestamptz'),
      col('recorded_by_user_id', 'uuid'),
      col('external_reference', text),
      col('verified_at', 'timestamptz'),
      col('verified_by_user_id', 'uuid'),
    ]),
    refunds: TableBuffer.insert('refunds', [
      col('id', 'uuid'),
      col('client_request_id', 'uuid'),
      col('sale_id', 'uuid'),
      col('branch_id', 'uuid'),
      col('kind', 'smallint'),
      col('payment_method_id', 'uuid'),
      col('amount', 'bigint'),
      col('reason', text),
      col('refund_receipt_number', text),
      col('receipt_year', 'smallint'),
      col('receipt_month', 'smallint'),
      col('receipt_seq', 'int'),
      col('business_date', 'date'),
      col('refunded_at', 'timestamptz'),
      col('refunded_by_user_id', 'uuid'),
    ]),
    refundItems: TableBuffer.insert('refund_items', [
      col('id', 'uuid'),
      col('refund_id', 'uuid'),
      col('sale_item_id', 'uuid'),
      col('quantity', 'int'),
      col('amount', 'bigint'),
    ]),
    adjustments: TableBuffer.insert('sale_adjustments', [
      col('id', 'uuid'),
      col('sale_id', 'uuid'),
      col('adjustment_type', 'smallint'),
      col('payment_id', 'uuid'),
      col('sale_item_id', 'uuid'),
      col('new_payment_method_id', 'uuid'),
      col('new_employee_id', 'uuid'),
      col('reason', text),
      col('adjusted_by_user_id', 'uuid'),
      col('adjusted_at', 'timestamptz'),
    ]),
    requests: TableBuffer.insert('discount_requests', [
      col('id', 'uuid'),
      col('sale_id', 'uuid'),
      col('requested_by_user_id', 'uuid'),
      col('requested_at', 'timestamptz'),
      col('discount_type', 'smallint'),
      col('discount_percent', 'smallint'),
      col('reason', text),
      col('status', 'smallint'),
      col('decided_by_user_id', 'uuid'),
      col('decided_at', 'timestamptz'),
    ]),
  };
}

/** Writes the dataset into the database `options.db` points at; returns what it wrote. */
export async function generateDataset(options: GenerateOptions): Promise<DatasetCounts> {
  const { db } = options;
  const days = options.days ?? DATASET_DAYS;
  const log = options.log ?? (() => undefined);
  const company = (
    await db.$queryRawUnsafe<{ id: string }[]>('SELECT id FROM companies LIMIT 1')
  )[0]?.id;
  const methods = await db.$queryRawUnsafe<{ id: string; code: string }[]>(
    "SELECT id, code FROM payment_methods WHERE code IN ('CASH', 'KBZPAY')",
  );
  const cash = methods.find((method) => method.code === 'CASH')?.id;
  const kbz = methods.find((method) => method.code === 'KBZPAY')?.id;
  if (company === undefined || cash === undefined || kbz === undefined) {
    throw new Error(
      'perf-dataset: the database has no company or no CASH / KBZPAY method — seed it first',
    );
  }
  await db.$executeRawUnsafe(
    `INSERT INTO discount_codes (id, company_id, code, name_mm, discount_type, discount_percent, created_by_user_id)
     VALUES ($1::uuid, $2::uuid, 'REGULAR10', 'REGULAR10', 1, 10, $3::uuid) ON CONFLICT (company_id, code) DO NOTHING`,
    rowId(0xc0de, 1),
    company,
    users.E001,
  );
  const regular10 = (
    await db.$queryRawUnsafe<{ id: string }[]>(
      "SELECT id FROM discount_codes WHERE code = 'REGULAR10' LIMIT 1",
    )
  )[0]?.id;
  if (regular10 === undefined) throw new Error('perf-dataset: REGULAR10 missing');

  const customers = TableBuffer.insert('customers', [
    col('id', 'uuid'),
    col('company_id', 'uuid'),
    col('name', text),
    col('phone', text),
    col('phone_normalized', text),
  ]);
  for (let n = 0; n < CUSTOMER_POOL; n += 1) {
    const digits = String(n).padStart(6, '0');
    customers.push(
      rowId(KIND.customers, n),
      company,
      `Perf Customer ${digits}`,
      `09 7${digits}`,
      `+95970${digits}`,
    );
  }
  await customers.flush(db);

  const counts = emptyCounts();
  counts.customers = CUSTOMER_POOL;
  const out = buffers();
  const receipts = new Map<
    string,
    { kind: number; branch: BranchKey; year: number; month: number; last: number }
  >();
  const nextSeq = (kind: 1 | 2, branch: BranchKey, date: string): number => {
    const { year, month } = yearMonth(date);
    const key = `${kind}|${branch}|${year}|${month}`;
    const counter = receipts.get(key) ?? { kind, branch, year, month, last: 0 };
    counter.last += 1;
    receipts.set(key, counter);
    return counter.last;
  };
  let n = 0;
  let pending = 0;
  let kbzNumber = 0;

  const flushAll = async (): Promise<void> => {
    // Dependency order: visits, the OPEN sales, their lines, the finish, then everything that points at them.
    for (const buffer of [
      out.visits,
      out.sales,
      out.items,
      out.finish,
      out.payments,
      out.refunds,
      out.refundItems,
      out.adjustments,
      out.requests,
    ]) {
      await buffer.flush(db);
    }
    pending = 0;
  };

  for (const sale of datasetPlan(options.seed, days, options.endDate)) {
    n += 1;
    pending += 1;
    const staff = BRANCH_STAFF[sale.branch];
    const branchId = branches[sale.branch];
    const saleId = rowId(KIND.sales, n);
    const performer = sale.performer === null ? null : person(sale.performer);
    const recorder = person(sale.recordedBy ?? sale.performer ?? staff.others[0] ?? 'E001');
    const finishedAt = stamp(sale.date, sale.minute);
    const visitId = performer === null ? null : rowId(KIND.visits, n);
    if (performer !== null && visitId !== null) {
      const started = stamp(sale.date, sale.minute - (sale.late ? 120 : 25));
      out.visits.push(
        visitId,
        rowId(KIND.visitRequests, n),
        branchId,
        performer.employee,
        sale.recordedBy !== sale.performer ? 1 : null,
        3,
        started,
        recorder.user,
        stamp(sale.date, sale.minute - 5),
        recorder.user,
        finishedAt,
        sale.late,
        sale.late ? 1 : null,
        sale.date,
      );
      counts.visits += 1;
    }
    out.sales.push(
      saleId,
      rowId(KIND.saleRequests, n),
      branchId,
      visitId,
      sale.customer === null ? null : rowId(KIND.customers, sale.customer),
      1,
    );
    const itemIds: string[] = [];
    let subtotal = 0;
    let discount = 0;
    sale.lines.forEach((line, index) => {
      const id = rowId(KIND.items, n * 4 + index);
      itemIds.push(id);
      subtotal += line.price;
      discount += line.discount;
      const name = line.service === null ? 'Pomade' : line.service.replace('_', ' ').toLowerCase();
      out.items.push(
        id,
        saleId,
        index + 1,
        line.kind === 'service' ? 1 : 2,
        line.service === null ? null : services[line.service],
        line.kind === 'product' ? products.POMADE : null,
        line.kind === 'service' ? (performer?.employee ?? null) : null,
        name,
        name,
        1,
        line.price,
        line.price,
        line.discount,
      );
    });
    const total = subtotal - discount;
    const seq = nextSeq(1, sale.branch, sale.date);
    const { year, month } = yearMonth(sale.date);
    out.finish.push(
      saleId,
      2,
      subtotal,
      discount,
      sale.coded ? regular10 : null,
      total,
      `${sale.branch}-${year}-${MONTHS[month - 1] ?? ''}-${String(seq).padStart(5, '0')}`,
      year,
      month,
      seq,
      finishedAt,
      recorder.user,
      sale.date,
    );
    const paymentIds: string[] = [];
    sale.payments.forEach((payment, index) => {
      const id = rowId(KIND.payments, n * 2 + index);
      paymentIds.push(id);
      kbzNumber += payment.method === 'KBZPAY' ? 1 : 0;
      out.payments.push(
        id,
        rowId(KIND.paymentRequests, n * 2 + index),
        saleId,
        payment.method === 'CASH' ? cash : kbz,
        payment.amount,
        employees[payment.collector],
        finishedAt,
        recorder.user,
        payment.method === 'KBZPAY' ? `KBZ${String(kbzNumber).padStart(10, '0')}` : null,
        payment.verified ? stamp(sale.date, Math.min(sale.minute + 30, 1_439)) : null,
        payment.verified ? users[staff.others[0] ?? 'E001'] : null,
      );
    });
    counts.sales += 1;
    counts.sale_items += sale.lines.length;
    counts.payments += sale.payments.length;
    counts.total_kyats += BigInt(total);

    if (sale.refundAfterDays !== null) {
      const first = sale.lines[0];
      const refundDate = plusDays(sale.date, sale.refundAfterDays);
      const { year: refundYear, month: refundMonth } = yearMonth(refundDate);
      const refundSeq = nextSeq(2, sale.branch, refundDate);
      const refundId = rowId(KIND.refunds, n);
      const amount = (first?.price ?? 0) - (first?.discount ?? 0);
      out.refunds.push(
        refundId,
        rowId(KIND.refundRequests, n),
        saleId,
        branchId,
        1,
        cash,
        amount,
        'Customer unhappy',
        `${sale.branch}-RF-${refundYear}-${MONTHS[refundMonth - 1] ?? ''}-${String(refundSeq).padStart(5, '0')}`,
        refundYear,
        refundMonth,
        refundSeq,
        refundDate,
        stamp(refundDate, 16 * 60),
        users.E001,
      );
      out.refundItems.push(rowId(KIND.refundItems, n), refundId, itemIds[0] ?? '', 1, amount);
      counts.refunds += 1;
      counts.refund_items += 1;
    }
    if (sale.adjustment !== null) {
      const type = sale.adjustment === 2 && performer === null ? 3 : sale.adjustment;
      const other = employees[sale.performer === 'E004' ? 'E005' : (staff.others[0] ?? 'E001')];
      const row: Cell[] = [
        rowId(KIND.adjustments, n),
        saleId,
        type,
        type === 1 || type === 3 ? (paymentIds[0] ?? null) : null,
        type === 2 ? (itemIds[0] ?? null) : null,
        type === 1 ? (sale.payments[0]?.method === 'CASH' ? kbz : cash) : null,
        type === 2 || type === 3 ? other : null,
        type === 9 ? 'Customer asked for a copy' : 'Correction',
        users.E001,
        stamp(sale.date, Math.min(sale.minute + 90, 1_439)),
      ];
      out.adjustments.push(...row);
      counts.sale_adjustments += 1;
    }
    if (sale.rejectedRequest && performer !== null) {
      out.requests.push(
        rowId(KIND.requests, n),
        saleId,
        performer.user,
        stamp(sale.date, sale.minute - 3),
        1,
        10,
        'Regular customer',
        3,
        users[staff.others[0] ?? 'E001'],
        stamp(sale.date, sale.minute - 2),
      );
      counts.discount_requests += 1;
    }
    counts.money_rows += moneyRowsOf(sale);
    if (pending >= BATCH_SALES) {
      await flushAll();
      log(`${sale.date}: ${counts.sales} sales`);
    }
  }
  await flushAll();
  for (const counter of receipts.values()) {
    await db.$executeRawUnsafe(
      `INSERT INTO receipt_counters (branch_id, kind, receipt_year, receipt_month, last_seq)
       VALUES ($1::uuid, $2::smallint, $3::smallint, $4::smallint, $5::int)
       ON CONFLICT (branch_id, kind, receipt_year, receipt_month)
       DO UPDATE SET last_seq = GREATEST(receipt_counters.last_seq, EXCLUDED.last_seq), updated_at = now()`,
      branches[counter.branch],
      counter.kind,
      counter.year,
      counter.month,
      counter.last,
    );
  }
  return counts;
}
