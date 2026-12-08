// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@point/ui';

import {
  BOOKING_IDS,
  BOOKING_PEOPLE,
  SERVICES,
  createdOf,
  datesOf,
  quoteOf,
  quotedItem,
  slotsOf,
} from '../../test/booking-fixtures';
import { IDS, categoryOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-staff-booking tasks 7.4 – 7.6 — the drawer's services, date and time, summary and Save (AD-BKG-01 ·
// AD-CAL-05 · AD-FORM-04 · AD-NET-01 · AD-TOAST-01 · P3.BKG.04 · owner SB1): the picker and the quote's price,
// duration and buffer per item, the date strip with a full and a closed day, the start times, one manage
// token per submit kept across a lost reply, `slot_taken` with its next free times, `price_changed`, field
// errors under their field, and the saved booking closing the drawer with "Booking saved".
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingDrawer } = await import('./BookingDrawer');

const AUNG = BOOKING_IDS.AUNG;
const ITEM = IDS.HAIRCUT;
const ASK = `branch_id=${IDS.B3}&location_type=1&item=${ITEM}&employee_id=${AUNG}`;
const SLOTS_2PM = [
  ['2026-10-05T14:00:00+06:30', '2026-10-05T14:30:00+06:30'],
  ['2026-10-05T14:30:00+06:30', '2026-10-05T15:00:00+06:30'],
] as [string, string][];
const QUOTE = quoteOf([quotedItem(ITEM, 10_000, 30)]);
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
const onSaved = vi.fn<(booking: { id: string }) => void>();
beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  onSaved.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const answers = (routes: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [`GET /api/v1/services?branch_id=${IDS.B3}&limit=100`]: json(200, {
      items: SERVICES,
      next_cursor: null,
    }),
    'GET /api/v1/service-categories': json(200, { items: [categoryOf()] }),
    'POST /api/v1/prices/quote': json(200, QUOTE),
    [`GET /api/v1/availability/dates?${ASK}`]: json(200, datesOf()),
    [`GET /api/v1/availability/slots?${ASK}&date=2026-10-05`]: json(
      200,
      slotsOf('2026-10-05', SLOTS_2PM),
    ),
    ...routes,
  });
const posts = (path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url) === path && init?.method === 'POST');
const bodyOf = (call: Parameters<typeof fetch> | undefined) =>
  JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
const open = () =>
  renderPos(<BookingDrawer onClose={onClose} onSaved={onSaved} />, { me: BOOKING_PEOPLE.aung });
const addHaircut = async () => {
  fireEvent.click(screen.getByTestId('booking-add-service'));
  fireEvent.click(await screen.findByTestId(`booking-pick-${ITEM}`));
};
const fillCustomer = () => {
  fireEvent.change(screen.getByLabelText(/^Customer phone/), { target: { value: '09 7712 3456' } });
  fireEvent.change(screen.getByLabelText(/^Name for this booking/), { target: { value: 'Ma Su' } });
};
/** Ko Aung, Haircut, 2:00 PM — everything Save needs. */
const fillAll = async () => {
  fillCustomer();
  await addHaircut();
  fireEvent.click(await screen.findByRole('radio', { name: '2:00 PM' }));
};

describe('add-staff-booking · booking drawer · services', () => {
  it('Scenario: Ko Aung adds Haircut — price, duration and buffer of the quote, the total in the summary', async () => {
    answers();
    open();
    expect(screen.getByTestId('booking-summary').textContent).toBe('05/Oct/2026');
    await addHaircut();
    expect((await screen.findByTestId('booking-item-detail')).textContent).toBe(
      '10,000 Ks · 30 min · 0 min buffer',
    );
    await waitFor(() =>
      expect(screen.getByTestId('booking-summary').textContent).toBe('05/Oct/2026 · 10,000 Ks'),
    );
    expect(bodyOf(posts('/api/v1/prices/quote')[0])).toMatchObject({
      branch_id: IDS.B3,
      location_type: 1,
      date: '2026-10-05',
      employee_id: AUNG,
      items: [{ service_id: ITEM }],
    });
  });

  it('Scenario: an item is removed from the list', async () => {
    answers();
    open();
    await addHaircut();
    await screen.findByTestId('booking-item-0');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Haircut' }));
    expect(screen.queryByTestId('booking-item-0')).toBeNull();
  });

  it('Scenario: the picker offers each service of the branch in its category', async () => {
    answers();
    open();
    fireEvent.click(screen.getByTestId('booking-add-service'));
    const picker = await screen.findByTestId('booking-service-picker');
    expect(await within(picker).findByTestId(`booking-pick-${IDS.SHAVE}`)).toBeTruthy();
    expect(within(picker).getByRole('region', { name: 'Services' })).toBeTruthy();
  });
});

describe('add-staff-booking · booking drawer · date and time', { timeout: 10_000 }, () => {
  it('Scenario: until a service is chosen the section says what is missing', () => {
    answers();
    open();
    expect(screen.getByTestId('booking-date-wait').textContent).toBe(
      'Choose a barber and a service to see the available times.',
    );
  });

  it('Scenario: the strip shows a full and a closed day that cannot be chosen; the start times follow', async () => {
    answers();
    open();
    await addHaircut();
    const strip = await screen.findByTestId('booking-date-strip');
    expect(within(strip).getAllByRole('button')).toHaveLength(15);
    expect(
      (within(strip).getByTestId('booking-date-2026-10-06') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(within(strip).getByTestId('booking-date-2026-10-06').textContent).toContain('Full');
    expect(
      (within(strip).getByTestId('booking-date-2026-10-12') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(within(strip).getByTestId('booking-date-2026-10-12').textContent).toContain('Closed');
    expect(within(strip).getByTestId('booking-date-2026-10-05').getAttribute('aria-pressed')).toBe(
      'true',
    );
    const times = await screen.findAllByRole('radio', { name: /^\d+:\d+ [AP]M$/ });
    expect(times.map((time) => time.textContent)).toStrictEqual(['2:00 PM', '2:30 PM']);
  });

  it("Scenario: another day asks that day's times and clears the time chosen", async () => {
    answers({
      [`GET /api/v1/availability/slots?${ASK}&date=2026-10-07`]: json(
        200,
        slotsOf('2026-10-07', [['2026-10-07T10:00:00+06:30', '2026-10-07T10:30:00+06:30']]),
      ),
    });
    open();
    await addHaircut();
    fireEvent.click(await screen.findByRole('radio', { name: '2:00 PM' }));
    fireEvent.click(await screen.findByTestId('booking-date-2026-10-07'));
    expect(await screen.findByRole('radio', { name: '10:00 AM' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '10:00 AM' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(screen.getByTestId('booking-summary').textContent).toBe('07/Oct/2026 · 10,000 Ks');
  });

  it('Scenario: Ma Su at 2:00 PM — the summary reads date, start – end and the total', async () => {
    answers();
    open();
    await addHaircut();
    fireEvent.click(await screen.findByRole('radio', { name: '2:00 PM' }));
    await waitFor(() =>
      expect(screen.getByTestId('booking-summary').textContent).toBe(
        '05/Oct/2026 · 2:00 – 2:30 PM · 10,000 Ks',
      ),
    );
  });
});

describe('add-staff-booking · booking drawer · Save', { timeout: 10_000 }, () => {
  it('Scenario: Save sends the manage token and the total shown, shows "Booking saved" and opens the booking', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    answers({ 'POST /api/v1/bookings': json(201, createdOf()) });
    open();
    await fillAll();
    await waitFor(() =>
      expect(screen.getByTestId('booking-summary').textContent).toContain('10,000 Ks'),
    );
    fireEvent.click(screen.getByTestId('booking-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(onSaved.mock.calls[0]?.[0].id).toBe(BOOKING_IDS.BK_SU);
    const body = bodyOf(posts('/api/v1/bookings')[0]);
    expect(body).toMatchObject({
      branch_id: IDS.B3,
      location_type: 1,
      booked_employee_id: AUNG,
      starts_at: '2026-10-05T14:00:00+06:30',
      items: [{ service_id: ITEM }],
      phone: '09 7712 3456',
      customer_name: 'Ma Su',
      expected_total_amount: 10_000,
    });
    expect(String(body.manage_token)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body).not.toHaveProperty('home_address');
    expect(success).toHaveBeenCalledWith('Booking saved');
    // The link exists only in the answer: no element holds it (SB1).
    expect(document.body.textContent).not.toContain('point.test/booking');
  });

  it('Scenario: nothing chosen — Save sends nothing and every missing section asks', async () => {
    answers();
    open();
    fireEvent.click(screen.getByTestId('booking-save'));
    await waitFor(() =>
      expect(screen.getAllByText('This field is required.').length).toBeGreaterThan(1),
    );
    expect(posts('/api/v1/bookings')).toHaveLength(0);
  });

  it('Scenario: no reply — the second Save carries the same manage token and the 200 replay is the booking', async () => {
    let attempt = 0;
    // The price moved to 11,000: the quote read again after the refusal says so, as the server's does.
    const NEW_QUOTE = quoteOf([quotedItem(ITEM, 11_000, 30)]);
    answers({
      'POST /api/v1/prices/quote': () => json(200, attempt === 0 ? QUOTE : NEW_QUOTE),
      'POST /api/v1/bookings': () => {
        attempt += 1;
        if (attempt === 1) throw new TypeError('Failed to fetch');
        return json(200, createdOf(), { 'Idempotent-Replayed': 'true' });
      },
    });
    open();
    await fillAll();
    fireEvent.click(screen.getByTestId('booking-save'));
    expect(await screen.findByTestId('booking-alert')).toBeTruthy();
    fireEvent.click(screen.getByTestId('booking-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [first, second] = posts('/api/v1/bookings').map(bodyOf);
    expect(second?.manage_token).toBe(first?.manage_token);
  });

  it('Scenario: the time was just taken — every choice kept, the three free times, 2:30 PM sets the time with no new lookup', async () => {
    answers({
      'POST /api/v1/bookings': json(
        409,
        problem(409, 'slot_taken', {
          errors: [
            {
              field: 'starts_at',
              code: 'slot_taken',
              params: {
                next_free: [
                  '2026-10-05T13:30:00+06:30',
                  '2026-10-05T14:30:00+06:30',
                  '2026-10-05T14:45:00+06:30',
                ],
              },
            },
          ],
        }),
      ),
    });
    open();
    await fillAll();
    fireEvent.click(screen.getByTestId('booking-save'));
    const alert = await screen.findByTestId('booking-slot-taken');
    expect(within(alert).getByText('This time was just taken.')).toBeTruthy();
    expect(
      within(alert)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toStrictEqual(['1:30 PM', '2:30 PM', '2:45 PM', 'Pick another barber']);
    expect((screen.getByLabelText(/^Customer phone/) as HTMLInputElement).value).toBe(
      '09 7712 3456',
    );
    expect((screen.getByLabelText(/^Name for this booking/) as HTMLInputElement).value).toBe(
      'Ma Su',
    );
    expect(screen.getByTestId('booking-item-0')).toBeTruthy();
    const slotReads = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/availability/slots'),
    ).length;
    fireEvent.click(within(alert).getByRole('button', { name: '2:30 PM' }));
    expect(screen.queryByTestId('booking-slot-taken')).toBeNull();
    expect(screen.getByRole('radio', { name: '2:30 PM' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/availability/slots')),
    ).toHaveLength(slotReads);
    // The refusal freed the token: the next Save is a new submit.
    fireEvent.click(screen.getByTestId('booking-save'));
    await waitFor(() => expect(posts('/api/v1/bookings')).toHaveLength(2));
    const [first, second] = posts('/api/v1/bookings').map(bodyOf);
    expect(second?.manage_token).not.toBe(first?.manage_token);
    expect(second?.starts_at).toBe('2026-10-05T14:30:00+06:30');
  });

  it('Scenario: the price changed — the new total shows and a second Save sends it', async () => {
    let attempt = 0;
    // The price moved to 11,000: the quote read again after the refusal says so, as the server's does.
    const NEW_QUOTE = quoteOf([quotedItem(ITEM, 11_000, 30)]);
    answers({
      'POST /api/v1/prices/quote': () => json(200, attempt === 0 ? QUOTE : NEW_QUOTE),
      'POST /api/v1/bookings': () => {
        attempt += 1;
        return attempt === 1
          ? json(
              409,
              problem(409, 'price_changed', {
                context: { quote: NEW_QUOTE },
              }),
            )
          : json(201, createdOf());
      },
    });
    open();
    await fillAll();
    await waitFor(() =>
      expect(screen.getByTestId('booking-summary').textContent).toContain('10,000 Ks'),
    );
    fireEvent.click(screen.getByTestId('booking-save'));
    expect((await screen.findByTestId('booking-alert')).textContent).toContain('The price changed');
    await waitFor(() =>
      expect(screen.getByTestId('booking-summary').textContent).toContain('11,000 Ks'),
    );
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('booking-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(bodyOf(posts('/api/v1/bookings')[1])).toMatchObject({ expected_total_amount: 11_000 });
  });

  it('Scenario: a field error lands under its section and the choices stay', async () => {
    answers({
      'POST /api/v1/bookings': json(
        422,
        problem(422, 'service_inactive', {
          errors: [{ field: 'items[0].service_id', code: 'service_inactive' }],
        }),
      ),
    });
    open();
    await fillAll();
    fireEvent.click(screen.getByTestId('booking-save'));
    const section = await screen.findByTestId('booking-section-services');
    await waitFor(() =>
      expect(within(section).getByText('This service is switched off.')).toBeTruthy(),
    );
    expect(screen.queryByTestId('booking-alert')).toBeNull();
    expect(screen.getByTestId('booking-item-0')).toBeTruthy();
  });

  it('Scenario: another refusal is the alert at the top', async () => {
    answers({ 'POST /api/v1/bookings': json(422, problem(422, 'outside_window')) });
    open();
    await fillAll();
    fireEvent.click(screen.getByTestId('booking-save'));
    expect((await screen.findByTestId('booking-alert')).textContent).toContain(
      'outside the allowed dates',
    );
  });
});
