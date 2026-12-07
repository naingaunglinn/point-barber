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

@Injectable()
export class SalesRevenue implements SalesRevenueReads {
  constructor(
    private readonly repository: SalesRevenueRepository,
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
}
