// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookingStatus } from '@point/shared';

import { BOOKING_IDS, BOOKING_PEOPLE, bookingOf } from '../../test/booking-fixtures';
import { REASONS, SEEDED } from '../../test/cancel-reason-fixtures';
import { meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-booking-reschedule-cancel tasks 6.1 / 6.5 — the *Cancel booking* action of the detail (AD-BKG-03 / 05 ·
// AD-PERM-02 · AD-RSN-01 · D-BKG-13 / 14 / 15 / 16) and its dialog: who sees the action, the reasons of P3.CRS.01,
// the note a reason needs, the "will be notified" line for somebody else's barber, the answer 200 / 422
// `reason_not_allowed` / 409 `invalid_transition`.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingDetailView } = await import('./BookingDetailView');

const fetchMock = vi.fn<typeof fetch>();
const GET = `GET /api/v1/bookings/${BOOKING_IDS.BK_SU}`;
const POST = `POST /api/v1/bookings/${BOOKING_IDS.BK_SU}/cancel`;
const REASONS_GET = 'GET /api/v1/booking-cancel-reasons';
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const KO_MIN = meOf({
  employee: { ...meOf().employee, id: BOOKING_IDS.MIN, employee_code: 'E005', name_en: 'Ko Min' },
  grants: BOOKING_PEOPLE.aung.grants,
});
const cancelled = bookingOf({
  status: BookingStatus.CANCELLED,
  cancel: {
    cancelled_at: '2026-10-05T10:00:00+06:30',
    reason: {
      id: REASONS.other.id,
      name_mm: REASONS.other.name_mm,
      name_en: REASONS.other.name_en,
      system_code: null,
    },
    note: 'wrong phone',
    actor: 2,
    by_user: null,
  },
});
const body = () =>
  JSON.parse(String(fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body));

describe('add-booking-reschedule-cancel · Cancel booking', () => {
  it('Scenario: Ko Aung, the booked barber, and Ma Hnin with booking.delete see the action', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    expect(await screen.findByTestId('booking-cancel-action')).toBeTruthy();
    cleanup();
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.hnin });
    expect(await screen.findByTestId('booking-cancel-action')).toBeTruthy();
  });

  it('Scenario: Ko Min (view only, not the barber) and a CANCELLED booking show no action', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: KO_MIN });
    await screen.findByTestId('booking-detail');
    expect(screen.queryByTestId('booking-cancel-action')).toBeNull();
    cleanup();
    routeFetch(fetchMock, { [GET]: json(200, cancelled) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.hnin });
    expect((await screen.findByTestId('booking-cancel')).textContent).toContain('wrong phone');
    expect(screen.queryByTestId('booking-cancel-action')).toBeNull();
    expect(screen.queryByTestId('booking-actions')).toBeNull();
  });

  it('Scenario: Ma Hnin cancels Ko Aung\'s booking with Other + "wrong phone"; the detail shows the cancel line', async () => {
    routeFetch(fetchMock, {
      [GET]: json(200, bookingOf()),
      [REASONS_GET]: json(200, { items: SEEDED }),
      [POST]: json(200, cancelled),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.hnin });
    fireEvent.click(await screen.findByTestId('booking-cancel-action'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Ko Aung will be notified.');
    expect(dialog.textContent).toContain("A cancelled booking can't be reactivated.");
    const names = ['Customer wants to change', 'Barber not available', 'Customer no-show', 'Other'];
    const radios = [];
    for (const name of names) radios.push(await within(dialog).findByRole('radio', { name }));
    expect(within(dialog).getAllByRole('radio')).toStrictEqual(radios);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Other' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Note/), { target: { value: 'wrong phone' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(body()).toStrictEqual({ reason_id: REASONS.other.id, note: 'wrong phone' });
    expect(screen.getByTestId('booking-cancel').textContent).toContain('wrong phone');
    expect(screen.queryByTestId('booking-cancel-action')).toBeNull();
  });

  it('Scenario: Ko Aung cancels his own booking — no "will be notified" line, no note for a plain reason', async () => {
    routeFetch(fetchMock, {
      [GET]: json(200, bookingOf()),
      [REASONS_GET]: json(200, { items: SEEDED }),
      [POST]: json(200, cancelled),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-cancel-action'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).not.toContain('will be notified');
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Customer no-show' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(body()).toStrictEqual({ reason_id: REASONS.noShow.id });
  });

  it('Scenario: Keep closes the dialog and sends nothing', async () => {
    routeFetch(fetchMock, {
      [GET]: json(200, bookingOf()),
      [REASONS_GET]: json(200, { items: SEEDED }),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-cancel-action'));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('Scenario: 422 reason_not_allowed stays in the dialog with the choice kept', async () => {
    routeFetch(fetchMock, {
      [GET]: json(200, bookingOf()),
      [REASONS_GET]: json(200, { items: SEEDED }),
      [POST]: json(422, problem(422, 'reason_not_allowed')),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-cancel-action'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Barber not available' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));
    expect((await screen.findByTestId('booking-cancel-alert')).textContent).toContain(
      "This reason can't be used. Choose another one.",
    );
    expect(
      within(screen.getByRole('alertdialog'))
        .getByRole('radio', { name: 'Barber not available' })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });
});
