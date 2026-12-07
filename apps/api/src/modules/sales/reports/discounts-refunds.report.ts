import { Injectable } from '@nestjs/common';
import {
  type DiscountsRefundsQuery,
  type Metric,
  type Mmk,
  type ReportColumn,
  RefundKind,
  discountsRefundsQuerySchema,
  moneyToWire,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportRegistry,
  ReportTables,
} from '../../platform/index.js';
import {
  type DiscountsFilter,
  DiscountsRefundsReportRepository,
  type RefundTotalsRow,
  type RequestRow,
} from '../repositories/discounts-refunds-report.repository.js';

// Report ④ Discounts & refunds (add-reports-sales part C · design D6 · D9 · P8.RPT.05 · P8-RULE-15 ④ · D-PAY-04 / 05 ·
// P4-RULE-14 / 15 · owner F6 · readings 6, 12 · RS6 ★): registered at module start by `sales` on the shell of
// `platform/reports`. Discounts by code and by barber (a barber's share follows the EFFECTIVE performer of the
// line), requests by the date they were made, refunds and overpayment returns on the refund's own date, and the
// adjustments with their reasons. The code filter narrows the discount members; the employee filter narrows the
// barbers and the requests. No customer name, phone or commission figure appears (AD-PERM-05 · owner C1).

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.discounts_refunds.${key}`,
});

const BY_CODE_COLUMNS = [
  column('code', 'string'),
  column('uses', 'count'),
  column('amount', 'money'),
  column('branches', 'branch'),
];
const BY_BARBER_COLUMNS = [
  column('employee', 'employee'),
  column('code_uses', 'count'),
  column('discount_amount', 'money'),
  column('requests_requested', 'count'),
  column('requests_approved', 'count'),
  column('requests_rejected', 'count'),
];
const REFUNDS_BY_METHOD_COLUMNS = [
  column('method', 'string'),
  column('refunds_count', 'count'),
  column('amount', 'money'),
];
const ADJUSTMENTS_BY_TYPE_COLUMNS = [column('type', 'count'), column('adjustments_count', 'count')];
const REFUNDS_COLUMNS = [
  column('refund_receipt_number', 'string'),
  column('refunded_at', 'datetime'),
  column('original_receipt', 'string'),
  column('original_date', 'date'),
  column('method', 'string'),
  column('amount', 'money'),
  column('reason', 'string'),
  column('refunded_by', 'employee'),
];
const REQUESTS_COLUMNS = [
  column('requested_at', 'datetime'),
  column('receipt_or_visit', 'string'),
  column('requested_by', 'employee'),
  column('status', 'count'),
  column('decided_by', 'employee'),
  column('decided_at', 'datetime'),
  column('amount', 'money'),
];
const ADJUSTMENTS_COLUMNS = [
  column('adjusted_at', 'datetime'),
  column('receipt_number', 'string'),
  column('type', 'count'),
  column('reason', 'string'),
  column('adjusted_by', 'employee'),
];

const money = (key: string, value: bigint): Metric => ({
  key,
  value: moneyToWire(value as Mmk),
  unit: 'money',
  comparison: null,
});
const count = (key: string, value: number): Metric => ({
  key,
  value,
  unit: 'count',
  comparison: null,
});

interface Gathered {
  readonly discountAmount: bigint;
  readonly codeUses: number;
  readonly requests: RequestRow | undefined;
  readonly refunds: readonly RefundTotalsRow[];
  readonly adjustments: number;
}

function metricsOf(g: Gathered): Metric[] {
  const refund = g.refunds.find((row) => row.kind === RefundKind.SALE_REFUND);
  const returned = g.refunds.find((row) => row.kind === RefundKind.OVERPAYMENT_RETURN);
  return [
    money('discount_amount', g.discountAmount),
    count('code_uses_count', g.codeUses),
    count('requests_count', g.requests?.requested ?? 0),
    count('approved_count', g.requests?.approved ?? 0),
    count('rejected_count', g.requests?.rejected ?? 0),
    count('refunds_count', refund?.n ?? 0),
    money('refunds_amount', refund?.amount ?? 0n),
    money('overpayment_returns_amount', returned?.amount ?? 0n),
    count('adjustments_count', g.adjustments),
  ];
}

function filterOf(ctx: ReportContext<DiscountsRefundsQuery>): DiscountsFilter {
  return {
    branchIds: ctx.scope.branch_ids,
    from: ctx.period.from,
    to: ctx.period.to,
    codeIds: ctx.query.discount_code_id,
    employeeIds: ctx.query.employee_id,
  };
}

@Injectable()
export class DiscountsRefundsReport {
  constructor(private readonly repository: DiscountsRefundsReportRepository) {}

  /** Registers ④ on the report shell (called by `SalesModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  /** The summary: four statements (discounts, requests, refunds, adjustments), whatever the data. */
  private async gather(
    db: Tx,
    f: DiscountsFilter,
  ): Promise<Gathered & { requestRows: readonly RequestRow[]; adjustmentTypes: number[][] }> {
    const discounts = await this.repository.discountTotals(db, f);
    const requestRows = await this.repository.requests(db, f);
    const requests = requestRows.find((row) => row.is_total);
    const refunds = await this.repository.refundTotals(db, f);
    const types = await this.repository.adjustmentsByType(db, f);
    return {
      discountAmount: discounts.amount,
      codeUses: discounts.uses,
      requests,
      requestRows: requestRows.filter((row) => !row.is_total),
      refunds,
      adjustments: types.reduce((total, row) => total + row.adjustments_count, 0),
      adjustmentTypes: types.map((row) => [row.type, row.adjustments_count]),
    };
  }

  private async run(ctx: ReportContext<DiscountsRefundsQuery>): Promise<ReportBody> {
    const f = filterOf(ctx);
    const g = await this.gather(ctx.db, f);
    const codes = await this.repository.byCode(ctx.db, f);
    const barberLines = await this.repository.byBarber(ctx.db, f);
    const requestRows = g.requestRows;
    const methods = await this.repository.refundsByMethod(ctx.db, f);

    const ids = [
      ...new Set([
        ...barberLines.map((row) => row.employee_id),
        ...requestRows.flatMap((row) => row.employee_id ?? []),
      ]),
    ];
    const names = new Map(
      (await this.repository.employeeNames(ctx.db, ids)).map((name) => [name.id, name]),
    );
    const barbers = ids
      .map((id) => {
        const lines = barberLines.find((row) => row.employee_id === id);
        const asked = requestRows.find((row) => row.employee_id === id);
        return {
          employee: names.get(id) ?? null,
          code_uses: lines?.code_uses ?? 0,
          discount_amount: lines?.discount_amount ?? 0n,
          requests_requested: asked?.requested ?? 0,
          requests_approved: asked?.approved ?? 0,
          requests_rejected: asked?.rejected ?? 0,
        };
      })
      .sort(
        (a, b) =>
          b.code_uses - a.code_uses ||
          Number(a.discount_amount < b.discount_amount) -
            Number(a.discount_amount > b.discount_amount) ||
          (a.employee?.id ?? '').localeCompare(b.employee?.id ?? ''),
      );

    return {
      summary: metricsOf(g),
      breakdowns: [
        ReportTables.breakdown(
          'by_code',
          BY_CODE_COLUMNS,
          codes.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown('by_barber', BY_BARBER_COLUMNS, barbers),
        ReportTables.breakdown(
          'refunds_by_method',
          REFUNDS_BY_METHOD_COLUMNS,
          methods.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'adjustments_by_type',
          ADJUSTMENTS_BY_TYPE_COLUMNS,
          g.adjustmentTypes.map(([type, adjustmentsCount]) => ({
            type,
            adjustments_count: adjustmentsCount,
          })),
        ),
      ],
      detail: await this.detail(ctx, f),
      flags: [],
      notes: [],
    };
  }

  private async detail(ctx: ReportContext<DiscountsRefundsQuery>, f: DiscountsFilter) {
    const spec =
      ctx.query.detail === 'refunds'
        ? this.repository.refundsTable(f, REFUNDS_COLUMNS)
        : ctx.query.detail === 'requests'
          ? this.repository.requestsTable(f, REQUESTS_COLUMNS)
          : ctx.query.detail === 'adjustments'
            ? this.repository.adjustmentsTable(f, ADJUSTMENTS_COLUMNS)
            : null;
    if (spec === null) return null;
    return ReportTables.page(ctx.db, spec, {
      sort: ctx.query.sort,
      cursor: ctx.query.cursor,
      limit: ctx.query.limit,
    });
  }

  private definition(): ReportDefinition<DiscountsRefundsQuery> {
    return {
      key: 'discounts_refunds',
      number: 4,
      code: 'report_discounts_refunds.view',
      level: 'branch',
      monthly: false,
      compare: true,
      filters: ['discount_code_id', 'employee_id'],
      details: ['refunds', 'requests', 'adjustments'],
      defaultDetail: null,
      querySchema: discountsRefundsQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: async (ctx) => metricsOf(await this.gather(ctx.db, filterOf(ctx))),
    };
  }
}
