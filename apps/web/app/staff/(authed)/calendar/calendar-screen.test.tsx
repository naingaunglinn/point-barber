// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LeaveStatus } from '@point/shared';

import {
  AUNG_ME,
  B3,
  BOOKINGS,
  BRANCHES,
  BRANCHES_URL,
  CAL_PEOPLE,
  HNIN_ME,
  LEAVE_TYPES_URL,
  MONDAY_FEED_FOR_HNIN,
  MONDAY_ROSTER,
  PAID_LEAVE,
  PICKER,
  THIDA_ME,
  TUESDAY_ROSTER,
  urls,
} from '../../../../test/calendar-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';
import { mockViewport } from '../../../../test/viewport';

// add-booking-calendar tasks 3.3 – 3.5 and 4.1 – 4.5 (B1 · B2) — "Calendar day view …", "Calendar menu entry and
// address" and the page guard (AD-PERM-02 · AD-CAL-01 · AD-STATE-01 … 04): Ma Hnin's Monday at Point 3.0 with the
// clock at 11:05 AM, the 403 for a person without any booking code, the current-time line on today only, the
// leave and away blocks, the empty day and the failed read.
const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/calendar',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { CalendarScreen } = await import('./calendar-screen');

const NOW = '2026-10-05T11:05:00+06:30';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  replace.mockReset();
  search.current = `branch=${B3}&date=2026-10-05`;
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const monday = (feed: unknown = MONDAY_FEED_FOR_HNIN, roster: unknown = MONDAY_ROSTER) => {
  const u = urls('2026-10-05');
  routeFetch(fetchMock, {
    [u.feed]: json(200, { items: feed }),
    [u.roster]: json(200, roster),
    [u.names]: json(200, { items: PICKER }),
    [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
    [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
  });
};
const headers = () =>
  [...document.querySelectorAll('[data-slot="calendar-column-header"]')].map(
    (cell) => cell.textContent,
  );

describe('The Day view — who may open it', () => {
  it('Scenario: Ma Thida holds no booking code — the 403 page and no request at all', async () => {
    monday();
    renderPos(<CalendarScreen />, { me: THIDA_ME, now: NOW });
    await screen.findByTestId('refused-page');
    expect(requests().filter((request) => request.includes('/calendar/'))).toStrictEqual([]);
  });
});

describe('The Day view — Ma Hnin on Monday 05/Oct/2026 at Point 3.0', () => {
  it('Scenario: three columns in employee-code order over 9:00 AM – 9:00 PM, 48 rows', async () => {
    monday();
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(headers()).toStrictEqual(['U Kyaw Zin', 'Ko Aung', 'Ko Min']);
    const column = document.querySelector('[data-slot="calendar-column"]') as HTMLElement;
    expect(column.style.height).toContain('* 48');
    expect(screen.getByTestId('calendar-date').textContent).toContain('Point 3.0');
    expect(screen.getAllByText(/^9:00 AM$/).length).toBeGreaterThan(0);
  });

  it('Scenario: the three bookings of Point 3.0 are blocks, U Kyaw Zin’s B1 booking is "At Point 1.0"', async () => {
    monday();
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const blocks = screen.getAllByTestId('booking-block');
    expect(blocks).toHaveLength(3);
    expect(blocks.map((block) => block.getAttribute('data-booking')).sort()).toStrictEqual(
      [BOOKINGS.su.id, BOOKINGS.phyoZin.id, BOOKINGS.phyoHome.id].sort(),
    );
    const away = screen.getByTestId('away-block');
    expect(away.textContent).toBe('At Point 1.0');
    // Redacted: text, never a control.
    expect(away.tagName).not.toBe('BUTTON');
    // The home booking carries its two flags and the lighter hatched extension.
    const home = document.querySelector(`[data-booking="${BOOKINGS.phyoHome.id}"]`) as HTMLElement;
    expect(within(home).getByRole('img', { name: 'Home service' })).toBeTruthy();
    expect(within(home).getByRole('img', { name: 'Online booking' })).toBeTruthy();
  });

  it('Scenario: today at 11:05 AM — one current-time line; Tuesday has none', async () => {
    monday();
    const view = renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(screen.getAllByTestId('now-line')).toHaveLength(1);
    view.unmount();

    search.current = `branch=${B3}&date=2026-10-06`;
    const u = urls('2026-10-06');
    routeFetch(fetchMock, {
      [u.feed]: json(200, { items: [] }),
      [u.roster]: json(200, TUESDAY_ROSTER),
      [u.names]: json(200, { items: PICKER }),
      [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
      [BRANCHES_URL]: json(200, { items: [BRANCHES.B3] }),
    });
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(screen.queryByTestId('now-line')).toBeNull();
  });

  it('Scenario: leave — Ko Min’s pending afternoon is flagged, Ko Aung’s approved day is not', async () => {
    const leaves = [
      {
        leave_id: '0199a3f2-0000-7000-800d-000000000001',
        employee_id: CAL_PEOPLE.min,
        start_at: '2026-10-05T14:00:00+06:30',
        end_at: '2026-10-05T18:00:00+06:30',
        status: LeaveStatus.PENDING,
        leave_type_id: PAID_LEAVE.id,
      },
      {
        leave_id: '0199a3f2-0000-7000-800d-000000000002',
        employee_id: CAL_PEOPLE.aung,
        start_at: '2026-10-05T09:00:00+06:30',
        end_at: '2026-10-05T18:00:00+06:30',
        status: LeaveStatus.APPROVED,
        leave_type_id: PAID_LEAVE.id,
      },
    ];
    monday([], { ...MONDAY_ROSTER, leaves });
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const blocks = screen.getAllByTestId('leave-block');
    expect(blocks).toHaveLength(2);
    expect(blocks.every((block) => block.textContent?.includes('Paid leave'))).toBe(true);
    expect(blocks.filter((block) => /pending/i.test(block.textContent ?? ''))).toHaveLength(1);
  });

  it('Scenario: a barber with booking.view only reads the same day', async () => {
    monday();
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(screen.getAllByTestId('booking-block')).toHaveLength(3);
  });
});

describe('The Day view — the address, the empty day and a failed read', () => {
  it('Scenario: the previous day, next day and Today buttons move the date in the address', async () => {
    monday();
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    fireEvent.click(screen.getByTestId('calendar-next'));
    fireEvent.click(screen.getByTestId('calendar-prev'));
    fireEvent.click(screen.getByTestId('calendar-today'));
    expect(replace.mock.calls.map(([url]) => url)).toStrictEqual([
      `/calendar?branch=${B3}&date=2026-10-06`,
      `/calendar?branch=${B3}&date=2026-10-04`,
      `/calendar?branch=${B3}&date=2026-10-05`,
    ]);
  });

  it('Scenario: no address at all — the branch and today are written into it', async () => {
    search.current = '';
    monday();
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(replace).toHaveBeenCalledWith(`/calendar?branch=${B3}&date=2026-10-05`);
  });

  it('Scenario: nobody works and nothing is booked — the empty day states the branch and the date', async () => {
    monday([], { items: [], leaves: [], closures: [] });
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    expect(await screen.findByText(/Point 3\.0/, { selector: 'h2, h3, p, div' })).toBeTruthy();
    expect(screen.queryByTestId('calendar-grid')).toBeNull();
  });

  it('Scenario: the feed fails — the error state with Retry, no grid', async () => {
    const u = urls('2026-10-05');
    routeFetch(fetchMock, {
      [u.feed]: json(500, problem(500, 'internal_error')),
      [u.roster]: json(200, MONDAY_ROSTER),
      [u.names]: json(200, { items: PICKER }),
      [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
      [BRANCHES_URL]: json(200, { items: [BRANCHES.B3] }),
    });
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
    expect(screen.queryByTestId('calendar-grid')).toBeNull();
  });
});
