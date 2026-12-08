import { Injectable } from '@nestjs/common';
import {
  type BookingDto,
  type Mmk,
  businessDateOf,
  moneyToWire,
  optionLabel,
  sumMoney,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { VariantLabels } from '../../catalog/index.js';
import { DisplayNames } from '../../people/index.js';
import { type BookingViewRow, BookingsRepository } from '../repositories/bookings.repository.js';

// `BookingView.toDto` (add-staff-booking design D8 · Part 3 §11 `Booking`): the stored bookings as the API shows them,
// loaded for a page of rows in one query each (CG-DB-09) — the items with their service names, the variant labels,
// the customer, the display names of the booked barber and the creator in the caller's language. The totals are
// computed from the snapshots with the money module and never stored (P3-RULE-05). `visit_id` and `noshow` are null
// until the changes that fill them (proposal readings 5 and 6).
@Injectable()
export class BookingView {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly names: DisplayNames,
    private readonly labels: VariantLabels,
  ) {}

  /** The DTOs of `ids`, in the order of their start (then id). */
  async toDtos(db: Tx, ids: readonly string[]): Promise<BookingDto[]> {
    const rows = await this.bookings.viewRows(db, ids);
    if (rows.length === 0) return [];
    const locale = await this.names.callerLocale();
    const variants = await this.labels.of(
      db,
      rows.flatMap((row) =>
        row.booking_items.flatMap((item) =>
          item.service_variant_id === null ? [] : [item.service_variant_id],
        ),
      ),
    );
    const employees = await this.names.ofEmployees(
      rows.map((row) => row.booked_employee_id),
      locale,
    );
    const creators = await this.names.ofUsers(
      rows.flatMap((row) => (row.created_by_user_id === null ? [] : [row.created_by_user_id])),
      locale,
    );
    const cancellers = await this.names.ofUsers(
      rows.flatMap((row) => (row.cancelled_by_user_id === null ? [] : [row.cancelled_by_user_id])),
      locale,
    );
    return rows.map((row) => toDto(row, { variants, employees, creators, cancellers }));
  }

  /** The DTO of one booking; the booking exists (the caller has just written or found it). */
  async toDto(db: Tx, id: string): Promise<BookingDto> {
    const [dto] = await this.toDtos(db, [id]);
    if (dto === undefined) throw new Error(`BookingView: booking ${id} does not exist`);
    return dto;
  }
}

interface Names {
  readonly variants: ReadonlyMap<string, readonly { name_mm: string; name_en: string | null }[]>;
  readonly employees: ReadonlyMap<string, string>;
  readonly creators: ReadonlyMap<string, string>;
  readonly cancellers: ReadonlyMap<string, string>;
}

function toDto(row: BookingViewRow, names: Names): BookingDto {
  const prices = row.booking_items.map((item) => item.unit_price_amount as Mmk);
  const subtotal = sumMoney(prices);
  const fee = (row.transport_fee_amount ?? 0n) as Mmk;
  return {
    id: row.id,
    branch_id: row.branch_id,
    business_date: businessDateOf(row.business_date),
    status: row.status as BookingDto['status'],
    channel: row.channel as BookingDto['channel'],
    created_by:
      row.created_by_user_id === null
        ? null
        : {
            user_id: row.created_by_user_id,
            display_name: names.creators.get(row.created_by_user_id) ?? '',
          },
    customer: {
      id: row.customers.id,
      name: row.customers.name,
      phone: row.customers.phone,
      status: row.customers.status as BookingDto['customer']['status'],
    },
    customer_name: row.customer_name,
    booked_employee: {
      id: row.booked_employee_id,
      display_name: names.employees.get(row.booked_employee_id) ?? '',
    },
    location_type: row.location_type as BookingDto['location_type'],
    home_address: row.home_address,
    home_address_note: row.home_address_note,
    transport_fee_amount: row.transport_fee_amount === null ? null : moneyToWire(fee),
    starts_at: toMmtIso(row.starts_at),
    ends_at: toMmtIso(row.ends_at),
    block_starts_at: toMmtIso(row.block_starts_at),
    block_ends_at: toMmtIso(row.block_ends_at),
    items: row.booking_items.map((item) => {
      const values =
        item.service_variant_id === null ? undefined : names.variants.get(item.service_variant_id);
      return {
        id: item.id,
        sort_order: item.sort_order,
        service: {
          id: item.service_id,
          name_mm: item.services.name_mm,
          name_en: item.services.name_en,
        },
        service_variant_id: item.service_variant_id,
        variant_label_mm: values === undefined ? null : optionLabel(values, 'my'),
        variant_label_en: values === undefined ? null : optionLabel(values, 'en'),
        unit_price_amount: moneyToWire(item.unit_price_amount as Mmk),
        duration_minutes: item.duration_minutes,
        buffer_minutes: item.buffer_minutes,
      };
    }),
    subtotal_amount: moneyToWire(subtotal),
    total_amount: moneyToWire(sumMoney([subtotal, fee])),
    duration_minutes: row.booking_items.reduce((sum, item) => sum + item.duration_minutes, 0),
    cancel: cancelOf(row, names),
    visit_id: null,
    noshow: null,
    created_at: toMmtIso(row.created_at),
    // The edit stamp carries milliseconds: PATCH echoes it as `expected_updated_at` (API-IDEM-04).
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

/** The cancel block of a CANCELLED booking (P3-RULE-07); null otherwise. `by_user` names the cancelling user. */
function cancelOf(row: BookingViewRow, names: Names): BookingDto['cancel'] {
  const { booking_cancel_reasons: reason } = row;
  if (row.cancelled_at === null || reason === null || row.cancelled_by_actor === null) {
    return null;
  }
  return {
    cancelled_at: toMmtIso(row.cancelled_at),
    reason: {
      id: reason.id,
      name_mm: reason.name_mm,
      name_en: reason.name_en,
      system_code: reason.system_code,
    },
    note: row.cancel_note,
    actor: row.cancelled_by_actor as NonNullable<BookingDto['cancel']>['actor'],
    by_user:
      row.cancelled_by_user_id === null
        ? null
        : {
            id: row.cancelled_by_user_id,
            display_name: names.cancellers.get(row.cancelled_by_user_id) ?? '',
          },
  };
}
