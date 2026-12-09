import { BookingChannel, BookingStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  bookingListSearchWith,
  bookingListUrl,
  knownStatuses,
  parseBookingListUrl,
} from './list-url';

// add-booking-list task 5.2 — `parseBookingListUrl` / `bookingListUrl` (AD-LIST-05 · design D7): the round trip, the
// members this change does not own staying in the address, and what a hand-edited address cannot send.
const B3 = '0199a3f2-0000-7000-8000-0000000000b3';
const AUNG = '0199a3f2-0000-7000-8003-00000000e004';

describe('parseBookingListUrl', () => {
  it('reads the five members of the address', () => {
    const search = new URLSearchParams(
      `branch=${B3}&employee=${AUNG}&channel=1&channel=2&home=1&sort=-starts_at`,
    );
    expect(parseBookingListUrl(search)).toStrictEqual({
      branch: B3,
      employee: AUNG,
      channel: [BookingChannel.ONLINE, BookingChannel.STAFF],
      home: true,
      sort: '-starts_at',
    });
  });

  it('reads an empty address as no filter, ascending', () => {
    expect(parseBookingListUrl(new URLSearchParams(''))).toStrictEqual({
      branch: null,
      employee: null,
      channel: [],
      home: false,
      sort: 'starts_at',
    });
  });

  it('drops what nobody can send: a bad id, channel 3, a repeated channel, home=2, another sort', () => {
    const search = new URLSearchParams(
      'branch=b3&employee=abc&channel=3&channel=x&channel=1&channel=1&home=2&sort=customer_name',
    );
    expect(parseBookingListUrl(search)).toStrictEqual({
      branch: null,
      employee: null,
      channel: [BookingChannel.ONLINE],
      home: false,
      sort: 'starts_at',
    });
  });
});

describe('bookingListUrl', () => {
  it('round-trips the state and keeps the filter bar members and the drawer', () => {
    const state = parseBookingListUrl(
      new URLSearchParams(`branch=${B3}&employee=${AUNG}&channel=1&home=1&sort=-starts_at`),
    );
    const current = new URLSearchParams('q=Su&status=1&drawer=booking:abc&home=0&channel=2');
    const address = bookingListUrl(current, state);
    expect(address).toBe(
      `/bookings/list?q=Su&status=1&drawer=booking%3Aabc&branch=${B3}&employee=${AUNG}&channel=1&home=1&sort=-starts_at`,
    );
    expect(parseBookingListUrl(new URL(address, 'http://x').searchParams)).toStrictEqual(state);
  });

  it('leaves the default sort and an empty state out of the address', () => {
    const state = parseBookingListUrl(new URLSearchParams(''));
    expect(bookingListUrl(new URLSearchParams(''), state)).toBe('/bookings/list');
    expect(bookingListSearchWith(new URLSearchParams('sort=-starts_at'), state).toString()).toBe(
      '',
    );
  });
});

describe('knownStatuses', () => {
  it('keeps the four codes once each and drops the rest', () => {
    expect(knownStatuses([1, 9, 1, 0, -1, 3])).toStrictEqual([
      BookingStatus.BOOKED,
      BookingStatus.CANCELLED,
      BookingStatus.COMPLETED,
    ]);
  });
});
