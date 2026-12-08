import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { DashboardRegistry } from '../../platform/index.js';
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
  ) {}

  register(registry: DashboardRegistry): void {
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
}
