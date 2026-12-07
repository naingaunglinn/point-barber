import { describe, expect, it } from 'vitest';

import { type CalendarBookingDto, BookingStatus } from '@point/shared';

type WholeBooking = Extract<CalendarBookingDto, { readonly redacted: false }>;

import {
  type BookingCan,
  type BookingCode,
  canCreate,
  canOpen,
  holdsAnyBooking,
  holdsBookingAt,
} from './access';

// add-booking-calendar task 3.5 (tests first) — who may create from a free slot and who may open a block
// (reading 10 · P3.BKG.04 · P3.BKG.05 · AD-PERM-02), for the people of the fixtures.

const B3 = 'b3';
const B1 = 'b1';
/** A `can` that holds the given codes at the given branches. */
const holding =
  (grants: Record<string, readonly BookingCode[]>): BookingCan =>
  (code, options) =>
    options === undefined
      ? Object.values(grants).some((codes) => codes.includes(code))
      : (grants[options.branchId] ?? []).includes(code);

const ma_hnin = {
  employeeId: 'ma-hnin',
  can: holding({ [B3]: ['booking.view', 'booking.create', 'booking.update', 'booking.delete'] }),
};
const ko_aung = { employeeId: 'ko-aung', can: holding({ [B3]: ['booking.view'] }) };
const ma_thida = { employeeId: 'ma-thida', can: holding({}) };

const item = (change: Partial<WholeBooking> = {}): CalendarBookingDto => ({
  id: 'bk1',
  branch_id: B3,
  booked_employee_id: 'ko-phyo-barber',
  customer_name: 'Ko Phyo',
  starts_at: '2026-10-05T13:00:00+06:30',
  ends_at: '2026-10-05T13:15:00+06:30',
  block_starts_at: '2026-10-05T13:00:00+06:30',
  block_ends_at: '2026-10-05T13:15:00+06:30',
  status: BookingStatus.BOOKED,
  channel: 2,
  location_type: 1,
  services_label_mm: 'မုတ်ဆိတ်ရိတ်',
  services_label_en: 'Shave',
  redacted: false,
  ...change,
});
const redacted: CalendarBookingDto = {
  id: null,
  branch_id: B1,
  booked_employee_id: 'u-zin',
  customer_name: null,
  starts_at: null,
  ends_at: null,
  block_starts_at: '2026-10-05T10:00:00+06:30',
  block_ends_at: '2026-10-05T10:30:00+06:30',
  status: null,
  channel: null,
  location_type: null,
  services_label_mm: null,
  services_label_en: null,
  redacted: true,
};

describe('add-booking-calendar · canCreate — a free slot', () => {
  it('Scenario: Ma Hnin books any column of her branch', () => {
    expect(canCreate({ employee_id: 'ko-aung' }, B3, ma_hnin)).toBe(true);
    expect(canCreate({ employee_id: 'ko-min' }, B3, ma_hnin)).toBe(true);
    expect(canCreate({ employee_id: 'ko-min' }, B1, ma_hnin)).toBe(false);
  });

  it('Scenario: Ko Aung books himself, not a colleague', () => {
    expect(canCreate({ employee_id: 'ko-aung' }, B3, ko_aung)).toBe(true);
    expect(canCreate({ employee_id: 'ko-min' }, B3, ko_aung)).toBe(false);
  });

  it('a user without an employee record or a code cannot', () => {
    expect(canCreate({ employee_id: 'ko-aung' }, B3, { employeeId: null, can: holding({}) })).toBe(
      false,
    );
    expect(canCreate({ employee_id: 'ko-aung' }, B3, ma_thida)).toBe(false);
  });
});

describe('add-booking-calendar · canOpen — a block', () => {
  it('a redacted block is never opened, whoever asks', () => {
    expect(canOpen(redacted, ma_hnin)).toBe(false);
    expect(
      canOpen(redacted, { employeeId: 'u-zin', can: holding({ [B1]: ['booking.view'] }) }),
    ).toBe(false);
  });

  it('Scenario: Ko Aung opens a colleague’s booking — booking.view of the branch is enough', () => {
    expect(canOpen(item(), ko_aung)).toBe(true);
    expect(canOpen(item(), ma_hnin)).toBe(true);
  });

  it('a booking of another branch needs a code there, or the caller being its barber', () => {
    expect(canOpen(item({ branch_id: B1 }), ko_aung)).toBe(false);
    expect(canOpen(item({ branch_id: B1, booked_employee_id: 'ko-aung' }), ko_aung)).toBe(true);
  });

  it('a user with no code opens only a booking of their own', () => {
    expect(canOpen(item(), ma_thida)).toBe(false);
    expect(canOpen(item({ booked_employee_id: 'ma-thida' }), ma_thida)).toBe(true);
  });
});

describe('add-booking-calendar · the booking codes', () => {
  it('any booking.* code opens the route; none gives the 403 page', () => {
    expect(holdsAnyBooking(ma_hnin.can)).toBe(true);
    expect(holdsAnyBooking(ko_aung.can)).toBe(true);
    expect(holdsAnyBooking(ma_thida.can)).toBe(false);
    expect(holdsBookingAt(ko_aung.can, B1)).toBe(false);
    expect(holdsBookingAt(ko_aung.can, B3)).toBe(true);
  });
});
