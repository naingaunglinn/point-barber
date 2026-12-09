import { Injectable } from '@nestjs/common';
import { BookingStatus, DASHBOARD_TILE_GATES, type DashboardTileKey } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { DashboardContext, DashboardRegistry } from '../../platform/index.js';
import { BookingsCustomersReport } from '../reports/bookings-customers.report.js';
import { MyBookings } from '../bookings/my-bookings.js';

/** *My day* shows at most this many upcoming bookings (P8.DSH.03 · API Part 8 `MyDashboard.upcoming_bookings`). */
const UPCOMING_LIMIT = 5;

// What `booking` puts on *My day* (add-dashboards task 2.1 · design D2 · supplier #36 · P3.BKG.03): the caller's own
// BOOKED bookings of the date, from now on when the date is today (an earlier date has none to come), in start order.
// The next booking is the first of them; `upcoming_bookings` are the first five, the next one included.
@Injectable()
export class BookingDashboard {
  constructor(
    private readonly mine: MyBookings,
    private readonly clock: Clock,
    private readonly report: BookingsCustomersReport,
  ) {}

  register(registry: DashboardRegistry): void {
    this.registerTiles(registry);
    registry.registerSection({
      name: 'booking',
      compute: async (ctx, date) => {
        const employeeId = ctx.employeeId;
        if (employeeId === undefined) return {};
        if (date < ctx.today) return { next_booking: null, upcoming_bookings: [] };
        const { items } = await this.mine.list(ctx.tx, employeeId, {
          from: date,
          to: date,
          status: [BookingStatus.BOOKED],
        });
        const now = this.clock.now().getTime();
        const coming = items
          .filter((booking) => date !== ctx.today || new Date(booking.starts_at).getTime() >= now)
          .slice(0, UPCOMING_LIMIT)
          .map((booking) => ({ ...booking }));
        return { next_booking: coming[0] ?? null, upcoming_bookings: coming };
      },
    });
  }

  // add-dashboards task 4.4 (supplier #67 · P8.DSH.01): the booking tiles read the summary of report ⑨ (bookings whose
  // `starts_at` business date is in the range, D-KPI-01), never an SQL of the dashboard's own.
  private registerTiles(registry: DashboardRegistry): void {
    const metrics = (
      ctx: DashboardContext,
      branchIds: readonly string[],
      range: { readonly from: string; readonly to: string },
    ) =>
      this.report.summary(ctx.tx, {
        scope: { branch_ids: branchIds },
        from: range.from,
        to: range.to,
      });
    const scalar = (
      key: DashboardTileKey,
      period: 'month',
      unit: 'count' | 'percent',
      metric: string,
    ): void =>
      registry.registerTile({
        key,
        report_key: 'bookings_customers',
        unit,
        gate: DASHBOARD_TILE_GATES[key],
        period,
        compare: true,
        compute: async (ctx, branchIds, range) =>
          (await metrics(ctx, branchIds, range)).find((m) => m.key === metric)?.value ?? null,
      });
    registry.registerTile({
      key: 'bookings_today',
      report_key: 'bookings_customers',
      unit: 'count',
      gate: DASHBOARD_TILE_GATES.bookings_today,
      period: 'today',
      compare: false,
      compute: async (ctx, branchIds, range) => {
        const found = await metrics(ctx, branchIds, range);
        const of = (metric: string): number => found.find((m) => m.key === metric)?.value ?? 0;
        return {
          bookings_count: of('bookings_count'),
          online_count: of('online_count'),
          completed_count: of('completed_count'),
          cancelled_count: of('cancelled_count'),
          no_show_count: of('no_show_count'),
        };
      },
    });
    scalar('online_bookings_month', 'month', 'count', 'online_count');
    scalar('returning_rate_month', 'month', 'percent', 'returning_rate_percent');
  }
}
