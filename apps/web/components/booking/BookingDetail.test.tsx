// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookingStatus } from '@point/shared';

import { BOOKING_IDS, BOOKING_PEOPLE, bookingOf } from '../../test/booking-fixtures';
import {
  announceChangedElsewhere,
  resetChangedElsewhere,
} from '../../lib/booking/changed-elsewhere';
import { meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-staff-booking task 8.1 — the booking detail (AD-BKG-03 · AD-DET-01 / 02 · AD-FORM-04 · AD-STATE-01 – 04 ·
// P3.BKG.05 / 06): the header, the items, the Home and cancel blocks, the inline edit for the booked barber
// (Ko Aung) and not for a reader (Ko Min), `conflict` with Reload, the 404 state.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingDetailView } = await import('./BookingDetailView');

const fetchMock = vi.fn<typeof fetch>();
const GET = `GET /api/v1/bookings/${BOOKING_IDS.BK_SU}`;
const PATCH = `PATCH /api/v1/bookings/${BOOKING_IDS.BK_SU}`;
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  resetChangedElsewhere();
  cleanup();
  vi.unstubAllGlobals();
});

// Ko Min reads bookings of the branch (`booking.view` only) and is not the booked barber.
const KO_MIN = meOf({
  employee: { ...meOf().employee, id: BOOKING_IDS.MIN, employee_code: 'E005', name_en: 'Ko Min' },
  grants: BOOKING_PEOPLE.aung.grants,
});

describe('add-staff-booking · booking detail', () => {
  it('Scenario: BK-SU shows its header, its item with price, duration and buffer, and the total', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    expect((await screen.findByTestId('booking-when')).textContent).toBe(
      '05/Oct/2026 · 2:00 – 2:30 PM',
    );
    expect(screen.getByTestId('booking-detail-branch').textContent).toBe('Point 3.0');
    expect(screen.getByTestId('booking-channel').textContent).toBe('Staff · Ma Hnin');
    expect(screen.getByTestId('booking-line-1').textContent).toContain('Haircut');
    expect(screen.getByTestId('booking-line-1').textContent).toContain('10,000');
    expect(screen.getByTestId('booking-line-1').textContent).toContain('0 min buffer');
    expect(screen.getByTestId('booking-total').textContent).toContain('10,000');
    expect(screen.queryByTestId('booking-home')).toBeNull();
    expect(screen.queryByTestId('booking-cancel')).toBeNull();
  });

  it('Scenario: an ONLINE booking reads "Online" and a HOME booking shows the address and the fee', async () => {
    routeFetch(fetchMock, {
      [GET]: json(
        200,
        bookingOf({
          channel: 1,
          created_by: null,
          location_type: 2,
          home_address: 'No. 5, Test Lane',
          home_address_note: 'Blue gate',
          transport_fee_amount: 2_000,
          total_amount: 12_000,
        }),
      ),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    expect((await screen.findByTestId('booking-channel')).textContent).toBe('Online');
    const home = screen.getByTestId('booking-home');
    expect(home.textContent).toContain('No. 5, Test Lane');
    expect(home.textContent).toContain('Blue gate');
    expect(home.textContent).toContain('2,000');
    expect(screen.getByTestId('booking-total').textContent).toContain('12,000');
  });

  it('Scenario: Ko Aung, the booked barber, edits the name — only the changed field is sent', async () => {
    const saved = bookingOf({
      customer_name: 'Ko Su Lay',
      updated_at: '2026-10-05T10:00:00.000+06:30',
    });
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()), [PATCH]: json(200, saved) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-edit'));
    fireEvent.change(screen.getByLabelText(/^Name for this booking/), {
      target: { value: 'Ko Su Lay' },
    });
    fireEvent.click(screen.getByTestId('booking-save-details'));
    await waitFor(() => expect(screen.queryByTestId('booking-edit-form')).toBeNull());
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(String(call?.[1]?.body))).toStrictEqual({
      customer_name: 'Ko Su Lay',
      expected_updated_at: '2026-10-04T16:00:00.123+06:30',
    });
    expect((await screen.findByTestId('booking-customer-name')).textContent).toBe('Ko Su Lay');
  });

  it('Scenario: nothing changed — Save sends no request', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-edit'));
    fireEvent.click(screen.getByTestId('booking-save-details'));
    await waitFor(() => expect(screen.queryByTestId('booking-edit-form')).toBeNull());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('Scenario: a blank name is refused on the field, no request', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-edit'));
    const field = screen.getByLabelText(/^Name for this booking/);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('booking-save-details'));
    await waitFor(() => expect(field.getAttribute('aria-invalid')).toBe('true'));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('Scenario: the booking changed meanwhile (409 conflict) — Reload reads it again', async () => {
    let reads = 0;
    routeFetch(fetchMock, {
      [GET]: () => {
        reads += 1;
        return json(200, bookingOf(reads === 1 ? {} : { customer_name: 'Ma Su (new)' }));
      },
      [PATCH]: json(409, problem(409, 'conflict')),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-edit'));
    fireEvent.change(screen.getByLabelText(/^Name for this booking/), { target: { value: 'X' } });
    fireEvent.click(screen.getByTestId('booking-save-details'));
    fireEvent.click(await screen.findByTestId('booking-reload'));
    await waitFor(() =>
      expect(screen.getByTestId('booking-customer-name').textContent).toBe('Ma Su (new)'),
    );
    expect(screen.queryByTestId('booking-edit-form')).toBeNull();
  });

  it('Scenario: Ko Min with booking.view only is not the booked barber — no Edit', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: KO_MIN });
    await screen.findByTestId('booking-detail');
    expect(screen.queryByTestId('booking-edit')).toBeNull();
  });

  it('Scenario: a CANCELLED booking shows the cancel block and no Edit', async () => {
    const cancelled = bookingOf({
      status: BookingStatus.CANCELLED,
      cancel: {
        cancelled_at: '2026-10-05T09:00:00+06:30',
        reason: {
          id: BOOKING_IDS.MIN,
          name_mm: 'ဖုန်းမှား',
          name_en: 'Wrong phone',
          system_code: null,
        },
        note: 'Rang to say sorry',
        actor: 1,
        by_user: null,
      },
    });
    routeFetch(fetchMock, { [GET]: json(200, cancelled) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    const block = await screen.findByTestId('booking-cancel');
    expect(block.textContent).toContain('Wrong phone');
    expect(block.textContent).toContain('Rang to say sorry');
    expect(block.textContent).toContain('By the customer');
    expect(screen.queryByTestId('booking-edit')).toBeNull();
  });

  it('Scenario: an unknown booking (404) shows the not-found state, not the detail', async () => {
    routeFetch(fetchMock, { [GET]: json(404, problem(404, 'not_found')) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    await waitFor(() => expect(screen.queryByTestId('booking-detail')).toBeNull());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId('booking-edit')).toBeNull();
  });
});

// add-booking-calendar-views task 4.3 — spec "Calendar hands an outside change to the open booking drawer" (AD-RT-02 ·
// AD-RT-01 · design D7): the calendar announces another person's change to the open booking; a form with input keeps
// it and shows "Updated just now — Reload", a clean form or a closed one takes the new booking.
describe('add-booking-calendar-views · a change made elsewhere', () => {
  const twoReads = () => {
    let reads = 0;
    routeFetch(fetchMock, {
      [GET]: () => {
        reads += 1;
        return json(
          200,
          bookingOf(
            reads === 1
              ? {}
              : {
                  customer_name: 'Ma Su (U Kyaw Zin)',
                  updated_at: '2026-10-05T11:06:00.000+06:30',
                },
          ),
        );
      },
    });
  };

  it('Scenario: Ma Hnin is editing when U Kyaw Zin saves — the banner shows, her input stays, Reload takes the new booking', async () => {
    twoReads();
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-edit'));
    fireEvent.change(screen.getByLabelText(/^Name for this booking/), {
      target: { value: 'Ma Su Lay' },
    });
    act(() => announceChangedElsewhere(BOOKING_IDS.BK_SU));
    expect((await screen.findByTestId('booking-updated-elsewhere')).textContent).toContain(
      'Updated just now — Reload',
    );
    expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe(
      'Ma Su Lay',
    );
    fireEvent.click(screen.getByTestId('booking-updated-reload'));
    await waitFor(() =>
      expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe(
        'Ma Su (U Kyaw Zin)',
      ),
    );
    expect(screen.queryByTestId('booking-updated-elsewhere')).toBeNull();
  });

  it('a form with no input takes the new booking without a banner', async () => {
    twoReads();
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-edit'));
    act(() => announceChangedElsewhere(BOOKING_IDS.BK_SU));
    await waitFor(() =>
      expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe(
        'Ma Su (U Kyaw Zin)',
      ),
    );
    expect(screen.queryByTestId('booking-updated-elsewhere')).toBeNull();
  });

  it('a detail that is only being read loads the booking again', async () => {
    twoReads();
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    await screen.findByTestId('booking-detail');
    act(() => announceChangedElsewhere(BOOKING_IDS.BK_SU));
    await waitFor(() =>
      expect(screen.getByTestId('booking-customer-name').textContent).toBe('Ma Su (U Kyaw Zin)'),
    );
  });

  it('a change to another booking does nothing here', async () => {
    twoReads();
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    await screen.findByTestId('booking-detail');
    act(() => announceChangedElsewhere('0199a3f2-0000-7000-8020-0000000000ff'));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/bookings/'))).toHaveLength(
      1,
    );
  });
});
