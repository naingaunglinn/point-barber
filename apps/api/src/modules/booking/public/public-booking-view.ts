import { Injectable } from '@nestjs/common';
import {
  type Mmk,
  type PublicBookingDto,
  BookingStatus,
  LocationType,
  businessDateOf,
  maskPhonePublic,
  moneyToWire,
  normalizePhone,
  optionLabel,
  sumMoney,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { VariantLabels } from '../../catalog/index.js';
import { CurrentCompany, PeopleDirectory } from '../../people/index.js';
import { WebsiteDirectory } from '../../platform/index.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';
import { CancelReasonsRepository } from '../repositories/cancel-reasons.repository.js';
import { ManageCutoff } from './manage-cutoff.js';
import { PublicBranches } from './public-branches.js';

// `PublicBookingView.toDto` (add-public-booking-modal design D9 · Part 3 §11 `PublicBooking` · API-PUB-02 · API-DATA-06 ·
// owner PB-F = A): a stored booking as the website shows it. The members are the booking's, its branch's public
// fields, the barber's public name and photo, the items with their snapshot prices, the totals computed with the money
// module and the masked phone — never the customer, a staff contact, a block or a buffer. `can_change` is true while the
// booking is BOOKED and the change cutoff has not been reached: `ManageCutoff` (add-public-booking-manage design D1)
// holds the one test, and the manage endpoints refuse with it.
@Injectable()
export class PublicBookingView {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly branches: PublicBranches,
    private readonly people: PeopleDirectory,
    private readonly website: WebsiteDirectory,
    private readonly labels: VariantLabels,
    private readonly reasons: CancelReasonsRepository,
    private readonly company: CurrentCompany,
    private readonly cutoff: ManageCutoff,
  ) {}

  async toDto(db: Tx, id: string, now: Date): Promise<PublicBookingDto> {
    const [row] = await this.bookings.viewRows(db, [id]);
    if (row === undefined) throw new Error(`PublicBookingView: booking ${id} does not exist`);
    const [branch, names, profiles, labels, cutoffMinutes] = await Promise.all([
      this.branches.of(row.branch_id),
      this.people.employeeNames(db, [row.booked_employee_id]),
      this.website.activeProfiles(),
      this.labels.of(
        db,
        row.booking_items.flatMap((item) =>
          item.service_variant_id === null ? [] : [item.service_variant_id],
        ),
      ),
      this.cutoff.minutes(),
    ]);
    const barber = names.get(row.booked_employee_id);
    const profile = profiles.find((entry) => entry.employee_id === row.booked_employee_id);
    const prices = row.booking_items.map((item) => item.unit_price_amount as Mmk);
    const subtotal = sumMoney(prices);
    const fee = (row.transport_fee_amount ?? 0n) as Mmk;
    const home = row.location_type === LocationType.HOME;
    const deadline = this.cutoff.deadline(row.starts_at, cutoffMinutes);
    const booked = row.status === BookingStatus.BOOKED;
    const phone = normalizePhone(row.customers.phone);
    const canChange = this.cutoff.isOpen(row, now, cutoffMinutes);
    const cancelReasons = canChange
      ? (await this.reasons.offeredToCustomers(db, await this.company.id(db))).map((reason) => ({
          id: reason.id,
          name_mm: reason.name_mm,
          name_en: reason.name_en,
          requires_note: reason.requires_note,
        }))
      : undefined;
    const reason = row.booking_cancel_reasons;
    const cancelled =
      row.status === BookingStatus.CANCELLED &&
      row.cancelled_at !== null &&
      row.cancelled_by_actor !== null &&
      reason !== null
        ? {
            at: toMmtIso(row.cancelled_at),
            actor: row.cancelled_by_actor as NonNullable<PublicBookingDto['cancelled']>['actor'],
            reason_name_mm: reason.name_mm,
            reason_name_en: reason.name_en,
          }
        : null;
    return {
      status: row.status as PublicBookingDto['status'],
      branch: branch.branch,
      location_type: row.location_type as PublicBookingDto['location_type'],
      home_address: home ? row.home_address : null,
      home_address_note: home ? row.home_address_note : null,
      employee: {
        id: row.booked_employee_id,
        name_mm: barber?.name_mm ?? '',
        name_en: barber?.name_en ?? null,
        photo_url: profile?.public_profile === true ? profile.photo_url : null,
      },
      starts_at: toMmtIso(row.starts_at),
      ends_at: toMmtIso(row.ends_at),
      business_date: businessDateOf(row.business_date),
      items: row.booking_items.map((item) => {
        const values =
          item.service_variant_id === null ? undefined : labels.get(item.service_variant_id);
        return {
          booking_item_id: item.id,
          service_id: item.service_id,
          service_name_mm: item.services.name_mm,
          service_name_en: item.services.name_en,
          service_variant_id: item.service_variant_id,
          variant_label_mm: values === undefined ? null : optionLabel(values, 'my'),
          variant_label_en: values === undefined ? null : optionLabel(values, 'en'),
          unit_price_amount: moneyToWire(item.unit_price_amount as Mmk),
          duration_minutes: item.duration_minutes,
        };
      }),
      transport_fee_amount: row.transport_fee_amount === null ? null : moneyToWire(fee),
      subtotal_amount: moneyToWire(subtotal),
      total_amount: moneyToWire(sumMoney([subtotal, fee])),
      duration_minutes: row.booking_items.reduce((sum, item) => sum + item.duration_minutes, 0),
      phone_masked: phone === 'phone_invalid' ? '' : maskPhonePublic(phone),
      can_change: canChange,
      change_deadline_at: booked ? toMmtIso(deadline) : null,
      cancelled,
      ...(cancelReasons === undefined ? {} : { cancel_reasons: cancelReasons }),
      updated_at: toMmtIsoMillis(row.updated_at),
    };
  }
}
