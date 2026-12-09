// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookingStatus, reschedulePreviewSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import {
  BARBERS,
  BOOKING_IDS,
  BOOKING_PEOPLE,
  bookingOf,
  datesOf,
  slotsOf,
} from '../../test/booking-fixtures';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-booking-reschedule-cancel tasks 6.2 – 6.4 — the reschedule screen (AD-BKG-04 · AD-BKG-07 · D-BKG-13 ·
// P3.BKG.07 / 08 / 11 / 12): BK-SU moves from 2:00 to 3:00 PM with the original price kept, to Ko Min with
// everything repriced, to Home with its address; a time that is not free says why; the answers 409
// `slot_taken`, `price_changed`, `conflict` and `invalid_transition`.
const replace = vi.fn<(path: string) => void>();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { RescheduleScreen } = await import('./RescheduleScreen');

const ID = BOOKING_IDS.BK_SU;
const BASE = `/api/v1/bookings/${ID}`;
const GET = `GET ${BASE}`;
const PREVIEW = `POST ${BASE}/reschedule/preview`;
const CONFIRM = `POST ${BASE}/reschedule`;
const THREE_PM: [string, string][] = [['2026-10-05T15:00:00+06:30', '2026-10-05T15:30:00+06:30']];
const UPDATED = '2026-10-04T16:00:00.123+06:30';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function previewOf(
  change: {
    available?: boolean;
    unavailable?: string | null;
    employee?: string;
    total?: number;
    reason?: 'time_only' | 'items_changed' | 'barber_or_location_changed';
    location?: number;
  } = {},
) {
  const employee = change.employee ?? BOOKING_IDS.AUNG;
  const total = change.total ?? 10_000;
  return reschedulePreviewSchema.parse({
    booking_id: ID,
    available: change.available ?? true,
    unavailable_reason: change.unavailable ?? null,
    current: {
      starts_at: '2026-10-05T14:00:00+06:30',
      ends_at: '2026-10-05T14:30:00+06:30',
      booked_employee_id: BOOKING_IDS.AUNG,
      location_type: 1,
      total_amount: 10_000,
    },
    proposed: {
      starts_at: '2026-10-05T15:00:00+06:30',
      ends_at: '2026-10-05T15:30:00+06:30',
      block_starts_at: '2026-10-05T15:00:00+06:30',
      block_ends_at: '2026-10-05T15:30:00+06:30',
      booked_employee_id: employee,
      location_type: change.location ?? 1,
      transport_fee_amount: null,
      items: [],
      removed_item_ids: [],
      total_amount: total,
    },
    price_change: {
      old_total_amount: 10_000,
      new_total_amount: total,
      reason: change.reason ?? 'time_only',
    },
  });
}

const answers = (routes: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [GET]: json(200, bookingOf()),
    [`GET ${BASE}/availability/dates?`]: json(200, datesOf()),
    [`GET ${BASE}/availability/slots?date=2026-10-05`]: json(200, slotsOf('2026-10-05', THREE_PM)),
    [`GET /api/v1/employees/pickable?branch_id=${IDS.B3}&date=2026-10-05&service_id=${FIXTURE_IDS.services.HAIRCUT}`]:
      json(200, { items: BARBERS }),
    ...routes,
  });
const bodyOf = (method: string, path: string) =>
  JSON.parse(
    String(
      fetchMock.mock.calls.find(
        ([url, init]) => String(url) === path && init?.method === method,
      )?.[1]?.body,
    ),
  ) as Record<string, unknown>;
const open = (me = BOOKING_PEOPLE.aung) => renderPos(<RescheduleScreen id={ID} />, { me });
const pickThreePm = async () => {
  fireEvent.click(await screen.findByRole('radio', { name: '3:00 PM' }));
};

describe('add-booking-reschedule-cancel · reschedule screen', () => {
  it('Scenario: Ko Aung moves his booking to 3:00 PM — time only, the original price kept, then Reschedule', async () => {
    answers({
      [PREVIEW]: json(200, previewOf()),
      [CONFIRM]: json(200, {
        ...bookingOf({ starts_at: '2026-10-05T15:00:00+06:30' }),
        warnings: [],
      }),
    });
    open();
    expect((await screen.findByTestId('reschedule-summary')).textContent).toContain('Ma Su');
    // The barber is read-only for the booked barber without `booking.update`: only himself, no list read.
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/employees/pickable'))).toBe(
      false,
    );
    const review = screen.getByTestId('reschedule-review-action');
    expect((review as HTMLButtonElement).disabled).toBe(true);
    await pickThreePm();
    fireEvent.click(review);
    const now = await screen.findByTestId('reschedule-now');
    expect(now.textContent).toContain('2:00 – 2:30 PM');
    expect(screen.getByTestId('reschedule-new').textContent).toContain('3:00 – 3:30 PM');
    expect(screen.getByTestId('reschedule-price').textContent).toBe(
      'Time changed only — original price kept',
    );
    expect(bodyOf('POST', `${BASE}/reschedule/preview`)).toStrictEqual({
      starts_at: '2026-10-05T15:00:00+06:30',
      expected_updated_at: UPDATED,
    });
    fireEvent.click(screen.getByTestId('reschedule-confirm'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/bookings/${ID}`));
    expect(bodyOf('POST', `${BASE}/reschedule`)).toStrictEqual({
      starts_at: '2026-10-05T15:00:00+06:30',
      expected_updated_at: UPDATED,
      expected_total_amount: 10_000,
    });
  });

  it('Scenario: Ma Hnin gives it to Ko Min — everything repriced, the total of the review is sent', async () => {
    const asked = `GET ${BASE}/availability/slots?employee_id=${BOOKING_IDS.MIN}&date=2026-10-05`;
    answers({
      [`GET ${BASE}/availability/dates?employee_id=${BOOKING_IDS.MIN}`]: json(200, datesOf()),
      [asked]: json(200, slotsOf('2026-10-05', THREE_PM)),
      [PREVIEW]: json(
        200,
        previewOf({
          employee: BOOKING_IDS.MIN,
          total: 8_000,
          reason: 'barber_or_location_changed',
        }),
      ),
      [CONFIRM]: json(200, { ...bookingOf(), warnings: [] }),
    });
    open(BOOKING_PEOPLE.hnin);
    fireEvent.click(await screen.findByTestId(`booking-barber-${BOOKING_IDS.MIN}`));
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    expect((await screen.findByTestId('reschedule-price')).textContent).toBe(
      'Barber / location changed — all items repriced',
    );
    expect(screen.getByTestId('reschedule-new').textContent).toContain('Ko Min');
    expect(screen.getByTestId('reschedule-new').textContent).toContain('8,000');
    expect(bodyOf('POST', `${BASE}/reschedule/preview`)).toMatchObject({
      booked_employee_id: BOOKING_IDS.MIN,
    });
    fireEvent.click(screen.getByTestId('reschedule-confirm'));
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(bodyOf('POST', `${BASE}/reschedule`)).toMatchObject({
      booked_employee_id: BOOKING_IDS.MIN,
      expected_total_amount: 8_000,
    });
  });

  it('Scenario: to Home — the address is sent with location_type 2', async () => {
    answers({
      [`GET ${BASE}/availability/dates?location_type=2`]: json(200, datesOf()),
      [`GET ${BASE}/availability/slots?location_type=2&date=2026-10-05`]: json(
        200,
        slotsOf('2026-10-05', THREE_PM),
      ),
      [PREVIEW]: json(
        200,
        previewOf({ location: 2, total: 14_000, reason: 'barber_or_location_changed' }),
      ),
    });
    open();
    fireEvent.click(await screen.findByTestId('booking-place-home'));
    fireEvent.change(screen.getByLabelText(/^Home address/), {
      target: { value: 'No. 5, Test Lane' },
    });
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    await screen.findByTestId('reschedule-review');
    expect(bodyOf('POST', `${BASE}/reschedule/preview`)).toStrictEqual({
      starts_at: '2026-10-05T15:00:00+06:30',
      expected_updated_at: UPDATED,
      location_type: 2,
      home_address: 'No. 5, Test Lane',
      home_address_note: null,
    });
  });

  it('Scenario: the time is not free — the reason shows and there is no Reschedule', async () => {
    answers({ [PREVIEW]: json(200, previewOf({ available: false, unavailable: 'slot_taken' })) });
    open();
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    expect((await screen.findByTestId('reschedule-unavailable')).textContent).toBe(
      'This time was just taken.',
    );
    expect(screen.queryByTestId('reschedule-confirm')).toBeNull();
  });

  it('Scenario: 409 slot_taken on Reschedule — the free times, a tap sets the time', async () => {
    answers({
      [PREVIEW]: json(200, previewOf()),
      [CONFIRM]: json(
        409,
        problem(409, 'slot_taken', {
          errors: [
            {
              field: 'starts_at',
              code: 'slot_taken',
              params: { next_free: ['2026-10-05T15:30:00+06:30'] },
            },
          ],
        }),
      ),
    });
    open();
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    fireEvent.click(await screen.findByTestId('reschedule-confirm'));
    const alert = await screen.findByTestId('booking-slot-taken');
    fireEvent.click(within(alert).getByRole('button', { name: '3:30 PM' }));
    expect(screen.queryByTestId('booking-slot-taken')).toBeNull();
    expect(screen.queryByTestId('reschedule-confirm')).toBeNull();
  });

  it('Scenario: 409 price_changed — the review shows the new total from context.preview', async () => {
    answers({
      [PREVIEW]: json(200, previewOf()),
      [CONFIRM]: json(
        409,
        problem(409, 'price_changed', { context: { preview: previewOf({ total: 8_500 }) } }),
      ),
    });
    open();
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    fireEvent.click(await screen.findByTestId('reschedule-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('reschedule-new').textContent).toContain('8,500'),
    );
    expect((await screen.findByTestId('reschedule-alert')).textContent).toContain(
      'The price changed.',
    );
  });

  it('Scenario: 409 conflict — Reload reads the booking again', async () => {
    let reads = 0;
    answers({
      [GET]: () => {
        reads += 1;
        return json(200, bookingOf());
      },
      [PREVIEW]: json(409, problem(409, 'conflict')),
    });
    open();
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    fireEvent.click(await screen.findByTestId('reschedule-reload'));
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.queryByTestId('reschedule-conflict')).toBeNull();
  });

  it('Scenario: the booking is no longer BOOKED (409 invalid_transition) — back to the detail', async () => {
    answers({ [PREVIEW]: json(409, problem(409, 'invalid_transition')) });
    open();
    await pickThreePm();
    fireEvent.click(screen.getByTestId('reschedule-review-action'));
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/bookings/${ID}`));
  });

  it('Scenario: a CANCELLED booking opens its detail instead', async () => {
    answers({
      [GET]: json(
        200,
        bookingOf({
          status: BookingStatus.CANCELLED,
          cancel: {
            cancelled_at: '2026-10-05T10:00:00+06:30',
            reason: { id: BOOKING_IDS.MIN, name_mm: 'Other', name_en: 'Other', system_code: null },
            note: null,
            actor: 2,
            by_user: null,
          },
        }),
      ),
    });
    open();
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/bookings/${ID}`));
  });
});
