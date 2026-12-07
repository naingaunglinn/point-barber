import { Injectable } from '@nestjs/common';
import {
  type Metric,
  type Mmk,
  type PaymentsReportQuery,
  type ReportColumn,
  moneyToWire,
  paymentsReportQuerySchema,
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
  type PaymentTotalsRow,
  type PaymentsFilter,
  PaymentsReportRepository,
} from '../repositories/payments-report.repository.js';

// Report ③ Payments & KBZPay (add-reports-sales part C · design D8 · D9 · P8.RPT.04 · P8-RULE-15 ③ · D-PAY-01 / 02 ·
// D-VIS-06 · P4-RULE-15 · owner E3 · readings 8, 9): registered at module start by `sales` on the shell of
// `platform/reports`. The money collected on the period's FINISHED sales by the EFFECTIVE method and collector,
// the KBZPay verification state, the verifications made after the day was closed, and the overpayment returns
// (kind 2, on their own date). No customer name or phone appears (AD-PERM-05 · owner C1).

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.payments.${key}`,
});

const BY_METHOD_COLUMNS = [
  column('method', 'string'),
  column('payments_count', 'count'),
  column('amount', 'money'),
];
const BY_COLLECTOR_COLUMNS = [
  column('collector', 'employee'),
  column('payments_count', 'count'),
  column('amount', 'money'),
];
const DETAIL_COLUMNS = [
  column('receipt_number', 'string'),
  column('received_at', 'datetime'),
  column('effective_method', 'string'),
  column('amount', 'money'),
  column('reference', 'string'),
  column('collected_by', 'employee'),
  column('performer', 'employee'),
  column('verified_at', 'datetime'),
  column('verified_by', 'employee'),
  column('after_close', 'boolean'),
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

function metricsOf(t: PaymentTotalsRow, overpayment: bigint): Metric[] {
  return [
    money('collected_amount', t.collected),
    money('cash_amount', t.cash),
    money('noncash_amount', t.noncash),
    money('verified_amount', t.verified_amount),
    count('verified_count', t.verified_count),
    money('unverified_amount', t.unverified_amount),
    count('unverified_count', t.unverified_count),
    count('verified_after_close_count', t.after_close_count),
    money('overpayment_returns_amount', overpayment),
    count('collected_by_other_count', t.by_other_count),
  ];
}

function filterOf(ctx: ReportContext<PaymentsReportQuery>): PaymentsFilter {
  return {
    branchIds: ctx.scope.branch_ids,
    from: ctx.period.from,
    to: ctx.period.to,
    methodIds: ctx.query.payment_method_id,
    collectorIds: ctx.query.collected_by_employee_id,
    verified: ctx.query.verified,
  };
}

@Injectable()
export class PaymentsReport {
  constructor(private readonly repository: PaymentsReportRepository) {}

  /** Registers ③ on the report shell (called by `SalesModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  private async summaryFor(db: Tx, f: PaymentsFilter): Promise<Metric[]> {
    // One statement after the other: the report's snapshot is a single connection.
    const totals = await this.repository.totals(db, f);
    return metricsOf(totals, await this.repository.overpaymentReturns(db, f));
  }

  private async run(ctx: ReportContext<PaymentsReportQuery>): Promise<ReportBody> {
    const f = filterOf(ctx);
    const summary = await this.summaryFor(ctx.db, f);
    const methods = await this.repository.byMethod(ctx.db, f);
    const collectors = await this.repository.byCollector(ctx.db, f);
    const detail =
      ctx.query.detail === 'payments'
        ? await ReportTables.page(ctx.db, this.repository.detailSpec(f, DETAIL_COLUMNS), {
            sort: ctx.query.sort,
            cursor: ctx.query.cursor,
            limit: ctx.query.limit,
          })
        : null;
    return {
      summary,
      breakdowns: [
        ReportTables.breakdown(
          'by_method',
          BY_METHOD_COLUMNS,
          methods.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'by_collector',
          BY_COLLECTOR_COLUMNS,
          collectors.map((row) => ({ ...row })),
        ),
      ],
      detail,
      flags: [],
      notes: [],
    };
  }

  private definition(): ReportDefinition<PaymentsReportQuery> {
    return {
      key: 'payments',
      number: 3,
      code: 'report_payments.view',
      level: 'branch',
      monthly: false,
      compare: true,
      filters: ['payment_method_id', 'verified', 'collected_by_employee_id'],
      details: ['payments'],
      defaultDetail: null,
      querySchema: paymentsReportQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: (ctx) => this.summaryFor(ctx.db, filterOf(ctx)),
    };
  }
}
