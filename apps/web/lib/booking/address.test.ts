import { describe, expect, it } from 'vitest';

import {
  bookingDetailAddress,
  bookingInAddress,
  newBookingAddress,
  newBookingInAddress,
  withoutBookingDrawer,
} from './address';

// add-staff-booking task 7.1 — the drawer's address (AD-NAV-06 · design D12).
const params = (search: string) => new URLSearchParams(search);

describe('add-staff-booking · booking drawer address', () => {
  it('reads the prefill of a new-booking address', () => {
    expect(
      newBookingInAddress(
        params('drawer=booking:new&employee=e1&starts_at=2026-10-05T14:00:00%2B06:30'),
      ),
    ).toStrictEqual({ employeeId: 'e1', startsAt: '2026-10-05T14:00:00+06:30' });
  });

  it('reads a bare new-booking address as an empty prefill', () => {
    expect(newBookingInAddress(params('drawer=booking:new'))).toStrictEqual({});
  });

  it('is not a new booking when the address names another drawer or none', () => {
    expect(newBookingInAddress(params('drawer=leave:1'))).toBeNull();
    expect(newBookingInAddress(params(''))).toBeNull();
  });

  it('writes the address with the prefill and keeps the page parameters', () => {
    expect(
      newBookingAddress(
        { pathname: '/bookings', search: '?from=2026-10-05&drawer=leave:1' },
        { employeeId: 'e1', startsAt: '2026-10-05T14:00:00+06:30' },
      ),
    ).toBe(
      '/bookings?from=2026-10-05&drawer=booking:new&employee=e1&starts_at=2026-10-05T14:00:00%2B06:30',
    );
    expect(newBookingAddress({ pathname: '/today', search: '' })).toBe('/today?drawer=booking:new');
  });

  it('takes the drawer and its prefill out', () => {
    expect(
      withoutBookingDrawer({
        pathname: '/bookings',
        search: '?from=2026-10-05&drawer=booking:new&employee=e1&starts_at=x',
      }),
    ).toBe('/bookings?from=2026-10-05');
    expect(withoutBookingDrawer({ pathname: '/today', search: '?drawer=booking:new' })).toBe(
      '/today',
    );
  });

  it('reads the booking a detail drawer names, never the new-booking key', () => {
    expect(bookingInAddress(params('drawer=booking:0199a3f2'))).toBe('0199a3f2');
    expect(bookingInAddress(params('drawer=booking:new'))).toBeNull();
    expect(bookingInAddress(params('drawer=booking:'))).toBeNull();
    expect(bookingInAddress(params('drawer=leave:1'))).toBeNull();
  });
});

describe('bookingDetailAddress', () => {
  const ID = '0199b2a4-6c00-7000-8000-000000000001';

  it('opens the detail of one booking over the page and keeps the page’s own filters', () => {
    expect(
      bookingDetailAddress({ pathname: '/bookings/list', search: '?status=1&branch=b3' }, ID),
    ).toBe(`/bookings/list?status=1&branch=b3&drawer=booking:${ID}`);
  });

  it('replaces a drawer or a prefill already in the address, and works without a search', () => {
    expect(
      bookingDetailAddress(
        { pathname: '/bookings/list', search: '?drawer=booking:new&employee=e1&starts_at=x&q=Su' },
        ID,
      ),
    ).toBe(`/bookings/list?q=Su&drawer=booking:${ID}`);
    expect(bookingDetailAddress({ pathname: '/bookings/list', search: '' }, ID)).toBe(
      `/bookings/list?drawer=booking:${ID}`,
    );
  });
});
