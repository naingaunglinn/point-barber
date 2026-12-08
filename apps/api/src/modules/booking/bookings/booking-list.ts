import { Injectable } from '@nestjs/common';
import {
  type BookingListPage,
  type BookingListQuery,
  ErrorCode,
  parseCustomerQuery,
  plusDays,
  todayMmt,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { DisplayNames } from '../../people/index.js';
import { SettingsReader } from '../../platform/index.js';
import {
  type BookingListFilter,
  BookingListRepository,
} from '../repositories/booking-list.repository.js';
import { decodeBookingListCursor, encodeBookingListCursor } from './booking-list-cursor.js';
import { BookingListView } from './booking-list-view.js';

// P3.BKG.01 — the bookings list (add-booking-list design D1 / D4 / D5): the business dates asked for (today to
// today + `booking.advance_window_days` by default, each end on its own), the filters, the CM1 search, a keyset
// cursor, `limit + 1` rows and the total. A read only: who may call it is the access guard's (`@CanView('booking')`)
// and the branches it covers are `scope`; no lock, no audit row, no event.
@Injectable()
export class BookingList {
  constructor(
    private readonly repository: BookingListRepository,
    private readonly view: BookingListView,
    private readonly settings: SettingsReader,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
  ) {}

  async page(db: Tx, scope: ReadScope, query: BookingListQuery): Promise<BookingListPage> {
    const today = todayMmt(this.clock.now());
    const from = query.from ?? today;
    const to = query.to ?? (await this.windowEnd(today));
    // A `from` alone that lies after the default `to` is the same refusal as a sent pair (design D3).
    if (from > to) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'to', code: 'custom' }],
      });
    }
    const descending = query.sort === '-starts_at';
    const after =
      query.cursor === undefined ? null : decodeBookingListCursor(query.cursor, query.sort);
    const filter: BookingListFilter = {
      scope,
      from,
      to,
      branch_id: query.branch_id,
      employee_id: query.employee_id,
      customer_id: query.customer_id,
      status: query.status,
      channel: query.channel,
      location_type: query.location_type,
      search: parseCustomerQuery(query.q),
    };
    const rows = await this.repository.page(db, filter, descending, after, query.limit + 1);
    const total = await this.repository.count(db, filter);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.view.toItems(db, page, await this.names.callerLocale()),
      next_cursor:
        rows.length > query.limit && last !== undefined
          ? encodeBookingListCursor(query.sort, last)
          : null,
      total,
    };
  }

  private async windowEnd(today: string): Promise<string> {
    const { 'booking.advance_window_days': days } = await this.settings.effective([
      'booking.advance_window_days',
    ]);
    return plusDays(today, days);
  }
}
