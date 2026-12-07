import { Injectable } from '@nestjs/common';
import { DailyClosingStatus, RefundKind, SaleItemLineType, SaleStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';
import { effectiveSaleCtes } from './effective-sale.repository.js';

// The statements of report ③ Payments & KBZPay (add-reports-sales part C · design D8 · D9 · P8.RPT.04 · P8-RULE-15 ③
// · D-PAY-01 / 02 · P4-RULE-15 v1.7 · owner E3 · P7-RULE-08 · readings 8, 9 · CG-DB-09): read-only, run inside the
// report's one REPEATABLE READ snapshot, a fixed number of statements whatever the data. The payments are the
// non-voided ones of the period's FINISHED sales (by the sale's business date); the method and the collector are the
// EFFECTIVE ones (the latest PAYMENT_METHOD / COLLECTED_BY adjustment, else the stored value — `effectiveSaleCtes`).
// This is the standing read-only cross-module exception of CG-ARCH-02 (`daily_closings`, `employees`): no table is
// written.

/** What every statement needs: the branches read, the period and the report's filters. */
export interface PaymentsFilter {
  readonly branchIds: readonly string[];
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly methodIds: readonly string[] | undefined;
  readonly collectorIds: readonly string[] | undefined;
  /** `true`: methods that need verification and are verified; `false`: those still unverified; unset: all. */
  readonly verified: boolean | undefined;
}

export interface PaymentTotalsRow {
  readonly collected: bigint;
  readonly cash: bigint;
  readonly noncash: bigint;
  readonly verified_amount: bigint;
  readonly verified_count: number;
  readonly unverified_amount: bigint;
  readonly unverified_count: number;
  readonly after_close_count: number;
  readonly by_other_count: number;
}

/** A named thing of a cell: `{ id, name_mm, name_en }`. */
export interface NamedCell {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface MethodRow {
  readonly method: NamedCell;
  readonly payments_count: number;
  readonly amount: bigint;
}

export interface CollectorRow {
  readonly collector: NamedCell;
  readonly payments_count: number;
  readonly amount: bigint;
}

const inList = (column: string, ids: readonly string[] | undefined): Prisma.Sql =>
  ids === undefined || ids.length === 0
    ? Prisma.sql`TRUE`
    : Prisma.sql`${Prisma.raw(column)} = ANY(${[...ids]}::uuid[])`;

/** `{ id, name_mm, name_en }` of a joined alias, or null when the join found nothing. */
const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

/** The verified filter on the effective method's copy of `requires_verification` (alias `m`). */
function verifiedFilter(verified: boolean | undefined): Prisma.Sql {
  if (verified === undefined) return Prisma.sql`TRUE`;
  return verified
    ? Prisma.sql`(m.requires_verification AND pay.verified_at IS NOT NULL)`
    : Prisma.sql`(m.requires_verification AND pay.verified_at IS NULL)`;
}

/**
 * The CTEs every statement starts from: the period's sales, the three effective ledgers, the payments with their
 * effective method and collector, and `cp` — those payments with the method's flags, the closing of their
 * branch-date and the filters of the request.
 */
function base(f: PaymentsFilter): Prisma.Sql {
  return Prisma.sql`
    period_sales AS (
      SELECT s.id, s.branch_id, s.business_date, s.receipt_number
      FROM sales s
      WHERE s.status = ${SaleStatus.FINISHED} AND ${inList('s.branch_id', f.branchIds)}
        AND s.business_date BETWEEN ${f.from}::date AND ${f.to}::date
    ),
    ${effectiveSaleCtes(Prisma.sql`SELECT id FROM period_sales`)},
    pay AS (
      SELECT p.id, p.sale_id, ps.receipt_number, ps.branch_id, ps.business_date, p.amount, p.received_at,
             p.external_reference, p.verified_at, p.verified_by_user_id,
             COALESCE(em.value_id, p.payment_method_id) AS method_id,
             COALESCE(ec.value_id, p.collected_by_employee_id) AS collector_id
      FROM period_sales ps
      JOIN payments p ON p.sale_id = ps.id AND p.voided_at IS NULL
      LEFT JOIN eff_method em ON em.target_id = p.id
      LEFT JOIN eff_collector ec ON ec.target_id = p.id
    ),
    cp AS (
      SELECT pay.*, m.is_cash, m.requires_verification,
             (pay.verified_at IS NOT NULL AND dc.closed_at IS NOT NULL AND pay.verified_at > dc.closed_at)
               AS after_close
      FROM pay
      JOIN payment_methods m ON m.id = pay.method_id
      LEFT JOIN daily_closings dc ON dc.branch_id = pay.branch_id AND dc.business_date = pay.business_date
        AND dc.status = ${DailyClosingStatus.CLOSED}
      WHERE ${inList('pay.method_id', f.methodIds)} AND ${inList('pay.collector_id', f.collectorIds)}
        AND ${verifiedFilter(f.verified)}
    )`;
}

@Injectable()
export class PaymentsReportRepository {
  /**
   * The summary members in one statement: money by cash / non-cash, verified and unverified (a method that needs
   * verification, by `verified_at`), verified after the closing, and payments collected by someone who is not a
   * performer of the sale (P8-RULE-15 ③ — a sale without a SERVICE line has no performer and counts nowhere).
   */
  async totals(db: Tx, f: PaymentsFilter): Promise<PaymentTotalsRow> {
    const rows = await db.$queryRaw<PaymentTotalsRow[]>`
      WITH ${base(f)},
      flagged AS (
        SELECT cp.*, EXISTS (
          SELECT 1 FROM sale_items si
          LEFT JOIN eff_performer ep ON ep.target_id = si.id
          WHERE si.sale_id = cp.sale_id AND si.line_type = ${SaleItemLineType.SERVICE}
            AND si.removed_at IS NULL
            AND COALESCE(ep.value_id, si.performed_by_employee_id) <> cp.collector_id) AS by_other
        FROM cp
      )
      SELECT coalesce(sum(amount), 0)::bigint AS collected,
        coalesce(sum(amount) FILTER (WHERE is_cash), 0)::bigint AS cash,
        coalesce(sum(amount) FILTER (WHERE NOT is_cash), 0)::bigint AS noncash,
        coalesce(sum(amount) FILTER (WHERE requires_verification AND verified_at IS NOT NULL), 0)::bigint
          AS verified_amount,
        (count(*) FILTER (WHERE requires_verification AND verified_at IS NOT NULL))::int AS verified_count,
        coalesce(sum(amount) FILTER (WHERE requires_verification AND verified_at IS NULL), 0)::bigint
          AS unverified_amount,
        (count(*) FILTER (WHERE requires_verification AND verified_at IS NULL))::int AS unverified_count,
        (count(*) FILTER (WHERE after_close))::int AS after_close_count,
        (count(*) FILTER (WHERE by_other))::int AS by_other_count
      FROM flagged`;
    const row = rows[0];
    if (row === undefined) throw new Error('payments report: the totals statement returned no row');
    return row;
  }

  /** The kind-2 refunds (change handed back) of the period at the branches read, by their own date (reading 9). */
  async overpaymentReturns(db: Tx, f: PaymentsFilter): Promise<bigint> {
    const rows = await db.$queryRaw<{ amount: bigint }[]>`
      SELECT coalesce(sum(r.amount), 0)::bigint AS amount
      FROM refunds r
      WHERE r.kind = ${RefundKind.OVERPAYMENT_RETURN} AND ${inList('r.branch_id', f.branchIds)}
        AND r.business_date BETWEEN ${f.from}::date AND ${f.to}::date
        AND ${inList('r.payment_method_id', f.methodIds)}`;
    return rows[0]?.amount ?? 0n;
  }

  byMethod(db: Tx, f: PaymentsFilter): Promise<MethodRow[]> {
    return db.$queryRaw<MethodRow[]>`
      WITH ${base(f)}
      SELECT ${cell('m')} AS method, count(*)::int AS payments_count, sum(cp.amount)::bigint AS amount
      FROM cp JOIN payment_methods m ON m.id = cp.method_id
      GROUP BY m.id, m.name_mm, m.name_en
      ORDER BY amount DESC, m.name_mm COLLATE "my-x-icu", m.id`;
  }

  byCollector(db: Tx, f: PaymentsFilter): Promise<CollectorRow[]> {
    return db.$queryRaw<CollectorRow[]>`
      WITH ${base(f)}
      SELECT ${cell('e')} AS collector, count(*)::int AS payments_count, sum(cp.amount)::bigint AS amount
      FROM cp JOIN employees e ON e.id = cp.collector_id
      GROUP BY e.id, e.name_mm, e.name_en
      ORDER BY amount DESC, e.name_mm COLLATE "my-x-icu", e.id`;
  }

  /**
   * `detail=payments`: one row per payment. `performer` is the effective performer of the sale's first SERVICE line
   * (null for a product-only sale); `after_close` is the owner E3 flag; no customer member (AD-PERM-05).
   */
  detailSpec(f: PaymentsFilter, columns: TableSpec['columns']): TableSpec {
    return {
      key: 'payments',
      columns,
      source: Prisma.sql`
        WITH ${base(f)}
        SELECT cp.id, cp.receipt_number, cp.received_at, ${cell('m')} AS effective_method, cp.amount,
               cp.external_reference AS reference, ${cell('col')} AS collected_by,
               ${cell('perf')} AS performer, cp.verified_at, ${cell('ver')} AS verified_by, cp.after_close
        FROM cp
        JOIN payment_methods m ON m.id = cp.method_id
        JOIN employees col ON col.id = cp.collector_id
        LEFT JOIN employees ver ON ver.user_id = cp.verified_by_user_id
        LEFT JOIN LATERAL (
          SELECT COALESCE(ep.value_id, si.performed_by_employee_id) AS employee_id
          FROM sale_items si
          LEFT JOIN eff_performer ep ON ep.target_id = si.id
          WHERE si.sale_id = cp.sale_id AND si.line_type = ${SaleItemLineType.SERVICE}
            AND si.removed_at IS NULL
          ORDER BY si.sort_order, si.id
          LIMIT 1) first_line ON TRUE
        LEFT JOIN employees perf ON perf.id = first_line.employee_id`,
      sorts: {
        received_at: { column: 'received_at', type: 'timestamptz' },
        amount: { column: 'amount', type: 'bigint' },
      },
      allowed: ['-received_at', 'received_at', '-amount'],
      totals: Prisma.sql`SELECT coalesce(sum(amount), 0)::bigint AS amount FROM rows`,
    };
  }
}
