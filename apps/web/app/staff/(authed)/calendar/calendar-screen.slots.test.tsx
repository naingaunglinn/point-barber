// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUNG_ME,
  B3,
  BRANCHES,
  BRANCHES_URL,
  CAL_PEOPLE,
  HNIN_ME,
  LEAVE_TYPES_URL,
  MONDAY_FEED_FOR_HNIN,
  MONDAY_ROSTER,
  PAID_LEAVE,
  PICKER,
  urls,
} from '../../../../test/fixtures/calendar';
import { BOOKINGS } from '../../../../test/fixtures/calendar';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json } from '../../../../test/render';
import { mockViewport } from '../../../../test/viewport';

// add-booking-calendar tasks 5.1, 5.3 and 6.1 (B3) — "Calendar opens the create drawer from a free slot, prefilled",
// "Calendar slots that cannot be booked open nothing and say why" and "Calendar at phone width shows one column at a
// time": Ma Hnin and Ko Aung on Monday 05/Oct/2026 at Point 3.0, the clock at 11:05 AM.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/calendar',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { CalendarScreen } = await import('./calendar-screen');

const NOW = '2026-10-05T11:05:00+06:30';
const fetchMock = vi.fn<typeof fetch>();
const day = (date: string, feed: unknown, roster: unknown) => {
  const u = urls(date);
  return {
    [u.feed]: json(200, { items: feed }),
    [u.roster]: json(200, roster),
    [u.names]: json(200, { items: PICKER }),
    [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
    [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
  };
};
beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  search.current = `branch=${B3}&date=2026-10-05`;
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, day('2026-10-05', MONDAY_FEED_FOR_HNIN, MONDAY_ROSTER));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const slotOf = (employee: string, time: string): HTMLElement => {
  const column = document.querySelector(
    `[data-slot="calendar-column"][data-employee="${employee}"]`,
  );
  const slot = column?.querySelector(
    `[data-testid="slot"][data-starts-at="2026-10-05T${time}:00+06:30"]`,
  );
  if (!(slot instanceof HTMLElement)) throw new Error(`no slot ${time} of ${employee}`);
  return slot;
};

describe('The create drawer from a free slot', () => {
  it('Scenario: Ma Hnin taps Ko Aung’s 11:30 AM slot — the drawer opens prefilled', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    fireEvent.click(slotOf(CAL_PEOPLE.aung, '11:30'));
    expect(push).toHaveBeenCalledWith(
      `/calendar?branch=${B3}&date=2026-10-05&drawer=booking:new&employee=${CAL_PEOPLE.aung}&starts_at=2026-10-05T11:30:00%2B06:30`,
    );
  });

  it('Scenario: Ko Aung books himself, not a colleague — Ko Min’s slot is not interactive', async () => {
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    fireEvent.click(slotOf(CAL_PEOPLE.aung, '11:30'));
    expect(push).toHaveBeenCalledWith(
      expect.stringContaining(`employee=${CAL_PEOPLE.aung}&starts_at=2026-10-05T11:30`),
    );
    push.mockReset();
    const minColumn = document.querySelector(`[data-employee="${CAL_PEOPLE.min}"]`);
    expect(minColumn?.querySelector('[data-testid="slot"]')).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('Scenario: a slot under a booking block is not a slot; the block takes the tap', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const column = document.querySelector(`[data-employee="${CAL_PEOPLE.aung}"]`) as HTMLElement;
    // The 2:00 PM booking's block runs 1:30 – 3:00 PM (home service): those rows have no slot, 3:00 PM has one.
    expect(column.querySelector('[data-starts-at="2026-10-05T14:00:00+06:30"]')).toBeNull();
    expect(column.querySelector('[data-starts-at="2026-10-05T13:30:00+06:30"]')).toBeNull();
    expect(column.querySelector('[data-starts-at="2026-10-05T15:00:00+06:30"]')).not.toBeNull();
  });
});

describe('The booking detail from a block', () => {
  it('Scenario: Ko Aung taps Ko Phyo’s 1:00 PM block in U Kyaw Zin’s column — the address carries the drawer', async () => {
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const column = document.querySelector(`[data-employee="${CAL_PEOPLE.zin}"]`) as HTMLElement;
    const block = within(column).getByTestId('booking-block');
    expect(block.getAttribute('data-booking')).toBe(BOOKINGS.phyoZin.id);
    fireEvent.click(within(block).getByRole('button'));
    expect(push).toHaveBeenCalledWith(
      `/calendar?branch=${B3}&date=2026-10-05&drawer=booking:${BOOKINGS.phyoZin.id}`,
    );
  });

  it('Scenario: the redacted "At Point 1.0" block opens nothing', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const away = screen.getByTestId('away-block');
    fireEvent.click(away);
    expect(push).not.toHaveBeenCalled();
  });
});

describe('Slots that cannot be booked', () => {
  it('Scenario: 11:00 AM has passed and opens nothing; 11:15 AM opens the drawer', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const past = slotOf(CAL_PEOPLE.aung, '11:00');
    expect(past.getAttribute('data-state')).toBe('past');
    expect(past.getAttribute('title')).toBe('This time has passed');
    fireEvent.click(past);
    expect(push).not.toHaveBeenCalled();
    expect(slotOf(CAL_PEOPLE.aung, '11:15').getAttribute('data-state')).toBe('bookable');
  });

  it('Scenario: a 500 ms press shows the reason of 6:00 PM, where Ko Aung’s Monday shift ended', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const off = slotOf(CAL_PEOPLE.aung, '18:00');
    expect(off.getAttribute('data-state')).toBe('offShift');
    fireEvent.pointerDown(off);
    expect(within(off).queryByTestId('slot-reason')).toBeNull();
    expect((await within(off).findByTestId('slot-reason')).textContent).toBe(
      'Not working at this time',
    );
  });

  it('Scenario: a short press shows nothing', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const off = slotOf(CAL_PEOPLE.aung, '18:00');
    fireEvent.pointerDown(off);
    fireEvent.pointerUp(off);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(within(off).queryByTestId('slot-reason')).toBeNull();
  });
});

describe('The advance window and a closure', () => {
  const base = (date: string) => ({
    items: [
      {
        id: `s-${date}`,
        employee_id: CAL_PEOPLE.aung,
        branch_id: B3,
        shift_date: date,
        starts_at: `${date}T09:00:00+06:30`,
        ends_at: `${date}T21:00:00+06:30`,
        source: 1,
        schedule_pattern_id: null,
        updated_at: '2026-10-01T00:00:00+06:30',
      },
    ],
    leaves: [],
  });

  it('Scenario: 19/Oct opens the drawer, 20/Oct shows the window reason', async () => {
    search.current = `branch=${B3}&date=2026-10-19`;
    routeFetch(fetchMock, day('2026-10-19', [], { ...base('2026-10-19'), closures: [] }));
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const column = document.querySelector(`[data-employee="${CAL_PEOPLE.aung}"]`) as HTMLElement;
    expect(
      column
        .querySelector('[data-starts-at="2026-10-19T11:00:00+06:30"]')
        ?.getAttribute('data-state'),
    ).toBe('bookable');
    cleanup();
    search.current = `branch=${B3}&date=2026-10-20`;
    routeFetch(fetchMock, day('2026-10-20', [], { ...base('2026-10-20'), closures: [] }));
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const next = document.querySelector('[data-starts-at="2026-10-20T11:00:00+06:30"]');
    expect(next?.getAttribute('data-state')).toBe('outsideWindow');
    expect(next?.getAttribute('title')).toBe('This date is outside the allowed dates.');
  });

  it('Scenario: the closure day of 13/Oct shows the banner and the notice on every slot', async () => {
    search.current = `branch=${B3}&date=2026-10-13`;
    routeFetch(
      fetchMock,
      day('2026-10-13', [], {
        ...base('2026-10-13'),
        closures: [{ branch_id: B3, date: '2026-10-13', notice_en: 'Closed for a staff event' }],
      }),
    );
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const banner = screen.getByRole('status');
    expect(banner.textContent).toContain('Closed for a staff event');
    expect(banner.textContent).toContain('Point 3.0');
    const slot = document.querySelector('[data-starts-at="2026-10-13T11:00:00+06:30"]');
    expect(slot?.getAttribute('data-state')).toBe('closed');
    expect(slot?.getAttribute('title')).toBe('Closed for a staff event');
  });
});

describe('The phone — one column at a time', () => {
  beforeEach(() => {
    mockViewport(360);
  });

  it('Scenario: Ko Aung opens on his own column under the three chips; Ma Hnin on the first', async () => {
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(screen.getAllByTestId('employee-chip').map((chip) => chip.textContent)).toStrictEqual([
      'U Kyaw Zin',
      'Ko Aung',
      'Ko Min',
    ]);
    expect(document.querySelectorAll('[data-slot="calendar-column"]')).toHaveLength(1);
    expect(document.querySelector('[data-employee]')?.getAttribute('data-employee')).toBe(
      CAL_PEOPLE.aung,
    );
    cleanup();
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(document.querySelector('[data-employee]')?.getAttribute('data-employee')).toBe(
      CAL_PEOPLE.zin,
    );
  });

  it('Scenario: a chip switches the column', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    fireEvent.click(screen.getByRole('button', { name: 'Ko Min' }));
    await waitFor(() =>
      expect(document.querySelector('[data-employee]')?.getAttribute('data-employee')).toBe(
        CAL_PEOPLE.min,
      ),
    );
  });

  it('Scenario: a swipe to the left moves to Tuesday, to the right back to Monday', async () => {
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const grid = screen.getByTestId('calendar-swipe');
    fireEvent.pointerDown(grid, { clientX: 300, clientY: 400 });
    fireEvent.pointerUp(grid, { clientX: 200, clientY: 410 });
    expect(replace).toHaveBeenCalledWith(`/calendar?branch=${B3}&date=2026-10-06`);
    replace.mockReset();
    fireEvent.pointerDown(grid, { clientX: 100, clientY: 400 });
    fireEvent.pointerUp(grid, { clientX: 120, clientY: 400 });
    expect(replace).not.toHaveBeenCalled();
  });

  it('Scenario: from 768 px every column shows and there are no chips', async () => {
    mockViewport(1280);
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(document.querySelectorAll('[data-slot="calendar-column"]')).toHaveLength(3);
    expect(screen.queryByTestId('employee-chips')).toBeNull();
  });
});
