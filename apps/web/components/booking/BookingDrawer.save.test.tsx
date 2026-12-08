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

// add-staff-booking tasks 7.4 – 7.5 — the drawer's services, date and time and summary (AD-BKG-01 ·
// AD-CAL-05 · P3.BKG.04 · owner SB1): the picker and the quote's price, duration and buffer per item, the date
// strip with a full and a closed day, the start times. Save (task 7.6) is the next part.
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
beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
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
const open = () => renderPos(<BookingDrawer onClose={onClose} />, { me: BOOKING_PEOPLE.aung });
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
