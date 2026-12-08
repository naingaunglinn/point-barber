import { Injectable } from '@nestjs/common';
import { type BookingDto, type MyBookingsQuery, plusDays, todayMmt } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { SettingsReader } from '../../platform/index.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';
import { BookingView } from './booking-view.js';

// P3.BKG.03 — the caller's own bookings (add-staff-booking design D8 · P3-RULE-11 · AD-TODAY-04 · owner #9):
// `booked_employee_id` = the caller's employee; `from … to` are business dates (default today … today +
// `booking.advance_window_days`); without `status` the BOOKED and STARTED bookings plus today's CANCELLED ones
// (proposal reading 8), with `status` exactly those; ordered by `starts_at`, then id. No paging (Part 3).
@Injectable()
export class MyBookings {
  constructor(
    private readonly repository: BookingsRepository,
    private readonly view: BookingView,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
  ) {}

  async list(db: Tx, employeeId: string, query: MyBookingsQuery): Promise<{ items: BookingDto[] }> {
    const today = todayMmt(this.clock.now());
    const window = (await this.settings.effective(['booking.advance_window_days']))[
      'booking.advance_window_days'
    ];
    const ids = await this.repository.mineIds(db, {
      employee_id: employeeId,
      from: query.from ?? today,
      to: query.to ?? plusDays(today, window),
      statuses: query.status ?? [],
      today,
    });
    return { items: await this.view.toDtos(db, ids) };
  }
}
