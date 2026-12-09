import { Injectable } from '@nestjs/common';
import {
  type CommissionPayrollQuery,
  ErrorCode,
  type Metric,
  type Mmk,
  REPORT_PAGE_LIMIT_DEFAULT,
  REPORT_PAGE_LIMIT_MAX,
  type ReportColumn,
  type ReportTable,
  commissionPayrollQuerySchema,
  moneyToWire,
  sumMoney,
} from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  ReportTables,
  type ReportRegistry,
} from '../../platform/index.js';
import { receivablesBalanceAsOf, receivablesTable } from '../repositories/receivable-as-of.js';
import {
  type CommissionRow,
  CommissionPayrollReportRepository,
} from '../repositories/commission-payroll-report.repository.js';
import { type MonthRow, tierReached } from './month-row.js';
import { ProvisionalCommission } from './provisional-commission.js';

// Report ⑦ Commission & payroll (add-reports-operations part E · design D3 · P8.RPT.08 · P8-RULE-15 ⑦ · D-COM-01 – 04 ·
// D-PAYR-06 / 08 · P5-RULE-05 / 09 · OP3 ★ · owner OP-M1 – OP-M4 = A): registered at module start by `payroll` on the
// shell of `platform/reports`, private — company scope only (`PrivateScope`), the only report with commission or
// pay figures. A final month is a month with a run in status FINALIZED / PUBLISHED / PAID (by the month of the run's
// `period_end`): engine figures for commission, entry figures for pay. The summary sums final months only.

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.commission_payroll.${key}`,
});

const RECEIVABLE_COLUMNS = [
  column('employee', 'employee'),
  column('kind', 'count'),
  column('issued_at', 'datetime'),
  column('principal', 'money'),
  column('repaid', 'money'),
  column('balance', 'money'),
];

const MONTH_COLUMNS = [
  column('month', 'string'),
  column('employee', 'employee'),
  column('run_status', 'count'),
  column('provisional', 'boolean'),
  column('commissionable', 'money'),
  column('tier_reached', 'count'),
  column('commission', 'money'),
  column('reversal', 'money'),
  column('basic', 'money'),
  column('gross', 'money'),
  column('deduction', 'money'),
  column('net', 'money'),
  column('paid_at', 'datetime'),
];

const ZERO = 0n as Mmk;
const metric = (key: string, value: number | null): Metric => ({
  key,
  value,
  unit: 'money',
  comparison: null,
});
const wire = (values: readonly (Mmk | null)[]): number =>
  moneyToWire(sumMoney(values.map((value) => value ?? ZERO)));

const invalid = (field: string): ProblemException =>
  new ProblemException(ErrorCode.VALIDATION, 400, { errors: [{ field, code: 'invalid_value' }] });

@Injectable()
export class CommissionPayrollReport {
  constructor(
    private readonly repository: CommissionPayrollReportRepository,
    private readonly provisional: ProvisionalCommission,
  ) {}

  /** Registers ⑦ on the report shell (called by `PayrollModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  private definition(): ReportDefinition<CommissionPayrollQuery> {
    return {
      key: 'commission_payroll',
      number: 7,
      code: 'report_commission_payroll.view',
      level: 'private',
      monthly: true,
      compare: false,
      defaultPreset: 'this_month',
      filters: ['employee_id'],
      details: ['by_employee_month', 'receivables'],
      defaultDetail: 'by_employee_month',
      querySchema: commissionPayrollQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: async (ctx) =>
        this.metrics((await this.monthRows(ctx)).rows, ctx.query, await this.balance(ctx)),
    };
  }

  /** The rows of every month of the period, newest month first, then employee name, then ids. */
  private async monthRows(
    ctx: ReportContext<CommissionPayrollQuery>,
  ): Promise<{ rows: MonthRow[]; provisionalMonths: number }> {
    const { db, query, period } = ctx;
    const branches = query.branch_id;
    const entries = await this.repository.finalEntries(db, {
      from: period.from,
      to: period.to,
      employeeIds: query.employee_id,
    });
    const commission = await this.repository.commission(
      db,
      [...new Set(entries.map((entry) => entry.run_id))],
      query.employee_id,
      branches,
    );
    const figures = new Map<string, CommissionRow>(
      commission.map((row) => [`${row.run_id}|${row.employee_id}`, row]),
    );
    const allocated = new Map(
      (branches === undefined || branches.length === 0
        ? []
        : await this.repository.allocations(
            db,
            entries.map((entry) => entry.entry_id),
            branches,
          )
      ).map((row) => [row.entry_id, row.gross as Mmk]),
    );
    const split = branches !== undefined && branches.length > 0;
    const final = await this.repository.finalMonths(db, { from: period.from, to: period.to });
    const open = ctx.months.filter((month) => !final.has(month));
    const provisional = await this.provisional.rows(db, {
      months: open,
      employeeIds: query.employee_id,
      branchIds: branches,
    });
    const rows = entries.map((entry): MonthRow => {
      const figure = figures.get(`${entry.run_id}|${entry.employee.id}`);
      return {
        month: entry.month,
        run_id: entry.run_id,
        run_status: entry.run_status,
        provisional: false,
        employee: entry.employee,
        commissionable: ((split ? figure?.earn_base : figure?.commissionable) ?? ZERO) as Mmk,
        tier_reached: tierReached(figure?.breakdowns ?? []),
        commission: (figure?.commission ?? ZERO) as Mmk,
        reversal: (figure?.reversal ?? ZERO) as Mmk,
        basic: split ? null : (entry.basic as Mmk),
        gross: split ? (allocated.get(entry.entry_id) ?? ZERO) : (entry.gross as Mmk),
        deduction: split ? null : (entry.deduction as Mmk),
        net: split ? null : (entry.net as Mmk),
        paid_at: entry.paid_at,
      };
    });
    const sorted = [...rows, ...provisional].sort(
      (a, b) =>
        (a.month < b.month ? 1 : a.month > b.month ? -1 : 0) ||
        (a.employee.name_mm < b.employee.name_mm
          ? -1
          : a.employee.name_mm > b.employee.name_mm
            ? 1
            : 0) ||
        (a.employee.id < b.employee.id ? -1 : a.employee.id > b.employee.id ? 1 : 0) ||
        (a.run_id ?? '').localeCompare(b.run_id ?? ''),
    );
    return { rows: sorted, provisionalMonths: open.length };
  }

  /** The summary members of the final rows only (owner OP-M1 = A); pay members stay null under a branch filter. */
  private metrics(
    rows: readonly MonthRow[],
    query: CommissionPayrollQuery,
    balance: number,
  ): Metric[] {
    const final = rows.filter((row) => !row.provisional);
    const split = query.branch_id !== undefined && query.branch_id.length > 0;
    return [
      metric('commissionable_amount', wire(final.map((row) => row.commissionable))),
      metric('commission_amount', wire(final.map((row) => row.commission))),
      metric('reversal_amount', wire(final.map((row) => row.reversal))),
      metric('gross_amount', wire(final.map((row) => row.gross))),
      metric('deduction_amount', split ? null : wire(final.map((row) => row.deduction))),
      metric('net_amount', split ? null : wire(final.map((row) => row.net))),
      metric('receivables_balance_amount', balance),
    ];
  }

  /** The as-of date of the receivables: the end of the period, never after today (owner OP-M4 = A). */
  private asOf(ctx: ReportContext<CommissionPayrollQuery>): string {
    return ctx.period.to < ctx.today ? ctx.period.to : ctx.today;
  }

  private async balance(ctx: ReportContext<CommissionPayrollQuery>): Promise<number> {
    return moneyToWire(
      (await receivablesBalanceAsOf(ctx.db, this.asOf(ctx), ctx.query.employee_id)) as Mmk,
    );
  }

  private async run(ctx: ReportContext<CommissionPayrollQuery>): Promise<ReportBody> {
    const { rows, provisionalMonths } = await this.monthRows(ctx);
    return {
      summary: this.metrics(rows, ctx.query, await this.balance(ctx)),
      breakdowns: [],
      detail:
        ctx.query.detail === 'receivables'
          ? await ReportTables.page(
              ctx.db,
              receivablesTable(this.asOf(ctx), ctx.query.employee_id, RECEIVABLE_COLUMNS),
              {
                cursor: ctx.query.cursor,
                limit: ctx.query.limit,
              },
            )
          : this.byEmployeeMonth(rows, ctx.query),
      flags:
        provisionalMonths > 0 ? [{ code: 'provisional_months', count: provisionalMonths }] : [],
      notes: [],
    };
  }

  /** The rows, a keyset page: the cursor names the last row (month, employee, run) of the page before. */
  private byEmployeeMonth(
    rows: readonly MonthRow[],
    query: CommissionPayrollQuery,
  ): ReportTable | null {
    if ((query.detail ?? 'by_employee_month') !== 'by_employee_month') return null;
    const keyOf = (row: MonthRow): string => `${row.month}|${row.employee.id}|${row.run_id ?? ''}`;
    let from = 0;
    if (query.cursor !== undefined) {
      const key = this.decode(query.cursor);
      const found = rows.findIndex((row) => keyOf(row) === key);
      if (found === -1) throw invalid('cursor');
      from = found + 1;
    }
    const limit = Math.min(query.limit ?? REPORT_PAGE_LIMIT_DEFAULT, REPORT_PAGE_LIMIT_MAX);
    const page = rows.slice(from, from + limit);
    const last = page.at(-1);
    return {
      key: 'by_employee_month',
      columns: MONTH_COLUMNS,
      rows: page.map((row) => ({
        month: row.month,
        employee: row.employee,
        run_status: row.run_status,
        provisional: row.provisional,
        commissionable: moneyToWire(row.commissionable),
        tier_reached: row.tier_reached,
        commission: moneyToWire(row.commission),
        reversal: moneyToWire(row.reversal),
        basic: row.basic === null ? null : moneyToWire(row.basic),
        gross: row.gross === null ? null : moneyToWire(row.gross),
        deduction: row.deduction === null ? null : moneyToWire(row.deduction),
        net: row.net === null ? null : moneyToWire(row.net),
        paid_at: row.paid_at === null ? null : row.paid_at.toISOString(),
      })),
      totals: null,
      next_cursor:
        last !== undefined && from + limit < rows.length
          ? Buffer.from(JSON.stringify({ k: keyOf(last) }), 'utf8').toString('base64url')
          : null,
      total_rows: rows.length,
    };
  }

  private decode(cursor: string): string {
    try {
      const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'k' in parsed &&
        typeof parsed.k === 'string'
      ) {
        return parsed.k;
      }
    } catch {
      // Falls through to the refusal below.
    }
    throw invalid('cursor');
  }
}
