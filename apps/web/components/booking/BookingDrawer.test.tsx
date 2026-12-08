// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BARBERS,
  BOOKING_IDS,
  BOOKING_PEOPLE,
  maSuLookup,
  pickOf,
} from '../../test/booking-fixtures';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-staff-booking tasks 7.1 – 7.3 — the New booking drawer's first four sections (AD-BKG-01 · AD-FORM-08 ·
// AD-BKG-06 · D-BKG-22 · owner #9 · owner #10): their order, the customer lookup with its note, the name
// prefilled and kept when edited, Shop / Home with the address, the barbers of the branch and the caller who
// books only himself, the discard dialog.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingDrawer } = await import('./BookingDrawer');

const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const LOOKUP = 'GET /api/v1/customers/lookup?phone=%2B95977123456';
const BARBERS_PATH = `GET /api/v1/employees/pickable?branch_id=${IDS.B3}&date=2026-10-05`;
beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const answers = (routes: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, { [BARBERS_PATH]: json(200, { items: BARBERS }), ...routes });
const calls = () => fetchMock.mock.calls.map(([url]) => String(url));
const typePhone = (text: string) =>
  fireEvent.change(screen.getByLabelText(/^Customer phone/), { target: { value: text } });

describe('add-staff-booking · booking drawer · sections', () => {
  it('Scenario: the sections come in the order of AD-BKG-01', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    await screen.findByTestId(`booking-barber-${BOOKING_IDS.AUNG}`);
    const ids = Array.from(
      screen.getByTestId('booking-drawer').querySelectorAll('[data-testid^="booking-section-"]'),
    ).map((section) => section.getAttribute('data-testid'));
    expect(ids).toStrictEqual([
      'booking-section-phone',
      'booking-section-name',
      'booking-section-place',
      'booking-section-barber',
      'booking-section-services',
      'booking-section-date',
    ]);
    expect(screen.getByRole('heading', { name: 'New booking' })).toBeTruthy();
  });

  it('Scenario: the phone says it is fixed once saved; the name says the record keeps its name', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    await screen.findByTestId('booking-section-phone');
    expect(
      screen.getByText(
        `The phone can't be changed after saving. For a wrong number, cancel this booking ("Other: wrong phone") and book again.`,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Only for this booking — the customer record keeps its name (e.g. booking for a son on mum's phone).",
      ),
    ).toBeTruthy();
  });

  it('Scenario: Ma Hnin types Ma Su — "Existing customer", the name prefilled, the note of BK-SU', async () => {
    answers({ [LOOKUP]: json(200, { customer: maSuLookup() }) });
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    typePhone('09 7712 3456');
    expect((await screen.findByTestId('booking-customer')).textContent).toBe(
      'Existing customer: Ma Su · last visit 01/Oct/2026',
    );
    expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe(
      'Ma Su',
    );
    expect(screen.getByTestId('booking-upcoming-note').textContent).toBe(
      'This customer has another upcoming booking on 05/Oct/2026.',
    );
  });

  it('Scenario: a customer with no upcoming booking has no note', async () => {
    answers({ [LOOKUP]: json(200, { customer: maSuLookup(false) }) });
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    typePhone('09 7712 3456');
    await screen.findByTestId('booking-customer');
    expect(screen.queryByTestId('booking-upcoming-note')).toBeNull();
  });

  it('Scenario: a new number is "New customer" and the name stays the staff member\'s', async () => {
    answers({
      'GET /api/v1/customers/lookup?phone=%2B95945001122': json(200, { customer: null }),
    });
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    typePhone('09 4500 1122');
    expect((await screen.findByTestId('booking-customer')).textContent).toBe('New customer');
    expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe('');
  });

  it("Scenario: a name edited for this booking is not overwritten by the customer's", async () => {
    answers({ [LOOKUP]: json(200, { customer: maSuLookup() }) });
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    fireEvent.change(screen.getByLabelText(/^Name for this booking/), {
      target: { value: "Ma Su's son" },
    });
    typePhone('09 7712 3456');
    await screen.findByTestId('booking-customer');
    expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe(
      "Ma Su's son",
    );
  });

  it('Scenario: nothing is looked up before the number is complete', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    typePhone('12');
    await screen.findByTestId(`booking-barber-${BOOKING_IDS.AUNG}`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(calls().some((url) => url.includes('/customers/lookup'))).toBe(false);
    expect(screen.queryByTestId('booking-customer')).toBeNull();
  });
});

describe('add-staff-booking · booking drawer · place and barber', () => {
  it('Scenario: Shop shows no address; Home shows the address (required) and the note', async () => {
    answers({
      [`${BARBERS_PATH}&home=true`]: json(200, { items: [BARBERS[0]] }),
    });
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    expect(screen.getByTestId('booking-branch').textContent).toBe('Point 3.0');
    expect(screen.queryByLabelText(/^Home address/)).toBeNull();
    fireEvent.click(screen.getByTestId('booking-place-home'));
    expect(screen.getByLabelText(/^Home address/)).toBeTruthy();
    expect(screen.getByLabelText('Address note')).toBeTruthy();
    // The barber list is asked again for home: only those allowed at home.
    await waitFor(() => expect(calls()).toContain(`${BARBERS_PATH.slice(4)}&home=true`));
    expect(await screen.findByTestId(`booking-barber-${BOOKING_IDS.AUNG}`)).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByTestId(`booking-barber-${BOOKING_IDS.MIN}`)).toBeNull(),
    );
    fireEvent.click(screen.getByTestId('booking-place-shop'));
    expect(screen.queryByLabelText(/^Home address/)).toBeNull();
  });

  it('Scenario: Ma Hnin sees the barbers of the branch', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    const group = await screen.findByTestId('booking-section-barber');
    await waitFor(() =>
      expect(
        within(group)
          .getAllByRole('radio')
          .map((radio) => radio.getAttribute('data-testid')),
      ).toStrictEqual([`booking-barber-${BOOKING_IDS.AUNG}`, `booking-barber-${BOOKING_IDS.MIN}`]),
    );
  });

  it('Scenario: Ko Aung (no booking.create) sees only himself, already chosen — no barber list is asked', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.aung });
    const group = await screen.findByTestId('booking-section-barber');
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('data-testid'))).toStrictEqual([
      `booking-barber-${BOOKING_IDS.AUNG}`,
    ]);
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    expect(calls().some((url) => url.includes('/employees/pickable'))).toBe(false);
  });

  it('Scenario: a prefilled barber is chosen when the list has him', async () => {
    answers();
    renderPos(
      <BookingDrawer
        prefill={{ employeeId: BOOKING_IDS.MIN }}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
      {
        me: BOOKING_PEOPLE.hnin,
      },
    );
    const radio = await screen.findByTestId(`booking-barber-${BOOKING_IDS.MIN}`);
    expect(radio.getAttribute('aria-checked')).toBe('true');
  });

  it('Scenario: a barber who leaves the list is cleared and the section says so', async () => {
    answers({
      [`${BARBERS_PATH}&home=true`]: json(200, { items: [pickOf(BOOKING_IDS.AUNG, 'Ko Aung')] }),
    });
    renderPos(
      <BookingDrawer
        prefill={{ employeeId: BOOKING_IDS.MIN }}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
      {
        me: BOOKING_PEOPLE.hnin,
      },
    );
    await screen.findByTestId(`booking-barber-${BOOKING_IDS.MIN}`);
    fireEvent.click(screen.getByTestId('booking-place-home'));
    expect((await screen.findByTestId('booking-barber-cleared')).textContent).toBe(
      'The barber you chose is not available for this choice. Pick another barber.',
    );
    expect(screen.queryByTestId(`booking-barber-${BOOKING_IDS.MIN}`)).toBeNull();
    fireEvent.click(screen.getByTestId(`booking-barber-${BOOKING_IDS.AUNG}`));
    expect(screen.queryByTestId('booking-barber-cleared')).toBeNull();
  });
});

describe('add-staff-booking · booking drawer · closing', () => {
  it('Scenario: nothing typed — Close closes at once', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    await screen.findByTestId('booking-section-barber');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Scenario: edits typed — Close asks "Discard changes?"; Keep editing stays, Discard closes', async () => {
    answers();
    renderPos(<BookingDrawer onClose={onClose} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.hnin });
    fireEvent.change(screen.getByLabelText(/^Name for this booking/), {
      target: { value: 'Ko Phyo' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Discard changes?')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
