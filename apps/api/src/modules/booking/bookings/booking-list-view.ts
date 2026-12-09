import { Injectable } from '@nestjs/common';
import {
  type BookingListItem,
  type Locale,
  type Mmk,
  moneyToWire,
  sumMoney,
  toMmtIso,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../../people/index.js';
import {
  type BookingListItemRow,
  type BookingListRow,
  BookingListRepository,
} from '../repositories/booking-list.repository.js';
import { servicesLabel } from './services-label.js';

// `BookingListView.toItems` (add-booking-list design D1 · Part 3 §11 `BookingListItem` · P3-RULE-05): the page's
// rows as list items. The services of the whole page come in one query and the barbers' display names in one
// more (CG-DB-09); the total is the sum of the items' prices plus the transport fee (0 for a shop booking),
// computed with the money module and never stored. The item carries no phone, address, note or cancel reason.
@Injectable()
export class BookingListView {
  constructor(
    private readonly repository: BookingListRepository,
    private readonly names: DisplayNames,
  ) {}

  async toItems(
    db: Tx,
    rows: readonly BookingListRow[],
    locale: Locale,
  ): Promise<BookingListItem[]> {
    if (rows.length === 0) return [];
    const services = new Map<string, BookingListItemRow[]>();
    for (const item of await this.repository.items(
      db,
      rows.map((row) => row.id),
    )) {
      const list = services.get(item.booking_id) ?? [];
      list.push(item);
      services.set(item.booking_id, list);
    }
    const barbers = await this.names.ofEmployees(
      rows.map((row) => row.booked_employee_id),
      locale,
    );
    return rows.map((row) => {
      const booked = services.get(row.id) ?? [];
      const prices = booked.map((item) => item.unit_price_amount as Mmk);
      const fee = (row.transport_fee_amount ?? 0n) as Mmk;
      return {
        id: row.id,
        branch_id: row.branch_id,
        business_date: row.business_date,
        starts_at: toMmtIso(row.starts_at),
        ends_at: toMmtIso(row.ends_at),
        customer_id: row.customer_id,
        customer_name: row.customer_name,
        services_label_mm: servicesLabel(booked, 'my') ?? '',
        services_label_en: servicesLabel(booked, 'en'),
        booked_employee: {
          id: row.booked_employee_id,
          display_name: barbers.get(row.booked_employee_id) ?? '',
        },
        channel: row.channel,
        location_type: row.location_type,
        status: row.status,
        total_amount: moneyToWire(sumMoney([...prices, fee])),
      };
    });
  }
}
