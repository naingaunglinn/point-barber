import { Injectable } from '@nestjs/common';
import {
  DiscountRequestStatus,
  RefundKind,
  SaleItemLineType,
  SaleStatus,
  VisitStatus,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';
import { effectiveSaleCtes } from './effective-sale.repository.js';

// The statements of report ② Barber performance (add-reports-sales part B · design D8 · D9 · P8-RULE-15 ② · P4-RULE-15
// · reading 7, 10 · RS6 ★ · CG-DB-09): read-only, run inside the report's one REPEATABLE READ snapshot, a fixed number
// of statements whatever the data — one grouped statement per member family, each with a `GROUPING SETS ((barber), ())`
// total row, so the summary counts a visit once while the table counts it for every barber who performed on it.
//
// The effective performer of a SERVICE line is the latest PERFORMER adjustment, else the stored barber
// (`effectiveSaleCtes`). The effective ids are those of the period's sales AND of the sales refunded in the period:
// F1 refunds S1 of 04/Oct, and without S1's id the refund would fall back to the stored performer.
// This is the standing read-only cross-module exception of CG-ARCH-02 (`visits`, `employees`): no table is written.

/** What every statement needs: the branches read, the period and the employee filter. */
export interface BarberFilter {
  readonly branchIds: readonly string[];
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly employeeIds: readonly string[] | undefined;
}

/** A grouped row: `employee_id` null and `is_total` true is the total row of the statement. */
interface Grouped {
  readonly employee_id: string | null;
  readonly is_total: boolean;
}

export interface LinesRow extends Grouped {
  /** Σ `line_total_amount` of the service lines of the period's FINISHED sales (net of the line discount). */
  readonly gross: bigint;
  readonly visits: bigint;
  readonly identified: bigint;
  readonly returning_count: bigint;
  readonly late: bigint;
  readonly proxy_recorded: bigint;
  readonly code_uses: bigint;
  readonly overrides: bigint;
}
export interface AmountRow extends Grouped {
  readonly amount: bigint;
}
export interface CountRow extends Grouped {
  readonly n: bigint;
}
export interface RequestRow extends Grouped {
  readonly requested: bigint;
  readonly approved: bigint;
  readonly rejected: bigint;
}
export interface EmployeeName {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

const inScope = (column: string, ids: readonly string[]): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(column)} = ANY(${[...ids]}::uuid[])`;

/** `expr` is one of the employees asked for; TRUE without the filter. */
const only = (expr: string, f: BarberFilter): Prisma.Sql =>
  f.employeeIds === undefined || f.employeeIds.length === 0
    ? Prisma.sql`TRUE`
    : Prisma.sql`${Prisma.raw(expr)} = ANY(${[...f.employeeIds]}::uuid[])`;

/** `{ id, name_mm, name_en }` of a joined alias, or null when the join found nothing. */
const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

/** The Myanmar day `date` as the instants it starts and ends (`requested_at` is a timestamptz). */
const startOf = (date: string): Prisma.Sql =>
  Prisma.sql`(${date}::date::timestamp AT TIME ZONE 'Asia/Yangon')`;
const endOf = (date: string): Prisma.Sql =>
  Prisma.sql`((${date}::date + 1)::timestamp AT TIME ZONE 'Asia/Yangon')`;

/** The CTEs every statement starts from: the period's sales and refunds and the three effective ledgers. */
function base(f: BarberFilter): Prisma.Sql {
  return Prisma.sql`
    period_sales AS (
      SELECT s.id, s.branch_id, s.visit_id, s.customer_id, s.discount_code_id, s.finished_at,
             s.business_date, s.receipt_number
      FROM sales s
      WHERE s.status = ${SaleStatus.FINISHED} AND ${inScope('s.branch_id', f.branchIds)}
        AND s.business_date BETWEEN ${f.from}::date AND ${f.to}::date
    ),
    period_refunds AS (
      SELECT r.id, r.sale_id
      FROM refunds r
      WHERE r.kind = ${RefundKind.SALE_REFUND} AND ${inScope('r.branch_id', f.branchIds)}
        AND r.business_date BETWEEN ${f.from}::date AND ${f.to}::date
    ),
    ${effectiveSaleCtes(Prisma.sql`SELECT id FROM period_sales UNION SELECT sale_id FROM period_refunds`)}`;
}

/** The SERVICE lines of the period's FINISHED visits with their effective performer. */
const SVC = (f: BarberFilter): Prisma.Sql => Prisma.sql`
    svc AS (
      SELECT si.id AS item_id, ps.id AS sale_id, ps.visit_id, ps.customer_id, ps.discount_code_id,
             ps.finished_at, ps.business_date, ps.branch_id, ps.receipt_number,
             COALESCE(ep.value_id, si.performed_by_employee_id) AS performer_id,
             si.line_total_amount, si.sort_order, si.price_override_reason IS NOT NULL AS overridden,
             COALESCE(si.description_en, si.description_mm) AS description
      FROM period_sales ps
      JOIN sale_items si ON si.sale_id = ps.id AND si.line_type = ${SaleItemLineType.SERVICE}
        AND si.removed_at IS NULL
      LEFT JOIN eff_performer ep ON ep.target_id = si.id
      WHERE ps.visit_id IS NOT NULL AND ${only('COALESCE(ep.value_id, si.performed_by_employee_id)', f)}
    )`;

@Injectable()
export class BarberPerformanceRepository {
  /**
   * Revenue before refunds, visits, identified visits, returning customers, late entries, proxy-recorded visits,
   * code uses and price overrides per effective performer, and in total (a visit counted once).
   */
  lines(db: Tx, f: BarberFilter): Promise<LinesRow[]> {
    return db.$queryRaw<LinesRow[]>`
      WITH ${base(f)}, ${SVC(f)},
      lines AS (
        SELECT svc.*, v.is_late_entry AS late,
               (v.proxy_reason IS NOT NULL OR v.started_by_user_id <> pe.user_id) AS proxy,
               (svc.customer_id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM sales earlier
                 WHERE earlier.customer_id = svc.customer_id AND earlier.status = ${SaleStatus.FINISHED}
                   AND earlier.visit_id IS NOT NULL AND earlier.finished_at < svc.finished_at)) AS returning_customer
        FROM svc
        JOIN visits v ON v.id = svc.visit_id
        JOIN employees pe ON pe.id = svc.performer_id
      )
      SELECT performer_id AS employee_id, GROUPING(performer_id) = 1 AS is_total,
             coalesce(sum(line_total_amount), 0)::bigint AS gross,
             count(DISTINCT visit_id)::bigint AS visits,
             count(DISTINCT visit_id) FILTER (WHERE customer_id IS NOT NULL)::bigint AS identified,
             count(DISTINCT customer_id) FILTER (WHERE returning_customer)::bigint AS returning_count,
             count(DISTINCT visit_id) FILTER (WHERE late)::bigint AS late,
             count(DISTINCT visit_id) FILTER (WHERE proxy)::bigint AS proxy_recorded,
             count(DISTINCT sale_id) FILTER (WHERE discount_code_id IS NOT NULL)::bigint AS code_uses,
             count(*) FILTER (WHERE overridden)::bigint AS overrides
      FROM lines
      GROUP BY GROUPING SETS ((performer_id), ())`;
  }

  /** The amounts refunded in the period (kind 1, on the refund date) per effective performer of the refunded line. */
  refunds(db: Tx, f: BarberFilter): Promise<AmountRow[]> {
    return db.$queryRaw<AmountRow[]>`
      WITH ${base(f)},
      refunded AS (
        SELECT COALESCE(ep.value_id, si.performed_by_employee_id) AS performer_id, ri.amount
        FROM period_refunds pr
        JOIN refund_items ri ON ri.refund_id = pr.id
        JOIN sale_items si ON si.id = ri.sale_item_id AND si.line_type = ${SaleItemLineType.SERVICE}
        LEFT JOIN eff_performer ep ON ep.target_id = si.id
        WHERE ${only('COALESCE(ep.value_id, si.performed_by_employee_id)', f)}
      )
      SELECT performer_id AS employee_id, GROUPING(performer_id) = 1 AS is_total,
             coalesce(sum(amount), 0)::bigint AS amount
      FROM refunded
      GROUP BY GROUPING SETS ((performer_id), ())`;
  }

  /** Payments of the barber's sales whose effective collector is someone else (voided payments never count). */
  proxyCollected(db: Tx, f: BarberFilter): Promise<CountRow[]> {
    return db.$queryRaw<CountRow[]>`
      WITH ${base(f)}, ${SVC(f)},
      performers AS (SELECT DISTINCT sale_id, performer_id FROM svc),
      collected AS (
        SELECT pf.performer_id, p.id AS payment_id
        FROM performers pf
        JOIN payments p ON p.sale_id = pf.sale_id AND p.voided_at IS NULL
        LEFT JOIN eff_collector ec ON ec.target_id = p.id
        WHERE COALESCE(ec.value_id, p.collected_by_employee_id) <> pf.performer_id
      )
      SELECT performer_id AS employee_id, GROUPING(performer_id) = 1 AS is_total,
             count(DISTINCT payment_id)::bigint AS n
      FROM collected
      GROUP BY GROUPING SETS ((performer_id), ())`;
  }

  /** Visits of the period recorded by this employee for a visit performed by someone else (D-VIS-12). */
  recordedForOthers(db: Tx, f: BarberFilter): Promise<CountRow[]> {
    return db.$queryRaw<CountRow[]>`
      WITH ${base(f)},
      recorded AS (
        SELECT rec.id AS recorder_id, v.id AS visit_id
        FROM period_sales ps
        JOIN visits v ON v.id = ps.visit_id
        JOIN employees rec ON rec.user_id = v.started_by_user_id
        WHERE v.performed_by_employee_id <> rec.id AND ${only('rec.id', f)}
      )
      SELECT recorder_id AS employee_id, GROUPING(recorder_id) = 1 AS is_total,
             count(DISTINCT visit_id)::bigint AS n
      FROM recorded
      GROUP BY GROUPING SETS ((recorder_id), ())`;
  }

  /** Discount requests by the MMT date of `requested_at` (RS6 ★), any status; approved = 2, rejected = 3. */
  requests(db: Tx, f: BarberFilter): Promise<RequestRow[]> {
    return db.$queryRaw<RequestRow[]>`
      SELECT e.id AS employee_id, GROUPING(e.id) = 1 AS is_total,
             count(*)::bigint AS requested,
             count(*) FILTER (WHERE dr.status = ${DiscountRequestStatus.APPROVED})::bigint AS approved,
             count(*) FILTER (WHERE dr.status = ${DiscountRequestStatus.REJECTED})::bigint AS rejected
      FROM discount_requests dr
      JOIN sales s ON s.id = dr.sale_id
      JOIN employees e ON e.user_id = dr.requested_by_user_id
      WHERE ${inScope('s.branch_id', f.branchIds)}
        AND dr.requested_at >= ${startOf(f.from)} AND dr.requested_at < ${endOf(f.to)}
        AND ${only('e.id', f)}
      GROUP BY GROUPING SETS ((e.id), ())`;
  }

  /** INCOMPLETE visits (status 0) by the visit's business date, per the visit's barber. */
  incompleteVisits(db: Tx, f: BarberFilter): Promise<CountRow[]> {
    return db.$queryRaw<CountRow[]>`
      SELECT v.performed_by_employee_id AS employee_id, GROUPING(v.performed_by_employee_id) = 1 AS is_total,
             count(*)::bigint AS n
      FROM visits v
      WHERE v.status = ${VisitStatus.INCOMPLETE} AND ${inScope('v.branch_id', f.branchIds)}
        AND v.business_date BETWEEN ${f.from}::date AND ${f.to}::date
        AND ${only('v.performed_by_employee_id', f)}
      GROUP BY GROUPING SETS ((v.performed_by_employee_id), ())`;
  }

  employeeNames(db: Tx, ids: readonly string[]): Promise<EmployeeName[]> {
    return db.$queryRaw<EmployeeName[]>`
      SELECT id, name_mm, name_en FROM employees WHERE id = ANY(${[...ids]}::uuid[])`;
  }

  /**
   * `detail=visits`: one row per visit and effective performer (a visit with two performers has two rows), the
   * performer's lines net of the line discount, newest finish first. The id is derived from the pair so the keyset
   * cursor is unique.
   */
  visitsTable(f: BarberFilter): Pick<TableSpec, 'source' | 'sorts' | 'allowed' | 'totals'> {
    return {
      source: this.visitsSource(f),
      sorts: {
        finished_at: { column: 'finished_at', type: 'timestamptz' },
        service_revenue: { column: 'service_revenue', type: 'bigint' },
      },
      allowed: ['-finished_at', 'finished_at', '-service_revenue'],
      totals: Prisma.sql`SELECT coalesce(sum(service_revenue), 0)::bigint AS service_revenue FROM rows`,
    };
  }

  private visitsSource(f: BarberFilter): Prisma.Sql {
    return Prisma.sql`
      WITH ${base(f)}, ${SVC(f)}
      SELECT md5(svc.visit_id::text || svc.performer_id::text)::uuid AS id,
             to_char(svc.business_date, 'YYYY-MM-DD') AS business_date,
             ${cell('b')} AS branch, ${cell('pe')} AS performer, svc.receipt_number,
             string_agg(svc.description, ', ' ORDER BY svc.sort_order) AS services,
             sum(svc.line_total_amount)::bigint AS service_revenue,
             (svc.customer_id IS NOT NULL) AS identified,
             v.is_late_entry AS late_entry,
             (v.proxy_reason IS NOT NULL OR v.started_by_user_id <> pe.user_id) AS proxy_recorded,
             ${cell('rec')} AS recorded_by,
             svc.finished_at
      FROM svc
      JOIN visits v ON v.id = svc.visit_id
      JOIN employees pe ON pe.id = svc.performer_id
      JOIN branches b ON b.id = svc.branch_id
      LEFT JOIN employees rec ON rec.user_id = v.started_by_user_id
      GROUP BY svc.visit_id, svc.performer_id, svc.sale_id, svc.business_date, svc.receipt_number,
               svc.customer_id, svc.finished_at, v.is_late_entry, v.proxy_reason, v.started_by_user_id,
               pe.id, pe.user_id, pe.name_mm, pe.name_en, b.id, b.name_mm, b.name_en,
               rec.id, rec.name_mm, rec.name_en`;
  }
}
