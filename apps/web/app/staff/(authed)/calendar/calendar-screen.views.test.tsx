// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BookingStatus,
  type CalendarBookingDto,
  type Grant,
  type LeaveBlock,
  LeaveStatus,
  type MeResponse,
  ScopeType,
} from '@point/shared';

import {
  AUNG_ME,
  B1,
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
  urls,
  variantOf,
} from '../../../../test/fixtures/calendar';
import { meOf } from '../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';
import { mockViewport } from '../../../../test/viewport';

// add-booking-calendar-views tasks 2.1 – 2.6 — the view switch and its address, the Week view of Ko Aung, the
// Barber view of U Kyaw Zin as himself and as Ko Zaw, the List view, the filters and the states (spec "Calendar view
// switch …", "… week view …", "… barber view …", "… list view …", "… barber and status filters", "… loading and
// error states"): Monday 05/Oct/2026 at Point 3.0, the clock at 11:05 AM.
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
const AUNG = CAL_PEOPLE.aung;
const ZIN = CAL_PEOPLE.zin;
const MIN = CAL_PEOPLE.min;
const ZAW = '0199a3f2-0000-7000-8003-00000000e006';
const fetchMock = vi.fn<typeof fetch>();

const at = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const grant = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});
const SETTINGS = { 'booking.advance_window_days': 14, 'booking.slot_interval_minutes': 15 };
/** U Kyaw Zin: a Barber at Point 1.0 and Point 3.0 — booking.view at both. */
const ZIN_ME: MeResponse = meOf({
  employee: { ...meOf().employee, id: ZIN, employee_code: 'E001', name_en: 'U Kyaw Zin' },
  grants: [grant('booking.view', B1), grant('booking.view', B3)],
  branches_in_scope: [BRANCHES.B1, BRANCHES.B3],
  settings: SETTINGS,
});
/** Ko Zaw: the Manager of Point 1.0 only — Point 3.0 is outside his read scope. */
const ZAW_ME: MeResponse = meOf({
  employee: { ...meOf().employee, id: ZAW, employee_code: 'E006', name_en: 'Ko Zaw' },
  grants: ['view', 'create', 'update', 'delete'].map((code) => grant(`booking.${code}`, B1)),
  branches_in_scope: [BRANCHES.B1],
  settings: SETTINGS,
});

const shift = (employee: string, branch: string, date: string, from: string, to: string) => ({
  id: `0199a3f2-0000-7000-8004-${employee.slice(-6)}${date.slice(-2)}${branch.slice(-2)}`
    .padEnd(36, '0')
    .slice(0, 36),
  employee_id: employee,
  branch_id: branch,
  shift_date: date,
  starts_at: at(from, date),
  ends_at: at(to, date),
  source: 1,
  schedule_pattern_id: null,
  updated_at: '2026-10-01T00:00:00+06:30',
});
const DAYS = ['05', '06', '07', '08', '09', '10', '11'].map((d) => `2026-10-${d}`);
/** Ko Aung's week of 05 – 11 Oct: the Monday variant, the base shifts Tuesday – Sunday. */
const AUNG_WEEK_ROSTER = {
  items: DAYS.map((date, index) => shift(AUNG, B3, date, '09:00', index === 0 ? '18:00' : '21:00')),
  leaves: [
    {
      leave_id: '0199a3f2-0000-7000-800d-000000000007',
      employee_id: AUNG,
      leave_type_id: PAID_LEAVE.id,
      start_at: at('09:00', '2026-10-07'),
      end_at: at('21:00', '2026-10-07'),
      status: LeaveStatus.APPROVED,
    } satisfies LeaveBlock,
  ],
  closures: [],
};
const AUNG_TUESDAY: CalendarBookingDto = variantOf(BOOKINGS.su, {
  id: '0199a3f2-0000-7000-800c-0000000000a9',
  starts_at: at('09:00', '2026-10-06'),
  ends_at: at('09:30', '2026-10-06'),
  block_starts_at: at('09:00', '2026-10-06'),
  block_ends_at: at('09:30', '2026-10-06'),
});
const AUNG_WEEK_FEED = [BOOKINGS.su, BOOKINGS.phyoHome, AUNG_TUESDAY];

const routes = (date: string, feed: unknown, roster: unknown) => {
  const u = urls(date);
  return {
    [u.feed]: json(200, { items: feed }),
    [u.roster]: json(200, roster),
    [u.names]: json(200, { items: PICKER }),
    [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
    [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
  };
};
const WEEK = `from=2026-10-05&to=2026-10-11`;
const weekRoutes = (
  feed: unknown = AUNG_WEEK_FEED,
  roster: unknown = AUNG_WEEK_ROSTER,
  namesDate = '2026-10-05',
) => ({
  [`GET /api/v1/calendar/bookings?branch_id=${B3}&employee_id=${AUNG}&${WEEK}`]: json(200, {
    items: feed,
  }),
  [`GET /api/v1/schedule/shifts?branch_id=${B3}&employee_id=${AUNG}&${WEEK}`]: json(200, roster),
  [urls(namesDate).names]: json(200, { items: PICKER }),
  [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
  [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
});
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);

beforeEach(() => {
  push.mockReset();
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

describe('The view switch and the address', () => {
  it('Scenario: Ma Hnin chooses Week — the address carries view=week and the employee of the first column', async () => {
    routeFetch(fetchMock, routes('2026-10-05', MONDAY_FEED_FOR_HNIN, MONDAY_ROSTER));
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(screen.getByTestId('view-day').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('view-week'));
    expect(replace).toHaveBeenCalledWith(
      `/calendar?branch=${B3}&date=2026-10-05&view=week&employee=${ZIN}`,
    );
  });

  it('Scenario: the new tab opens Ko Aung’s week from the address, Week selected', async () => {
    search.current = `branch=${B3}&date=2026-10-05&view=week&employee=${AUNG}`;
    routeFetch(fetchMock, weekRoutes());
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('week-view');
    expect(screen.getByTestId('view-week').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('calendar-employee').textContent).toBe('Ko Aung');
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('The Week view — Ko Aung, 05 – 11 Oct 2026', () => {
  beforeEach(() => {
    search.current = `branch=${B3}&date=2026-10-05&view=week&employee=${AUNG}`;
    routeFetch(fetchMock, weekRoutes());
  });

  it('Scenario: seven columns Mon 05 … Sun 11, the blocks and the Paid leave, one feed and one roster request', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('week-view');
    const dates = screen
      .getAllByTestId('range-heading')
      .map((cell) => cell.getAttribute('data-date'));
    expect(dates).toStrictEqual(DAYS);
    const column = (date: string) =>
      document.querySelector(`[data-slot="calendar-column"][data-date="${date}"]`) as HTMLElement;
    expect(within(column('2026-10-05')).getAllByTestId('booking-block')).toHaveLength(2);
    expect(within(column('2026-10-06')).getAllByTestId('booking-block')).toHaveLength(1);
    expect(within(column('2026-10-07')).getByText('Paid leave')).toBeTruthy();
    const mine = requests();
    expect(mine.filter((request) => request.includes('/calendar/bookings'))).toStrictEqual([
      `GET /api/v1/calendar/bookings?branch_id=${B3}&employee_id=${AUNG}&${WEEK}`,
    ]);
    expect(mine.filter((request) => request.includes('/schedule/shifts'))).toStrictEqual([
      `GET /api/v1/schedule/shifts?branch_id=${B3}&employee_id=${AUNG}&${WEEK}`,
    ]);
  });

  it('Scenario: Next moves by 7 days — Monday 12/Oct', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('week-view');
    fireEvent.click(screen.getByTestId('calendar-next'));
    expect(replace).toHaveBeenCalledWith(
      `/calendar?branch=${B3}&date=2026-10-12&view=week&employee=${AUNG}`,
    );
  });

  it('Scenario: Sunday 11/Oct is the same week; Monday 12/Oct is Mon 12 … Sun 18', async () => {
    search.current = `branch=${B3}&date=2026-10-11&view=week&employee=${AUNG}`;
    routeFetch(fetchMock, weekRoutes(AUNG_WEEK_FEED, AUNG_WEEK_ROSTER, '2026-10-11'));
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('week-view');
    expect(screen.getAllByTestId('range-heading')[0]?.getAttribute('data-date')).toBe('2026-10-05');
    expect(screen.getAllByTestId('range-heading')[6]?.getAttribute('data-date')).toBe('2026-10-11');
    cleanup();
    const next = (date: string) => `from=${date}&to=2026-10-18`;
    search.current = `branch=${B3}&date=2026-10-12&view=week&employee=${AUNG}`;
    routeFetch(fetchMock, {
      ...weekRoutes(AUNG_WEEK_FEED, AUNG_WEEK_ROSTER, '2026-10-12'),
      [`GET /api/v1/calendar/bookings?branch_id=${B3}&employee_id=${AUNG}&${next('2026-10-12')}`]:
        json(200, { items: [] }),
      [`GET /api/v1/schedule/shifts?branch_id=${B3}&employee_id=${AUNG}&${next('2026-10-12')}`]:
        json(200, {
          items: ['12', '13', '14', '15', '16', '17', '18'].map((d) =>
            shift(AUNG, B3, `2026-10-${d}`, '09:00', '21:00'),
          ),
          leaves: [],
          closures: [],
        }),
    });
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('week-view');
    const headings = screen.getAllByTestId('range-heading');
    expect(headings[0]?.getAttribute('data-date')).toBe('2026-10-12');
    expect(headings[6]?.getAttribute('data-date')).toBe('2026-10-18');
  });

  it('Scenario: a failed week shows the error with Retry and keeps the view and the employee', async () => {
    routeFetch(fetchMock, {
      ...weekRoutes(),
      [`GET /api/v1/calendar/bookings?branch_id=${B3}&employee_id=${AUNG}&${WEEK}`]: json(
        500,
        problem(500, 'internal_error'),
      ),
    });
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
    expect(screen.queryByTestId('week-view')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('view-week').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('The Barber view — U Kyaw Zin across Point 1.0 and Point 3.0', () => {
  const ZIN_SHIFTS = {
    items: [
      shift(ZIN, B1, '2026-10-05', '09:00', '11:00'),
      shift(ZIN, B3, '2026-10-05', '12:00', '18:00'),
    ],
    leaves: [],
    closures: [],
  };
  const barberRoutes = (feed: unknown) => ({
    [`GET /api/v1/calendar/bookings?employee_id=${ZIN}&from=2026-10-05&to=2026-10-05`]: json(200, {
      items: feed,
    }),
    [`GET /api/v1/schedule/shifts?employee_id=${ZIN}&from=2026-10-05&to=2026-10-05`]: json(
      200,
      ZIN_SHIFTS,
    ),
    'GET /api/v1/employees/pickable?date=2026-10-05': json(200, { items: PICKER }),
    [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
    [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
  });
  beforeEach(() => {
    search.current = `branch=${B3}&date=2026-10-05&employee=${ZIN}&scope=all`;
  });

  it('Scenario: his own read — two labelled shifts, two labelled blocks, both interactive; no branch_id sent', async () => {
    routeFetch(fetchMock, barberRoutes([BOOKINGS.zinB1Whole, BOOKINGS.phyoZin]));
    renderPos(<CalendarScreen />, { me: ZIN_ME, now: NOW });
    await screen.findByTestId('barber-view');
    expect(screen.getAllByTestId('shift-label').map((label) => label.textContent)).toStrictEqual([
      'Point 1.0',
      'Point 3.0',
    ]);
    const blocks = screen.getAllByTestId('booking-block');
    expect(
      blocks.map((block) => within(block).getByTestId('block-branch').textContent),
    ).toStrictEqual(['Point 1.0', 'Point 3.0']);
    for (const block of blocks) expect(within(block).getByRole('button')).toBeTruthy();
    expect(requests().every((request) => !request.includes('branch_id'))).toBe(true);
    expect(screen.queryByTestId('off-shift')).toBeNull();
  });

  it('Scenario: Ko Zaw reads the same day — Ma Su’s block whole, the Point 3.0 booking a hatched "At Point 3.0" that is not a control', async () => {
    const redacted = {
      ...BOOKINGS.zinB1Redacted,
      branch_id: B3,
      block_starts_at: at('13:00'),
      block_ends_at: at('13:15'),
    };
    routeFetch(fetchMock, barberRoutes([BOOKINGS.zinB1Whole, redacted]));
    renderPos(<CalendarScreen />, { me: ZAW_ME, now: NOW });
    await screen.findByTestId('barber-view');
    expect(screen.getAllByTestId('booking-block')).toHaveLength(1);
    const away = screen.getByTestId('away-block');
    expect(away.textContent).toBe('At Point 3.0');
    expect(away.tagName).not.toBe('BUTTON');
  });

  it('Scenario: his week — seven columns, Monday has the blocks, Tuesday – Sunday are empty', async () => {
    search.current = `branch=${B3}&date=2026-10-05&view=week&employee=${ZIN}&scope=all`;
    routeFetch(fetchMock, {
      [`GET /api/v1/calendar/bookings?employee_id=${ZIN}&${WEEK}`]: json(200, {
        items: [BOOKINGS.zinB1Whole, BOOKINGS.phyoZin],
      }),
      [`GET /api/v1/schedule/shifts?employee_id=${ZIN}&${WEEK}`]: json(200, ZIN_SHIFTS),
      'GET /api/v1/employees/pickable?date=2026-10-05': json(200, { items: PICKER }),
      [LEAVE_TYPES_URL]: json(200, { items: [PAID_LEAVE] }),
      [BRANCHES_URL]: json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
    });
    renderPos(<CalendarScreen />, { me: ZIN_ME, now: NOW });
    await screen.findByTestId('barber-view');
    expect(screen.getAllByTestId('range-heading')).toHaveLength(7);
    expect(screen.getAllByTestId('booking-block')).toHaveLength(2);
    const tuesday = document.querySelector(
      '[data-slot="calendar-column"][data-date="2026-10-06"]',
    ) as HTMLElement;
    expect(within(tuesday).queryAllByTestId('column-entry')).toHaveLength(0);
  });

  it('Scenario: the list of the Barber view — U Kyaw Zin 2 rows with branch names, Ko Zaw 1 row', async () => {
    search.current = `branch=${B3}&date=2026-10-05&view=list&employee=${ZIN}&scope=all`;
    routeFetch(fetchMock, barberRoutes([BOOKINGS.zinB1Whole, BOOKINGS.phyoZin]));
    const own = renderPos(<CalendarScreen />, { me: ZIN_ME, now: NOW });
    await screen.findByTestId('calendar-list');
    const rows = () => screen.getAllByRole('row').slice(1);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]?.textContent).toContain('Point 1.0');
    expect(rows()[1]?.textContent).toContain('Point 3.0');
    own.unmount();
    const redacted = {
      ...BOOKINGS.zinB1Redacted,
      branch_id: B3,
      block_starts_at: at('13:00'),
      block_ends_at: at('13:15'),
    };
    routeFetch(fetchMock, barberRoutes([BOOKINGS.zinB1Whole, redacted]));
    renderPos(<CalendarScreen />, { me: ZAW_ME, now: NOW });
    await screen.findByTestId('calendar-list');
    expect(rows()).toHaveLength(1);
  });
});

describe('The List view — Point 3.0 on Monday 05/Oct/2026', () => {
  beforeEach(() => {
    search.current = `branch=${B3}&date=2026-10-05&view=list`;
    routeFetch(fetchMock, routes('2026-10-05', MONDAY_FEED_FOR_HNIN, MONDAY_ROSTER));
  });

  it('Scenario: a table of 3 rows in time order; the Point 1.0 booking is no row', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-list');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => within(row).getByTestId('list-time').textContent)).toStrictEqual([
      '10:00 AM – 10:45 AM',
      '1:00 PM – 1:15 PM',
      '2:00 PM – 2:30 PM',
    ]);
    expect(rows[0]?.textContent).toContain('Ma Su');
    expect(rows[0]?.textContent).toContain('Haircut, Shave');
    expect(rows[1]?.textContent).toContain('U Kyaw Zin');
    expect(rows[2]?.textContent).toContain('Home service');
    expect(rows[2]?.textContent).toContain('Online booking');
  });

  it('Scenario: on a phone the same 3 bookings are 3 cards in time order', async () => {
    mockViewport(360);
    renderPos(<CalendarScreen />, { me: AUNG_ME, now: NOW });
    await screen.findByTestId('calendar-list');
    const cards = screen.getAllByTestId('list-card');
    expect(cards).toHaveLength(3);
    expect(cards[0]?.textContent).toContain('10:00 AM – 10:45 AM');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('Scenario: a row opens the detail drawer where the caller may read it', async () => {
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-list');
    fireEvent.click(screen.getAllByRole('row')[1] as HTMLElement);
    expect(push).toHaveBeenCalledWith(
      `/calendar?branch=${B3}&date=2026-10-05&view=list&drawer=booking:${BOOKINGS.su.id}`,
    );
  });
});

describe('The barber and status filters', () => {
  const cancelled: CalendarBookingDto = variantOf(BOOKINGS.phyoZin, {
    id: '0199a3f2-0000-7000-800c-0000000000c4',
    booked_employee_id: MIN,
    status: BookingStatus.CANCELLED,
    starts_at: at('16:00'),
    ends_at: at('16:40'),
    block_starts_at: at('16:00'),
    block_ends_at: at('16:40'),
  });
  const withCancelled = (date = '2026-10-05') => {
    const u = urls(date);
    return {
      ...routes(date, [...MONDAY_FEED_FOR_HNIN, cancelled], MONDAY_ROSTER),
      [`${u.feed}&include_cancelled=true`]: json(200, {
        items: [...MONDAY_FEED_FOR_HNIN, cancelled],
      }),
    };
  };

  it('Scenario: Cancelled added and Ko Min only — include_cancelled=true, 1 column, the 4:00 PM booking struck through', async () => {
    search.current = `branch=${B3}&date=2026-10-05&barbers=${MIN}&status=0,1,2,3`;
    routeFetch(fetchMock, withCancelled());
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(requests().some((request) => request.includes('include_cancelled=true'))).toBe(true);
    expect(document.querySelectorAll('[data-slot="calendar-column"]')).toHaveLength(1);
    const block = screen.getByTestId('booking-block');
    expect(block.getAttribute('data-booking')).toBe(cancelled.id);
    expect(block.querySelector('.line-through')?.textContent).toBe('4:00 PM – 4:40 PM');
  });

  it('Scenario: the same address on the List — one row', async () => {
    search.current = `branch=${B3}&date=2026-10-05&view=list&barbers=${MIN}&status=0,1,2,3`;
    routeFetch(fetchMock, withCancelled());
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-list');
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(1);
  });

  it('Scenario: adding Cancelled to the status filter writes status=0,1,2,3; chips and Clear all', async () => {
    routeFetch(fetchMock, withCancelled());
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    expect(screen.queryByTestId('filter-chip')).toBeNull();
    fireEvent.click(screen.getByTestId('filter-status'));
    fireEvent.click(await screen.findByTestId('status-0'));
    expect(replace).toHaveBeenCalledWith(`/calendar?branch=${B3}&date=2026-10-05&status=0,1,2,3`);
  });

  it('Scenario: a chosen barber shows as a chip; its removal and Clear all put the defaults back', async () => {
    search.current = `branch=${B3}&date=2026-10-05&barbers=${MIN}&status=0,1,2,3`;
    routeFetch(fetchMock, withCancelled());
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    const chips = screen
      .getAllByTestId('filter-chip')
      .map((chip) => chip.getAttribute('data-filter'));
    expect(chips).toContain(`barber-${MIN}`);
    fireEvent.click(screen.getByTestId('filter-clear'));
    expect(replace).toHaveBeenCalledWith(`/calendar?branch=${B3}&date=2026-10-05`);
  });

  it('Scenario: the status filter keeps at least one status', async () => {
    search.current = `branch=${B3}&date=2026-10-05&status=1`;
    routeFetch(fetchMock, routes('2026-10-05', MONDAY_FEED_FOR_HNIN, MONDAY_ROSTER));
    renderPos(<CalendarScreen />, { me: HNIN_ME, now: NOW });
    await screen.findByTestId('calendar-grid');
    fireEvent.click(screen.getByTestId('filter-status'));
    fireEvent.click(await screen.findByTestId('status-1'));
    await waitFor(() =>
      expect(screen.getByTestId('status-1').getAttribute('aria-checked')).toBe('true'),
    );
    expect(replace).not.toHaveBeenCalled();
  });
});
