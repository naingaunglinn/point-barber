import { Injectable } from '@nestjs/common';
import type { BusinessDate, Mmk } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The three ports of the P&L (add-pnl design D1 · task 1.9 · ADR-001 rule 1 · CG-ARCH-04): what `finance` reads
// from `sales` (revenue), `cash-closing` (open days, outstanding cash) and `payroll` (finalized runs) without
// importing them — each of those modules imports `finance` (or is imported by a module that does), so a direct
// import would close a cycle. They are declared here and implemented by the other module, which registers its
// class in its own `onModuleInit`, as `CashOutDatesRegistry` is for `cash-closing`.
//
// A port with no implementation: `SalesRevenueReads` and `CashClosingPnlReads` throw on first use (a P&L without
// its sales or its closings would be a wrong answer, never a quiet zero); `PayrollCoverage` answers `false`
// (design D1: "payroll is not built yet" is a note, not an error).

/** The sales members of one range (P7-RULE-17 · design D2). Whole kyats; `refunds_amount` ≤ 0. */
export interface RevenueFigures {
  readonly services_amount: Mmk;
  readonly products_amount: Mmk;
  readonly transport_amount: Mmk;
  readonly service_charge_amount: Mmk;
  /** Shown by report ①; added to no revenue member and to no expense (D-PAY-08). */
  readonly tax_amount: Mmk;
  readonly refunds_amount: Mmk;
  /** The first four plus `refunds_amount`. */
  readonly sales_net_amount: Mmk;
  readonly finished_sales_count: number;
}

/** One month of `byMonth`; `month` is `YYYY-MM`. */
export interface MonthRevenueFigures extends RevenueFigures {
  readonly month: string;
}

/** What `sales` implements as `SalesRevenue` (design D2): the one sum of sales, shared with report ①. */
export interface SalesRevenueReads {
  /** Any two business dates, both included; scope `'all'` = every branch of the company. */
  figures(
    db: Tx,
    input: { scope: ReadScope; from: BusinessDate; to: BusinessDate },
  ): Promise<RevenueFigures>;
  /** 1 – 12 whole months, ascending, a month with no sale listed with zeros. */
  byMonth(
    db: Tx,
    input: { scope: ReadScope; from_month: string; to_month: string },
  ): Promise<readonly MonthRevenueFigures[]>;
}

/** What `cash-closing` implements (design D1 · D6): the two completeness reads that need its tables. */
export interface CashClosingPnlReads {
  /** (branch, date) pairs of `DailyClosings.openDays` between `from` and `to` for the branches of the scope. */
  openDayCount(
    db: Tx,
    input: { scope: ReadScope; from: BusinessDate; to: BusinessDate },
  ): Promise<number>;
  /** Report ⑤'s outstanding MUST_RETURN cash as of `to` (owner PN1 = A · proposal reading 31). */
  outstandingMustReturn(
    db: Tx,
    input: { scope: ReadScope; from: BusinessDate; to: BusinessDate },
  ): Promise<Mmk>;
}

/** What `payroll` implements (design D1 · D6 · reading 16 / 30): is every date of the month inside a run of status 3 / 4 / 5. */
export interface PayrollCoverage {
  monthCovered(db: Tx, input: { first: BusinessDate; last: BusinessDate }): Promise<boolean>;
}

/** Where `sales` registers `SalesRevenue` at start-up. */
@Injectable()
export class SalesRevenueRegistry {
  private port: SalesRevenueReads | undefined;

  use(port: SalesRevenueReads): void {
    this.port = port;
  }

  get reads(): SalesRevenueReads {
    if (this.port === undefined) {
      throw new Error('No SalesRevenueReads registered (SalesModule not loaded)');
    }
    return this.port;
  }
}

/** Where `cash-closing` registers its P&L reads at start-up. */
@Injectable()
export class CashClosingPnlRegistry {
  private port: CashClosingPnlReads | undefined;

  use(port: CashClosingPnlReads): void {
    this.port = port;
  }

  get reads(): CashClosingPnlReads {
    if (this.port === undefined) {
      throw new Error('No CashClosingPnlReads registered (CashClosingModule not loaded)');
    }
    return this.port;
  }
}

/** Where `payroll` registers its adapter at start-up; with none registered no month is covered (D1). */
@Injectable()
export class PayrollCoverageRegistry {
  private port: PayrollCoverage | undefined;

  use(port: PayrollCoverage): void {
    this.port = port;
  }

  get coverage(): PayrollCoverage {
    return this.port ?? { monthCovered: () => Promise.resolve(false) };
  }
}
