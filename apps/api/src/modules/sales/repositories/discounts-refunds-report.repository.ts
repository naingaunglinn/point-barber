import { Injectable } from '@nestjs/common';
import {
  DiscountRequestStatus,
  DiscountType,
  RefundKind,
  SaleItemLineType,
  SaleStatus,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';
import { effectiveSaleCtes } from './effective-sale.repository.js';

// The statements of report ④ Discounts & refunds (add-reports-sales part C · design D6 · D9 · P8.RPT.05 · P8-RULE-15 ④
// · D-PAY-04 / 05 · P4-RULE-14 / 15 · owner F6 · readings 6, 12 · RS6 ★ · CG-DB-09): read-only, run inside the report's
// one REPEATABLE READ snapshot, a fixed number of statements whatever the data. Discounts come from the period's
// FINISHED sales (`sales.discount_amount`, `sale_items.line_discount_amount` of the lines a barber EFFECTIVELY
// performed); refunds and overpayment returns count on the refund's own `business_date`; requests by the Myanmar date
// of `requested_at`; adjustments by the Myanmar date of `adjusted_at`. This is the standing read-only cross-module
// exception of CG-ARCH-02 (`employees`, `branches`): no table is written.

/** What every statement needs: the branches read, the period and the report's filters. */
export interface DiscountsFilter {
  readonly branchIds: readonly string[];
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly codeIds: readonly string[] | undefined;
  readonly employeeIds: readonly string[] | undefined;
}

export interface NamedCell {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface DiscountTotalsRow {
  readonly amount: bigint;
  readonly uses: number;
}
export interface RequestRow {
  readonly employee_id: string | null;
  readonly is_total: boolean;
  readonly requested: number;
  readonly approved: number;
  readonly rejected: number;
}
export interface CodeRow {
  readonly code: NamedCell & { readonly code: string };
  readonly uses: number;
  readonly amount: bigint;
  readonly branches: readonly NamedCell[];
}
export interface BarberDiscountRow {
  readonly employee_id: string;
  readonly code_uses: number;
  readonly discount_amount: bigint;
}
export interface RefundTotalsRow {
  readonly kind: number;
  readonly n: number;
  readonly amount: bigint;
}
export interface RefundMethodRow {
  readonly method: NamedCell;
  readonly refunds_count: number;
  readonly amount: bigint;
}
export interface AdjustmentTypeRow {
  readonly type: number;
  readonly adjustments_count: number;
}
export interface EmployeeName {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

const inScope = (column: string, ids: readonly string[]): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(column)} = ANY(${[...ids]}::uuid[])`;

/** `expr` is one of the ids asked for; TRUE without the filter. */
const only = (expr: string, ids: readonly string[] | undefined): Prisma.Sql =>
  ids === undefined || ids.length === 0
    ? Prisma.sql`TRUE`
    : Prisma.sql`${Prisma.raw(expr)} = ANY(${[...ids]}::uuid[])`;

/** `{ id, name_mm, name_en }` of a joined alias, or null when the join found nothing. */
const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

/** The Myanmar day `date` as the instants it starts and ends (`requested_at`, `adjusted_at` are timestamptz). */
const startOf = (date: string): Prisma.Sql =>
  Prisma.sql`(${date}::date::timestamp AT TIME ZONE 'Asia/Yangon')`;
const endOf = (date: string): Prisma.Sql =>
  Prisma.sql`((${date}::date + 1)::timestamp AT TIME ZONE 'Asia/Yangon')`;

/** The period's FINISHED sales at the branches read, narrowed by the code filter. */
const periodSales = (f: DiscountsFilter): Prisma.Sql => Prisma.sql`
    period_sales AS (
      SELECT s.id, s.branch_id, s.discount_code_id, s.discount_amount
      FROM sales s
      WHERE s.status = ${SaleStatus.FINISHED} AND ${inScope('s.branch_id', f.branchIds)}
        AND s.business_date BETWEEN ${f.from}::date AND ${f.to}::date
        AND ${only('s.discount_code_id', f.codeIds)}
    )`;

@Injectable()
export class DiscountsRefundsReportRepository {
  /** Σ `sales.discount_amount` and the number of sales that used a discount code. */
  async discountTotals(db: Tx, f: DiscountsFilter): Promise<DiscountTotalsRow> {
    const rows = await db.$queryRaw<DiscountTotalsRow[]>`
      WITH ${periodSales(f)}
      SELECT coalesce(sum(discount_amount), 0)::bigint AS amount,
             (count(*) FILTER (WHERE discount_code_id IS NOT NULL))::int AS uses
      FROM period_sales`;
    const row = rows[0];
    if (row === undefined)
      throw new Error('discounts report: the totals statement returned no row');
    return row;
  }

  /** Discount requests of the period by `requested_at`, any status (RS6 ★): one row per requester and a total row. */
  requests(db: Tx, f: DiscountsFilter): Promise<RequestRow[]> {
    return db.$queryRaw<RequestRow[]>`
      SELECT e.id AS employee_id, GROUPING(e.id) = 1 AS is_total, count(*)::int AS requested,
             (count(*) FILTER (WHERE dr.status = ${DiscountRequestStatus.APPROVED}))::int AS approved,
             (count(*) FILTER (WHERE dr.status = ${DiscountRequestStatus.REJECTED}))::int AS rejected
      FROM discount_requests dr
      JOIN sales s ON s.id = dr.sale_id
      JOIN employees e ON e.user_id = dr.requested_by_user_id
      WHERE ${inScope('s.branch_id', f.branchIds)}
        AND dr.requested_at >= ${startOf(f.from)} AND dr.requested_at < ${endOf(f.to)}
        AND ${only('e.id', f.employeeIds)}
      GROUP BY GROUPING SETS ((e.id), ())`;
  }

  /** Uses, amount and branches per discount code. */
  byCode(db: Tx, f: DiscountsFilter): Promise<CodeRow[]> {
    return db.$queryRaw<CodeRow[]>`
      WITH ${periodSales(f)}
      SELECT jsonb_build_object('id', dc.id, 'code', dc.code, 'name_mm', dc.name_mm, 'name_en', dc.name_en)
               AS code,
             count(*)::int AS uses, coalesce(sum(ps.discount_amount), 0)::bigint AS amount,
             jsonb_agg(DISTINCT jsonb_build_object('id', b.id, 'name_mm', b.name_mm, 'name_en', b.name_en))
               AS branches
      FROM period_sales ps
      JOIN discount_codes dc ON dc.id = ps.discount_code_id
      JOIN branches b ON b.id = ps.branch_id
      GROUP BY dc.id, dc.code, dc.name_mm, dc.name_en
      ORDER BY uses DESC, dc.code, dc.id`;
  }

  /**
   * Per barber: sales with a discount code that have a SERVICE line the barber effectively performed (a sale once
   * per barber) and Σ `line_discount_amount` of those lines (design D9).
   */
  byBarber(db: Tx, f: DiscountsFilter): Promise<BarberDiscountRow[]> {
    return db.$queryRaw<BarberDiscountRow[]>`
      WITH ${periodSales(f)},
      ${effectiveSaleCtes(Prisma.sql`SELECT id FROM period_sales`)}
      SELECT COALESCE(ep.value_id, si.performed_by_employee_id) AS employee_id,
             (count(DISTINCT ps.id) FILTER (WHERE ps.discount_code_id IS NOT NULL))::int AS code_uses,
             coalesce(sum(si.line_discount_amount), 0)::bigint AS discount_amount
      FROM period_sales ps
      JOIN sale_items si ON si.sale_id = ps.id AND si.line_type = ${SaleItemLineType.SERVICE}
        AND si.removed_at IS NULL
      LEFT JOIN eff_performer ep ON ep.target_id = si.id
      WHERE ${only('COALESCE(ep.value_id, si.performed_by_employee_id)', f.employeeIds)}
      GROUP BY COALESCE(ep.value_id, si.performed_by_employee_id)
      HAVING count(DISTINCT ps.id) FILTER (WHERE ps.discount_code_id IS NOT NULL) > 0
          OR coalesce(sum(si.line_discount_amount), 0) > 0`;
  }

  /** Refunds (kind 1) and overpayment returns (kind 2) on the refund's own business date. */
  refundTotals(db: Tx, f: DiscountsFilter): Promise<RefundTotalsRow[]> {
    return db.$queryRaw<RefundTotalsRow[]>`
      SELECT r.kind::int AS kind, count(*)::int AS n, coalesce(sum(r.amount), 0)::bigint AS amount
      FROM refunds r
      WHERE ${inScope('r.branch_id', f.branchIds)}
        AND r.business_date BETWEEN ${f.from}::date AND ${f.to}::date
      GROUP BY r.kind`;
  }

  refundsByMethod(db: Tx, f: DiscountsFilter): Promise<RefundMethodRow[]> {
    return db.$queryRaw<RefundMethodRow[]>`
      SELECT ${cell('m')} AS method, count(*)::int AS refunds_count, sum(r.amount)::bigint AS amount
      FROM refunds r JOIN payment_methods m ON m.id = r.payment_method_id
      WHERE r.kind = ${RefundKind.SALE_REFUND} AND ${inScope('r.branch_id', f.branchIds)}
        AND r.business_date BETWEEN ${f.from}::date AND ${f.to}::date
      GROUP BY m.id, m.name_mm, m.name_en
      ORDER BY amount DESC, m.name_mm COLLATE "my-x-icu", m.id`;
  }

  /** Adjustments of the period by the Myanmar date of `adjusted_at`, per type (1 / 2 / 3 / 9). */
  adjustmentsByType(db: Tx, f: DiscountsFilter): Promise<AdjustmentTypeRow[]> {
    return db.$queryRaw<AdjustmentTypeRow[]>`
      SELECT a.adjustment_type::int AS type, count(*)::int AS adjustments_count
      FROM sale_adjustments a JOIN sales s ON s.id = a.sale_id
      WHERE ${inScope('s.branch_id', f.branchIds)}
        AND a.adjusted_at >= ${startOf(f.from)} AND a.adjusted_at < ${endOf(f.to)}
      GROUP BY a.adjustment_type ORDER BY a.adjustment_type`;
  }

  employeeNames(db: Tx, ids: readonly string[]): Promise<EmployeeName[]> {
    return db.$queryRaw<EmployeeName[]>`
      SELECT id, name_mm, name_en FROM employees WHERE id = ANY(${[...ids]}::uuid[])`;
  }

  /** `detail=refunds`: the kind-1 refunds of the period with the original receipt and date. */
  refundsTable(f: DiscountsFilter, columns: TableSpec['columns']): TableSpec {
    return {
      key: 'refunds',
      columns,
      source: Prisma.sql`
        SELECT r.id, r.refund_receipt_number, r.refunded_at, s.receipt_number AS original_receipt,
               to_char(s.business_date, 'YYYY-MM-DD') AS original_date, ${cell('m')} AS method, r.amount,
               r.reason, ${cell('e')} AS refunded_by
        FROM refunds r
        JOIN sales s ON s.id = r.sale_id
        JOIN payment_methods m ON m.id = r.payment_method_id
        LEFT JOIN employees e ON e.user_id = r.refunded_by_user_id
        WHERE r.kind = ${RefundKind.SALE_REFUND} AND ${inScope('r.branch_id', f.branchIds)}
          AND r.business_date BETWEEN ${f.from}::date AND ${f.to}::date`,
      sorts: {
        refunded_at: { column: 'refunded_at', type: 'timestamptz' },
        amount: { column: 'amount', type: 'bigint' },
      },
      allowed: ['-refunded_at', 'refunded_at', '-amount'],
      totals: Prisma.sql`SELECT coalesce(sum(amount), 0)::bigint AS amount FROM rows`,
    };
  }

  /**
   * `detail=requests`: the period's discount requests. `amount` is the amount asked — null when the request asks a
   * percent, which no source turns into kyats before the sale is finished.
   */
  requestsTable(f: DiscountsFilter, columns: TableSpec['columns']): TableSpec {
    return {
      key: 'requests',
      columns,
      source: Prisma.sql`
        SELECT dr.id, dr.requested_at, COALESCE(s.receipt_number, s.visit_id::text) AS receipt_or_visit,
               ${cell('req')} AS requested_by, dr.status::int AS status, ${cell('dec')} AS decided_by,
               dr.decided_at,
               CASE WHEN dr.discount_type = ${DiscountType.AMOUNT} THEN dr.discount_amount END AS amount
        FROM discount_requests dr
        JOIN sales s ON s.id = dr.sale_id
        JOIN employees req ON req.user_id = dr.requested_by_user_id
        LEFT JOIN employees dec ON dec.user_id = dr.decided_by_user_id
        WHERE ${inScope('s.branch_id', f.branchIds)}
          AND dr.requested_at >= ${startOf(f.from)} AND dr.requested_at < ${endOf(f.to)}
          AND ${only('req.id', f.employeeIds)}`,
      sorts: { requested_at: { column: 'requested_at', type: 'timestamptz' } },
      allowed: ['-requested_at', 'requested_at'],
    };
  }

  /** `detail=adjustments`: the period's adjustments with their reasons. */
  adjustmentsTable(f: DiscountsFilter, columns: TableSpec['columns']): TableSpec {
    return {
      key: 'adjustments',
      columns,
      source: Prisma.sql`
        SELECT a.id, a.adjusted_at, s.receipt_number, a.adjustment_type::int AS type, a.reason,
               ${cell('e')} AS adjusted_by
        FROM sale_adjustments a
        JOIN sales s ON s.id = a.sale_id
        LEFT JOIN employees e ON e.user_id = a.adjusted_by_user_id
        WHERE ${inScope('s.branch_id', f.branchIds)}
          AND a.adjusted_at >= ${startOf(f.from)} AND a.adjusted_at < ${endOf(f.to)}`,
      sorts: { adjusted_at: { column: 'adjusted_at', type: 'timestamptz' } },
      allowed: ['-adjusted_at', 'adjusted_at'],
    };
  }
}
