import { Injectable } from '@nestjs/common';
import {
  type BarberPerformanceQuery,
  type Metric,
  type Mmk,
  type ReportColumn,
  type ReportTable,
  barberPerformanceQuerySchema,
  divideMoneyHalfUp,
  moneyToWire,
  ratePercent,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportRegistry,
  type ReportScopeValue,
  ReportTables,
} from '../../platform/index.js';
import {
  type BarberFilter,
  BarberPerformanceRepository,
  type EmployeeName,
} from '../repositories/barber-performance.repository.js';

// Report ② Barber performance (add-reports-sales part B · design D8 · D9 · P8.RPT.03 · P8-RULE-15 ② · D-KPI-01 ·
// D-VIS-02 / 06 / 12 / 13 · D-PAY-04 · P4-RULE-15 · readings 7, 10 · owner RS-M1 = A · RS6 ★): registered at module
// start by `sales` on the shell of `platform/reports`. Revenue follows the EFFECTIVE performer of each SERVICE line
// (the latest PERFORMER adjustment), net of the line discount, minus that barber's refunded line amounts on the
// refund date; a visit counts once for every barber who performed on it and once in the summary. No customer name,
// phone or commission figure appears (AD-PERM-05 · owner C1).

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.barber_performance.${key}`,
});

const BY_EMPLOYEE_COLUMNS = [
  column('employee', 'employee'),
  column('visits', 'count'),
  column('service_revenue', 'money'),
  column('average', 'money'),
  column('identified_visits', 'count'),
  column('phone_capture_rate_percent', 'percent'),
  column('returning_customers', 'count'),
  column('late_entries', 'count'),
  column('proxy_recorded', 'count'),
  column('recorded_for_others', 'count'),
  column('proxy_collected', 'count'),
  column('discount_code_uses', 'count'),
  column('requests_requested', 'count'),
  column('requests_approved', 'count'),
  column('requests_rejected', 'count'),
  column('price_overrides', 'count'),
  column('incomplete_visits', 'count'),
];

const VISITS_COLUMNS = [
  column('business_date', 'date'),
  column('branch', 'branch'),
  column('performer', 'employee'),
  column('receipt_number', 'string'),
  column('services', 'string'),
  column('service_revenue', 'money'),
  column('identified', 'boolean'),
  column('late_entry', 'boolean'),
  column('proxy_recorded', 'boolean'),
  column('recorded_by', 'employee'),
];

/** The figures of one barber (or of the total row), before they are shaped for the table. */
export interface BarberFigures {
  readonly employee: EmployeeName | null;
  readonly visits: number;
  readonly service_revenue: number;
  readonly average: number | null;
  readonly identified_visits: number;
  readonly phone_capture_rate_percent: number | null;
  readonly returning_customers: number;
  readonly late_entries: number;
  readonly proxy_recorded: number;
  readonly recorded_for_others: number;
  readonly proxy_collected: number;
  readonly discount_code_uses: number;
  readonly requests_requested: number;
  readonly requests_approved: number;
  readonly requests_rejected: number;
  readonly price_overrides: number;
  readonly incomplete_visits: number;
}

export interface BarberPerformanceResult {
  readonly rows: readonly BarberFigures[];
  readonly total: BarberFigures;
}

interface Tally {
  gross: bigint;
  refunded: bigint;
  visits: bigint;
  identified: bigint;
  returning: bigint;
  late: bigint;
  proxyRecorded: bigint;
  recordedForOthers: bigint;
  proxyCollected: bigint;
  codeUses: bigint;
  requested: bigint;
  approved: bigint;
  rejected: bigint;
  overrides: bigint;
  incomplete: bigint;
}

const empty = (): Tally => ({
  gross: 0n,
  refunded: 0n,
  visits: 0n,
  identified: 0n,
  returning: 0n,
  late: 0n,
  proxyRecorded: 0n,
  recordedForOthers: 0n,
  proxyCollected: 0n,
  codeUses: 0n,
  requested: 0n,
  approved: 0n,
  rejected: 0n,
  overrides: 0n,
  incomplete: 0n,
});

const TOTAL = '';
const keyOf = (row: { employee_id: string | null; is_total: boolean }): string =>
  row.is_total || row.employee_id === null ? TOTAL : row.employee_id;

function figures(tally: Tally, employee: EmployeeName | null): BarberFigures {
  const revenue = (tally.gross - tally.refunded) as Mmk;
  const average = divideMoneyHalfUp(revenue, tally.visits); // owner RS-M1 = A
  return {
    employee,
    visits: Number(tally.visits),
    service_revenue: moneyToWire(revenue),
    average: average === null ? null : moneyToWire(average),
    identified_visits: Number(tally.identified),
    phone_capture_rate_percent: ratePercent(tally.identified, tally.visits), // RS4 ★: null without a visit
    returning_customers: Number(tally.returning),
    late_entries: Number(tally.late),
    proxy_recorded: Number(tally.proxyRecorded),
    recorded_for_others: Number(tally.recordedForOthers),
    proxy_collected: Number(tally.proxyCollected),
    discount_code_uses: Number(tally.codeUses),
    requests_requested: Number(tally.requested),
    requests_approved: Number(tally.approved),
    requests_rejected: Number(tally.rejected),
    price_overrides: Number(tally.overrides),
    incomplete_visits: Number(tally.incomplete),
  };
}

/** Revenue first, then visits, then the employee id so the order never depends on the database. */
function rankBarbers(a: BarberFigures, b: BarberFigures): number {
  if (a.service_revenue !== b.service_revenue) {
    return a.service_revenue < b.service_revenue ? 1 : -1;
  }
  if (a.visits !== b.visits) {
    return a.visits < b.visits ? 1 : -1;
  }
  return (a.employee?.id ?? '').localeCompare(b.employee?.id ?? '');
}

const summaryOf = (total: BarberFigures): Metric[] => [
  {
    key: 'service_revenue_amount',
    value: total.service_revenue,
    unit: 'money',
    comparison: null,
  },
  {
    key: 'service_visits_count',
    value: total.visits,
    unit: 'count',
    comparison: null,
  },
  {
    key: 'avg_per_visit_amount',
    value: total.average,
    unit: 'money',
    comparison: null,
  },
  {
    key: 'phone_capture_rate_percent',
    value: total.phone_capture_rate_percent,
    unit: 'percent',
    comparison: null,
  },
];

/** What `byEmployee` takes (design Interfaces: `{ scope, from, to }`), plus the report's own employee filter. */
export interface BarberPerformanceInput {
  readonly scope: Pick<ReportScopeValue, 'branch_ids'>;
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly employeeIds?: readonly string[] | undefined;
}

const filterOfInput = (input: BarberPerformanceInput): BarberFilter => ({
  branchIds: input.scope.branch_ids,
  from: input.from,
  to: input.to,
  employeeIds: input.employeeIds,
});

const inputOf = (ctx: ReportContext<BarberPerformanceQuery>): BarberPerformanceInput => ({
  scope: ctx.scope,
  from: ctx.period.from,
  to: ctx.period.to,
  employeeIds: ctx.query.employee_id,
});

@Injectable()
export class BarberPerformance {
  constructor(private readonly repository: BarberPerformanceRepository) {}

  /** Registers ② on the report shell (called by `SalesModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  /**
   * The figures per barber and in total for the branches and dates — what ② shows, and what `add-dashboards` (#65,
   * tile `top_barbers_month`) reads. Seven statements, whatever the data; inside the caller's snapshot.
   */
  async byEmployee(db: Tx, input: BarberPerformanceInput): Promise<BarberPerformanceResult> {
    const filter = filterOfInput(input);
    const lines = await this.repository.lines(db, filter);
    const refunds = await this.repository.refunds(db, filter);
    const collected = await this.repository.proxyCollected(db, filter);
    const recorded = await this.repository.recordedForOthers(db, filter);
    const requests = await this.repository.requests(db, filter);
    const incomplete = await this.repository.incompleteVisits(db, filter);

    const tallies = new Map<string, Tally>([[TOTAL, empty()]]);
    const tally = (row: { employee_id: string | null; is_total: boolean }): Tally => {
      const key = keyOf(row);
      const found = tallies.get(key) ?? empty();
      tallies.set(key, found);
      return found;
    };
    for (const row of lines) {
      const t = tally(row);
      t.gross = row.gross;
      t.visits = row.visits;
      t.identified = row.identified;
      t.returning = row.returning_count;
      t.late = row.late;
      t.proxyRecorded = row.proxy_recorded;
      t.codeUses = row.code_uses;
      t.overrides = row.overrides;
    }
    for (const row of refunds) tally(row).refunded = row.amount;
    for (const row of collected) tally(row).proxyCollected = row.n;
    for (const row of recorded) tally(row).recordedForOthers = row.n;
    for (const row of requests) {
      const t = tally(row);
      t.requested = row.requested;
      t.approved = row.approved;
      t.rejected = row.rejected;
    }
    for (const row of incomplete) tally(row).incomplete = row.n;

    const ids = [...tallies.keys()].filter((key) => key !== TOTAL);
    const names = new Map(
      (ids.length === 0 ? [] : await this.repository.employeeNames(db, ids)).map((name) => [
        name.id,
        name,
      ]),
    );
    const rows = ids
      .map((id) => figures(tallies.get(id) ?? empty(), names.get(id) ?? null))
      .sort(rankBarbers);
    return { rows, total: figures(tallies.get(TOTAL) ?? empty(), null) };
  }

  /** The summary alone: the two statements that give the total row (revenue, visits, identified visits). */
  async summaryFor(db: Tx, filter: BarberFilter): Promise<Metric[]> {
    const lines = (await this.repository.lines(db, filter)).find((row) => row.is_total);
    const refunds = (await this.repository.refunds(db, filter)).find((row) => row.is_total);
    const tally = empty();
    tally.gross = lines?.gross ?? 0n;
    tally.visits = lines?.visits ?? 0n;
    tally.identified = lines?.identified ?? 0n;
    tally.refunded = refunds?.amount ?? 0n;
    return summaryOf(figures(tally, null));
  }

  private async visits(ctx: ReportContext<BarberPerformanceQuery>): Promise<ReportTable> {
    return ReportTables.page(
      ctx.db,
      {
        key: 'visits',
        columns: VISITS_COLUMNS,
        ...this.repository.visitsTable(filterOfInput(inputOf(ctx))),
      },
      ctx.query,
    );
  }

  private async run(ctx: ReportContext<BarberPerformanceQuery>): Promise<ReportBody> {
    const { rows, total } = await this.byEmployee(ctx.db, inputOf(ctx));
    const table = ReportTables.breakdown(
      'by_employee',
      BY_EMPLOYEE_COLUMNS,
      rows.map((row) => ({ ...row })),
      { ...total },
    );
    return {
      summary: summaryOf(total),
      breakdowns: [table],
      detail: ctx.query.detail === 'visits' ? await this.visits(ctx) : null,
      flags: [],
      notes: [],
    };
  }

  private definition(): ReportDefinition<BarberPerformanceQuery> {
    return {
      key: 'barber_performance',
      number: 2,
      code: 'report_barber_performance.view',
      level: 'branch',
      monthly: false,
      compare: true,
      filters: ['employee_id'],
      details: ['visits'],
      defaultDetail: null,
      querySchema: barberPerformanceQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: (ctx) => this.summaryFor(ctx.db, filterOfInput(inputOf(ctx))),
    };
  }
}
