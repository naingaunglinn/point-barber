import { Injectable } from '@nestjs/common';
import {
  type Metric,
  type Mmk,
  type ReportColumn,
  type ReportTable,
  type SalesReportQuery,
  divideMoneyHalfUp,
  moneyToWire,
  subtractMoney,
  salesReportQuerySchema,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportFlag,
  type ReportRegistry,
  type ReportScopeValue,
  ReportTables,
} from '../../platform/index.js';
import {
  type LineFilter,
  type RevenueGroup,
  isLineFiltered,
} from '../repositories/sales-revenue-breakdown.repository.js';
import { SALE_FLAG_CODES, SalesReportRepository } from '../repositories/sales-report.repository.js';
import {
  type RevenueBreakdown,
  type RevenueBreakdownRow,
  SalesRevenue,
} from '../revenue/sales-revenue.js';

// Report ① Sales summary (add-reports-sales part B · design D6 · D7 · P8.RPT.02 · P8-RULE-15 ① · D-KPI-01 / 02 ·
// owner F6 · RS-M1 = A · RS-M2 = A): registered at module start by `sales` on the shell of `platform/reports`. Every
// sales figure comes from `SalesRevenue` (add-pnl D2: one way to sum sales, risk R1) — `figures` for the summary,
// `breakdown` for the tables — plus one statement for the discount, the visits and the refunded service lines.
// No customer name or phone appears; a sale shows only `identified` (AD-PERM-05 · owner C1).

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.sales.${key}`,
});

/** The first column of `by_<group_by>` and what its cell holds. */
const KEY_COLUMN: Record<Exclude<RevenueGroup, 'none'>, ReportColumn> = {
  day: column('business_date', 'date'),
  week: column('week_start', 'date'),
  month: column('month', 'string'),
  branch: column('branch', 'branch'),
  category: column('category', 'string'),
  service: column('service', 'string'),
  product: column('product', 'string'),
};
const SALE_LEVEL: readonly string[] = ['day', 'week', 'month', 'branch'];

const SALE_LEVEL_COLUMNS = [
  column('services_amount', 'money'),
  column('products_amount', 'money'),
  column('transport_amount', 'money'),
  column('service_charge_amount', 'money'),
  column('tax_amount', 'money'),
  column('discount_amount', 'money'),
  column('refunds_amount', 'money'),
  column('net_sales_amount', 'money'),
  column('finished_sales_count', 'count'),
  column('service_visits_count', 'count'),
];
const LINE_LEVEL_COLUMNS = [
  column('services_amount', 'money'),
  column('products_amount', 'money'),
  column('transport_amount', 'money'),
  column('discount_amount', 'money'),
  column('refunds_amount', 'money'),
  column('net_sales_amount', 'money'),
  column('finished_sales_count', 'count'),
];

const SALES_COLUMNS = [
  column('receipt_number', 'string'),
  column('business_date', 'date'),
  column('branch', 'branch'),
  column('kind', 'string'),
  column('performers', 'employee'),
  column('identified', 'boolean'),
  column('discount', 'money'),
  column('service_charge', 'money'),
  column('tax', 'money'),
  column('total', 'money'),
  column('refunded', 'money'),
  column('flags', 'string'),
];

/** What `summary` and `breakdown` take (design Interfaces: `{ scope, from, to }`), plus the line filters. */
export interface SalesReportInput {
  readonly scope: Pick<ReportScopeValue, 'level' | 'branch_ids'>;
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly lines?: LineFilter | undefined;
}

const wire = (amount: Mmk | null): number | null => (amount === null ? null : moneyToWire(amount));

const readScopeOf = (scope: SalesReportInput['scope']): ReadScope =>
  scope.level === 'company' ? 'all' : scope.branch_ids;

const inputOf = (ctx: ReportContext<SalesReportQuery>): SalesReportInput => ({
  scope: ctx.scope,
  from: ctx.period.from,
  to: ctx.period.to,
  lines: {
    categoryIds: ctx.query.category_id,
    serviceIds: ctx.query.service_id,
    productIds: ctx.query.product_id,
    lineTypes: ctx.query.line_type,
  },
});

function metrics(figures: {
  net: Mmk;
  services: Mmk;
  products: Mmk;
  transport: Mmk;
  charge: Mmk | null;
  tax: Mmk | null;
  discount: Mmk;
  refunds: Mmk;
  sales: number;
  visits: bigint;
  serviceNet: Mmk;
}): Metric[] {
  const money = (key: string, value: Mmk | null): Metric => ({
    key,
    value: wire(value),
    unit: 'money',
    comparison: null,
  });
  // owner RS-M1 = A: the average per visit is rounded half-up to the whole kyat; null without a visit.
  const average = divideMoneyHalfUp(figures.serviceNet, figures.visits);
  return [
    money('net_sales_amount', figures.net),
    money('services_amount', figures.services),
    money('products_amount', figures.products),
    money('transport_amount', figures.transport),
    money('service_charge_amount', figures.charge),
    money('tax_amount', figures.tax),
    money('discount_amount', figures.discount),
    money('refunds_amount', figures.refunds),
    { key: 'finished_sales_count', value: figures.sales, unit: 'count', comparison: null },
    {
      key: 'service_visits_count',
      value: Number(figures.visits),
      unit: 'count',
      comparison: null,
    },
    money('avg_per_visit_amount', average),
  ];
}

@Injectable()
export class SalesReport {
  constructor(
    private readonly revenue: SalesRevenue,
    private readonly repository: SalesReportRepository,
  ) {}

  /** Registers ① on the report shell (called by `SalesModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  /**
   * The summary metrics of the branches and dates — what ① shows, and what `add-dashboards` (#65) reads for its
   * revenue, visit and average tiles. Without a line filter: `SalesRevenue.figures` plus one extras statement; with
   * one: the total row of `SalesRevenue.breakdown` (service charge and tax null — owner RS-M2 = A).
   */
  async summary(db: Tx, input: SalesReportInput): Promise<Metric[]> {
    const scope = readScopeOf(input.scope);
    const range = { from: input.from, to: input.to };
    if (isLineFiltered(input.lines)) {
      const { total } = await this.revenue.breakdown(db, {
        scope,
        ...range,
        group_by: 'none',
        lines: input.lines,
      });
      return metrics({
        net: total.net_sales_amount,
        services: total.services_amount,
        products: total.products_amount,
        transport: total.transport_amount,
        charge: null,
        tax: null,
        discount: total.discount_amount,
        refunds: total.refunds_amount,
        sales: total.finished_sales_count,
        visits: BigInt(total.service_visits_count),
        serviceNet: total.service_net_amount ?? (0n as Mmk),
      });
    }
    const figures = await this.revenue.figures(db, { scope, ...range });
    const extras = await this.revenue.extras(db, { scope, ...range });
    return metrics({
      net: figures.sales_net_amount,
      services: figures.services_amount,
      products: figures.products_amount,
      transport: figures.transport_amount,
      charge: figures.service_charge_amount,
      tax: figures.tax_amount,
      discount: extras.discount as Mmk,
      refunds: figures.refunds_amount,
      sales: figures.finished_sales_count,
      visits: extras.visits,
      serviceNet: subtractMoney(figures.services_amount, extras.service_refunds as Mmk),
    });
  }

  private breakdownTable(
    group: Exclude<RevenueGroup, 'none'>,
    result: RevenueBreakdown,
  ): ReportTable {
    const saleLevel = SALE_LEVEL.includes(group);
    const keyColumn = KEY_COLUMN[group];
    const members = saleLevel ? SALE_LEVEL_COLUMNS : LINE_LEVEL_COLUMNS;
    const shape = (row: RevenueBreakdownRow): Record<string, unknown> => ({
      services_amount: wire(row.services_amount),
      products_amount: wire(row.products_amount),
      transport_amount: wire(row.transport_amount),
      ...(saleLevel
        ? {
            service_charge_amount: wire(row.service_charge_amount),
            tax_amount: wire(row.tax_amount),
          }
        : {}),
      discount_amount: wire(row.discount_amount),
      refunds_amount: wire(row.refunds_amount),
      net_sales_amount: wire(row.net_sales_amount),
      finished_sales_count: row.finished_sales_count,
      ...(saleLevel ? { service_visits_count: row.service_visits_count } : {}),
    });
    const keyed = (row: RevenueBreakdownRow): Record<string, unknown> => ({
      [keyColumn.key]: row.label ?? row.key,
      ...shape(row),
    });
    return ReportTables.breakdown(
      `by_${group}`,
      [keyColumn, ...members],
      result.rows.map(keyed),
      shape(result.total),
    );
  }

  private async flags(ctx: ReportContext<SalesReportQuery>): Promise<ReportFlag[]> {
    const input = inputOf(ctx);
    const counts = await this.repository.flagCounts(
      ctx.db,
      await this.revenue.scopeFilter(ctx.db, readScopeOf(input.scope)),
      { from: input.from, to: input.to },
      input.lines,
    );
    return SALE_FLAG_CODES.map((code) => ({ code, count: Number(counts[code]) }));
  }

  private async detail(ctx: ReportContext<SalesReportQuery>): Promise<ReportTable> {
    const input = inputOf(ctx);
    const scope = await this.revenue.scopeFilter(ctx.db, readScopeOf(input.scope));
    return ReportTables.page(
      ctx.db,
      {
        key: 'sales',
        columns: SALES_COLUMNS,
        ...this.repository.salesTable(scope, { from: input.from, to: input.to }, input.lines),
      },
      ctx.query,
    );
  }

  private async run(ctx: ReportContext<SalesReportQuery>): Promise<ReportBody> {
    const input = inputOf(ctx);
    const group = ctx.query.group_by ?? 'day';
    const breakdown = await this.revenue.breakdown(ctx.db, {
      scope: readScopeOf(input.scope),
      from: input.from,
      to: input.to,
      group_by: group,
      lines: input.lines,
    });
    return {
      summary: await this.summary(ctx.db, input),
      breakdowns: [this.breakdownTable(group, breakdown)],
      detail: ctx.query.detail === 'sales' ? await this.detail(ctx) : null,
      flags: await this.flags(ctx),
      notes: [],
    };
  }

  private definition(): ReportDefinition<SalesReportQuery> {
    return {
      key: 'sales',
      number: 1,
      code: 'report_sales.view',
      level: 'branch',
      monthly: false,
      compare: true,
      filters: ['category_id', 'service_id', 'product_id', 'line_type', 'group_by'],
      details: ['sales'],
      defaultDetail: null,
      querySchema: salesReportQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: (ctx) => this.summary(ctx.db, inputOf(ctx)),
    };
  }
}
