import { Injectable } from '@nestjs/common';
import { type BusinessDate, type Mmk, listMonths, monthBounds, sumMoney } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  MonthRevenueFigures,
  RevenueFigures,
  SalesRevenueReads,
} from '../../finance/index.js';
import { CurrentCompany } from '../../people/index.js';
import {
  type GroupLabel,
  type LineFilter,
  type RevenueGroup,
  type SaleExtras,
  SALE_LEVEL_GROUPS,
  SalesRevenueBreakdownRepository,
  isLineFiltered,
} from '../repositories/sales-revenue-breakdown.repository.js';
import {
  type RevenueRow,
  type ScopeFilter,
  SalesRevenueRepository,
} from '../repositories/sales-revenue.repository.js';

// `SalesRevenue` — the one sum of sales (add-pnl design D2 · tasks 2.3 – 2.4 · P7-RULE-17 · P8-RULE-14 · ADR-015
// item 3). The P&L and report ① (add-reports-sales) take every sales figure from `figures` and `byMonth`; a second
// way to sum sales is a defect. Revenue is the active lines of FINISHED sales net of discount (`line_total_amount`,
// the commission base of P5-RULE-02) by type, plus the service charge, minus the kind 1 refunds on the refund's own
// business date. Tax is returned but is in no revenue member; kind 2 returns are in none. It uses no `EffectiveSale`:
// revenue is not split by method, collector or performer, and an adjustment never changes an amount (P4-RULE-15).
// `finance` declares the port `SalesRevenueReads`; `SalesModule.onModuleInit` registers this class.

const ZERO = 0n as Mmk;

function figuresOf(row: RevenueRow | undefined): RevenueFigures {
  const services = (row?.services ?? 0n) as Mmk;
  const products = (row?.products ?? 0n) as Mmk;
  const transport = (row?.transport ?? 0n) as Mmk;
  const serviceCharge = (row?.service_charge ?? 0n) as Mmk;
  const refunds = (row === undefined ? ZERO : -row.refunds) as Mmk;
  return {
    services_amount: services,
    products_amount: products,
    transport_amount: transport,
    service_charge_amount: serviceCharge,
    tax_amount: (row?.tax ?? 0n) as Mmk,
    refunds_amount: refunds,
    sales_net_amount: sumMoney([services, products, transport, serviceCharge, refunds]),
    finished_sales_count: row?.finished_sales ?? 0,
  };
}

/** One row of `SalesRevenue.breakdown` (add-reports-sales design D7). Amounts are whole kyats, refunds ≤ 0. */
export interface RevenueBreakdownRow {
  /** The group key (`YYYY-MM-DD` of a day or a week's Monday, `YYYY-MM`, an id); null on the total row. */
  readonly key: string | null;
  readonly label: GroupLabel | null;
  readonly services_amount: Mmk;
  readonly products_amount: Mmk;
  readonly transport_amount: Mmk;
  /** Null under a line filter (owner RS-M2 = A) and in a line-level grouping: a charge belongs to the sale. */
  readonly service_charge_amount: Mmk | null;
  readonly tax_amount: Mmk | null;
  readonly discount_amount: Mmk;
  readonly refunds_amount: Mmk;
  readonly net_sales_amount: Mmk;
  /** SERVICE lines net of the refunds of SERVICE lines — what the average per visit divides (owner RS-M1 = A). */
  readonly service_net_amount: Mmk | null;
  readonly finished_sales_count: number;
  readonly service_visits_count: number;
}

export interface RevenueBreakdown {
  readonly rows: readonly RevenueBreakdownRow[];
  readonly total: RevenueBreakdownRow;
}

export interface RevenueBreakdownInput {
  readonly scope: ReadScope;
  readonly from: BusinessDate;
  readonly to: BusinessDate;
  readonly group_by: RevenueGroup;
  readonly lines?: LineFilter | undefined;
}

@Injectable()
export class SalesRevenue implements SalesRevenueReads {
  constructor(
    private readonly repository: SalesRevenueRepository,
    private readonly breakdowns: SalesRevenueBreakdownRepository,
    private readonly company: CurrentCompany,
  ) {}

  private async filter(db: Tx, scope: ReadScope): Promise<ScopeFilter> {
    return scope === 'all'
      ? { branchIds: 'all', companyId: await this.company.id(db) }
      : { branchIds: scope, companyId: '' };
  }

  /** The figures of any two business dates, both included (report ①); the P&L passes whole months. */
  async figures(
    db: Tx,
    input: { scope: ReadScope; from: BusinessDate; to: BusinessDate },
  ): Promise<RevenueFigures> {
    const rows = await this.repository.rows(
      db,
      await this.filter(db, input.scope),
      { from: input.from, to: input.to },
      false,
    );
    return figuresOf(rows[0]);
  }

  /** One entry per month from `from_month` to `to_month`, ascending, zeros for a month with no data. */
  async byMonth(
    db: Tx,
    input: { scope: ReadScope; from_month: string; to_month: string },
  ): Promise<readonly MonthRevenueFigures[]> {
    const months = listMonths(input.from_month, input.to_month);
    if (months.length === 0) return [];
    const rows = await this.repository.rows(
      db,
      await this.filter(db, input.scope),
      {
        from: monthBounds(`${input.from_month}-01`).first,
        to: monthBounds(`${input.to_month}-01`).last,
      },
      true,
    );
    return months.map((month) => ({
      month,
      ...figuresOf(rows.find((row) => row.month === month)),
    }));
  }

  /** The scope as the statements take it (report ① builds its detail and flag statements on it). */
  scopeFilter(db: Tx, scope: ReadScope): Promise<ScopeFilter> {
    return this.filter(db, scope);
  }

  /** The discount, the visit count and the refunded service lines of the sales `figures` reads (design D7). */
  async extras(
    db: Tx,
    input: { scope: ReadScope; from: BusinessDate; to: BusinessDate },
  ): Promise<SaleExtras> {
    return this.breakdowns.extras(db, await this.filter(db, input.scope), {
      from: input.from,
      to: input.to,
    });
  }

  /**
   * The same sums as `figures`, grouped (`group_by` day, week, month, branch, category, service, product) or, with
   * `none`, as one total row — from the same predicates and fragments, so the totals of a grouping equal `figures`
   * (add-pnl D2; add-reports-sales D7, risk R1). A line filter narrows the line members to the matching lines and
   * their refund items and returns no service charge or tax (owner RS-M2 = A). A fixed number of statements.
   */
  async breakdown(db: Tx, input: RevenueBreakdownInput): Promise<RevenueBreakdown> {
    const scope = await this.filter(db, input.scope);
    const range = { from: input.from, to: input.to };
    const group = input.group_by;
    const filtered = isLineFiltered(input.lines);
    const saleLevel = SALE_LEVEL_GROUPS.includes(group);
    const sums = saleLevel && !filtered;
    const lines = await this.breakdowns.lines(db, scope, range, group, input.lines);
    const sales = sums ? await this.breakdowns.sales(db, scope, range, group) : [];
    const refunds = await this.breakdowns.refunds(db, scope, range, group, input.lines);
    const serviceRefunds = saleLevel
      ? await this.breakdowns.serviceRefunds(db, scope, range, group, input.lines)
      : [];

    const keys = new Set<string>();
    for (const row of [...lines, ...sales, ...refunds])
      if (!row.is_total && row.key !== null) keys.add(row.key);
    const labelled = ['branch', 'category', 'service', 'product'].includes(group);
    const labels = new Map(
      (labelled ? await this.breakdowns.labels(db, group, [...keys]) : []).map((label) => [
        label.id,
        label,
      ]),
    );

    const build = (key: string | null): RevenueBreakdownRow => {
      const total = key === null;
      const pick = <T extends { key: string | null; is_total: boolean }>(rows: readonly T[]) =>
        rows.find((row) => (total ? row.is_total : !row.is_total && row.key === key));
      const l = pick(lines);
      const s = pick(sales);
      const refunded = pick(refunds)?.amount ?? 0n;
      const services = (l?.services ?? 0n) as Mmk;
      const products = (l?.products ?? 0n) as Mmk;
      const transport = (l?.transport ?? 0n) as Mmk;
      const charge = sums ? ((s?.service_charge ?? 0n) as Mmk) : null;
      const tax = sums ? ((s?.tax ?? 0n) as Mmk) : null;
      const refundsAmount = -refunded as Mmk;
      return {
        key,
        label: key === null ? null : (labels.get(key) ?? null),
        services_amount: services,
        products_amount: products,
        transport_amount: transport,
        service_charge_amount: charge,
        tax_amount: tax,
        discount_amount: (sums ? (s?.discount ?? 0n) : (l?.discount ?? 0n)) as Mmk,
        refunds_amount: refundsAmount,
        net_sales_amount: sumMoney([services, products, transport, charge ?? ZERO, refundsAmount]),
        service_net_amount: saleLevel
          ? ((services - (pick(serviceRefunds)?.amount ?? 0n)) as Mmk)
          : null,
        finished_sales_count: Number((sums ? s?.sales : l?.sales) ?? 0n),
        service_visits_count: Number((sums ? s?.visits : l?.visits) ?? 0n),
      };
    };

    const rows = [...keys].map(build).sort(orderRows(group));
    return { rows, total: build(null) };
  }
}

/** Time groupings by their key; the others by net sales, largest first, then name and key. */
function orderRows(group: RevenueGroup) {
  const byKey = (a: RevenueBreakdownRow, b: RevenueBreakdownRow): number =>
    (a.key ?? '').localeCompare(b.key ?? '');
  if (group === 'day' || group === 'week' || group === 'month') return byKey;
  return (a: RevenueBreakdownRow, b: RevenueBreakdownRow): number => {
    if (a.net_sales_amount !== b.net_sales_amount)
      return a.net_sales_amount < b.net_sales_amount ? 1 : -1;
    return (a.label?.name_mm ?? '').localeCompare(b.label?.name_mm ?? '') || byKey(a, b);
  };
}
