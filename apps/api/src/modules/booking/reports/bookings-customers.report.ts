import { Injectable } from '@nestjs/common';
import {
  type BookingsCustomersQuery,
  type Metric,
  type ReportColumn,
  bookingsCustomersQuerySchema,
  ratePercent,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportExportDetail,
  type ReportRegistry,
  ReportTables,
  type ReportScopeValue,
} from '../../platform/index.js';
import { VisitCustomersRegistry, type VisitCustomerCounts } from './visit-customers-port.js';
import {
  type BookingTotals,
  type BookingsReportFilter,
  BookingsReportRepository,
} from '../repositories/bookings-report.repository.js';

// Report ⑨ Bookings & customers — the booking members (add-reports-operations part C · design D5 · P8.RPT.10 ·
// P8-RULE-15 ⑨ · D-BKG-18 · OP4 / OP5 ★ · owner OP-S2 = A): registered at module start by `booking` on the shell of
// `platform/reports`. Bookings are counted by `business_date` at the branches read, in every status; the window
// of `to` is `booking.advance_window_days` (a company setting, D-BKG-06). No customer phone and no customer member in
// any row. The customer members (task 3.3) are counted by the visit date through `VisitCustomersPort`, which `sales`
// implements; the booking filters do not apply to them (OP6 ★).

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.bookings_customers.${key}`,
});

const DAY_COLUMNS = [
  column('business_date', 'date'),
  column('bookings_count', 'count'),
  column('completed_count', 'count'),
  column('cancelled_count', 'count'),
  column('no_show_count', 'count'),
];
const BARBER_COLUMNS = [
  column('employee', 'employee'),
  column('bookings_count', 'count'),
  column('completed_count', 'count'),
  column('cancelled_count', 'count'),
  column('no_show_count', 'count'),
];
const CANCELLATION_COLUMNS = [
  column('reason', 'string'),
  column('actor', 'count'),
  column('count', 'count'),
];
const DETAIL_COLUMNS = [
  column('business_date', 'date'),
  column('starts_at', 'datetime'),
  column('branch', 'branch'),
  column('booked_employee', 'employee'),
  column('channel', 'count'),
  column('location_type', 'count'),
  column('status', 'count'),
  column('total', 'money'),
  column('cancel_reason', 'string'),
  column('cancelled_by_actor', 'count'),
  column('reschedules', 'count'),
];

const count = (key: string, value: number): Metric => ({
  key,
  value,
  unit: 'count',
  comparison: null,
});

@Injectable()
export class BookingsCustomersReport {
  constructor(
    private readonly repository: BookingsReportRepository,
    private readonly visits: VisitCustomersRegistry,
  ) {}

  /** Registers ⑨ on the report shell (called by `BookingModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  /**
   * The booking members of ⑨ for `scope` and a period, without a filter — what the tiles `bookings_today`,
   * `online_bookings_month` of row 65 read (design D5 · Interfaces).
   */
  async summary(
    db: Tx,
    input: {
      readonly scope: Pick<ReportScopeValue, 'branch_ids'>;
      readonly from: string;
      readonly to: string;
    },
  ): Promise<readonly Metric[]> {
    const filter: BookingsReportFilter = {
      branchIds: input.scope.branch_ids,
      from: input.from,
      to: input.to,
      channel: undefined,
      bookedEmployeeIds: undefined,
      locationType: undefined,
    };
    return this.metrics(await this.repository.totals(db, filter), await this.customers(db, filter));
  }

  /** `detail=bookings` as the export of ⑨ serves it (design D8): the screen's statement; no phone, no customer member. */
  bookingsExport(): ReportExportDetail<BookingsCustomersQuery> {
    return {
      detail: 'bookings',
      columns: DETAIL_COLUMNS,
      codes: {
        channel: 'channel',
        location_type: 'location_type',
        status: 'booking_status',
        cancelled_by_actor: 'cancel_actor',
      },
      spec: (ctx) => this.repository.detailSpec(filterOf(ctx), DETAIL_COLUMNS),
    };
  }

  private definition(): ReportDefinition<BookingsCustomersQuery> {
    return {
      key: 'bookings_customers',
      number: 9,
      code: 'report_bookings_customers.view',
      level: 'branch',
      monthly: false,
      compare: true,
      defaultPreset: 'today',
      // The window of `to` (D-BKG-06): a company setting, read once per request (design D2).
      futureDays: async (settings) =>
        (await settings.effective(['booking.advance_window_days']))['booking.advance_window_days'],
      filters: ['channel', 'booked_employee_id', 'location_type'],
      details: ['bookings'],
      defaultDetail: null,
      querySchema: bookingsCustomersQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: async (ctx) =>
        this.metrics(
          await this.repository.totals(ctx.db, filterOf(ctx)),
          await this.customers(ctx.db, filterOf(ctx)),
        ),
    };
  }

  /** Online share = online ÷ bookings × 100 (2 decimals half up, null with no booking — RS4 ★). */
  /** The customer members: by the visit date, at the branches read, whatever the booking filters (OP6 ★). */
  private customers(db: Tx, f: BookingsReportFilter): Promise<VisitCustomerCounts> {
    return this.visits.port.counts(db, { branchIds: f.branchIds, from: f.from, to: f.to });
  }

  private metrics(t: BookingTotals, c: VisitCustomerCounts): Metric[] {
    return [
      count('bookings_count', t.bookings),
      count('online_count', t.online),
      count('staff_count', t.staff),
      {
        key: 'online_share_percent',
        value: ratePercent(BigInt(t.online), BigInt(t.bookings)),
        unit: 'percent',
        comparison: null,
      },
      count('completed_count', t.completed),
      count('cancelled_count', t.cancelled),
      count('cancelled_by_customer_count', t.cancelled_customer),
      count('cancelled_by_staff_count', t.cancelled_staff),
      count('cancelled_by_system_count', t.cancelled_system),
      count('no_show_count', t.no_show),
      count('reschedule_count', t.reschedules),
      count('customers_served_count', c.served),
      count('new_customers_count', c.served - c.returning),
      count('returning_customers_count', c.returning),
      {
        key: 'returning_rate_percent',
        value: ratePercent(BigInt(c.returning), BigInt(c.served)),
        unit: 'percent',
        comparison: null,
      },
      count('unidentified_visits_count', c.unidentified),
    ];
  }

  private async run(ctx: ReportContext<BookingsCustomersQuery>): Promise<ReportBody> {
    const f = filterOf(ctx);
    // One statement after the other: the report's snapshot is a single connection.
    const totals = await this.repository.totals(ctx.db, f);
    const customers = await this.customers(ctx.db, f);
    const days = await this.repository.byDay(ctx.db, f);
    const barbers = await this.repository.byBarber(ctx.db, f);
    const cancellations = await this.repository.cancellationsByReason(ctx.db, f);
    const detail =
      ctx.query.detail === 'bookings'
        ? await ReportTables.page(ctx.db, this.repository.detailSpec(f, DETAIL_COLUMNS), {
            sort: ctx.query.sort,
            cursor: ctx.query.cursor,
            limit: ctx.query.limit,
          })
        : null;
    return {
      summary: this.metrics(totals, customers),
      breakdowns: [
        ReportTables.breakdown(
          'by_day',
          DAY_COLUMNS,
          days.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'by_barber',
          BARBER_COLUMNS,
          barbers.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'cancellations_by_reason',
          CANCELLATION_COLUMNS,
          cancellations.map((row) => ({ ...row })),
        ),
      ],
      detail,
      flags: [],
      notes: [],
    };
  }
}

function filterOf(ctx: ReportContext<BookingsCustomersQuery>): BookingsReportFilter {
  return {
    branchIds: ctx.scope.branch_ids,
    from: ctx.period.from,
    to: ctx.period.to,
    channel: ctx.query.channel,
    bookedEmployeeIds: ctx.query.booked_employee_id,
    locationType: ctx.query.location_type,
  };
}
