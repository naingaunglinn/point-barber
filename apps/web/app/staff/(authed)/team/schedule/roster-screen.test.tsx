// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type MeResponse,
  type Grant,
  EmployeeStatus,
  LeaveStatus,
  ScopeType,
  UserStatus,
  employeeListItemSchema,
  formatTime,
  rosterSchema,
} from '@point/shared';

import { FakeRealtimeClient } from '../../../../../lib/realtime/client';
import { RealtimeProvider } from '../../../../../lib/realtime/provider';
import { meOf } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { B1, B3, BRANCHES, EMPLOYEES, assignment } from '../../../../../test/schedule-fixtures';

// add-schedule-roster tasks 5.1 – 5.6 (tests first) — "The roster week view", "The conflicts panel" (AD-SCH-02 ·
// AD-CAL-03 · AD-CAL-06 · AD-PERM-02 · AD-FORM-04 · AD-DET-03 · design D6), Monday 05/Oct/2026 10:42 AM, Ma Hnin
// (Manager, B3, the four schedule codes) unless said otherwise: the week grid by employee code, the barber
// view, the cell actions per code / window / own row, the dialog errors, the 423 banner and the panel.
const replace = vi.fn();
let address = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/team/schedule',
  useSearchParams: () => new URLSearchParams(address),
}));
const { RosterScreen } = await import('./roster-screen');

const HNIN = '0199a3f2-0000-7000-8003-00000000e002';
const person = (id: string, code: string, name: string) =>
  employeeListItemSchema.parse({
    id,
    employee_code: code,
    name_mm: name,
    name_en: name,
    photo_url: null,
    phone: null,
    status: EmployeeStatus.ACTIVE,
    login_status: UserStatus.ACTIVE,
    branches: [],
    roles: [],
    join_date: null,
  });
const PEOPLE = [
  person(EMPLOYEES.thida, 'E008', 'Ma Thida'),
  person(EMPLOYEES.aung, 'E004', 'Ko Aung'),
  person(HNIN, 'E002', 'Ma Hnin'),
];
const grant = (code: string, branch = B3): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});
const manager = (codes: readonly string[] = ['view', 'update', 'create', 'delete']): MeResponse =>
  meOf({
    employee: { ...meOf().employee, id: HNIN, employee_code: 'E002', name_en: 'Ma Hnin' },
    grants: codes.map((code) => grant(`schedule.${code}`)),
    branches_in_scope: [BRANCHES.B3, BRANCHES.B1],
    settings: { 'booking.advance_window_days': 14 },
  });

const shift = (
  n: number,
  employee: string,
  date: string,
  hours: [string, string] = ['09:00', '21:00'],
  extra: object = {},
) => ({
  id: `0199a3f2-0000-7000-8004-${String(n).padStart(12, '0')}`,
  employee_id: employee,
  branch_id: B3,
  shift_date: date,
  starts_at: `${date}T${hours[0]}:00+06:30`,
  ends_at: `${date}T${hours[1]}:00+06:30`,
  source: 1,
  schedule_pattern_id: null,
  updated_at: '2026-10-05T00:30:00+06:30',
  ...extra,
});
const WEEK = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'];
const AUNG_SHIFTS = WEEK.map((date, i) => shift(i + 1, EMPLOYEES.aung, date));
const ROSTER = rosterSchema.parse({
  items: [...AUNG_SHIFTS, shift(20, HNIN, '2026-10-05'), shift(21, HNIN, '2026-10-06')],
  leaves: [
    {
      leave_id: '0199a3f2-0000-7000-8009-000000000001',
      employee_id: EMPLOYEES.thida,
      start_at: '2026-10-07T00:00:00+06:30',
      end_at: '2026-10-08T00:00:00+06:30',
      status: LeaveStatus.APPROVED,
      leave_type_id: '0199a3f2-0000-7000-8010-000000000001',
    },
  ],
  closures: [{ branch_id: B3, date: '2026-10-11', notice_mm: 'ပိတ်ရက်', notice_en: 'Closed day' }],
});
const SUNDAY = `roster-add-E004-2026-10-11`;
const BOOKING = '0199a3f2-0000-7000-800c-000000000001';
const CONFLICTS = {
  items: [
    {
      booking_id: BOOKING,
      employee_id: EMPLOYEES.aung,
      branch_id: B3,
      starts_at: '2026-10-09T16:00:00+06:30',
      ends_at: '2026-10-09T16:30:00+06:30',
      reason: 'no_shift',
    },
    {
      booking_id: BOOKING,
      employee_id: EMPLOYEES.aung,
      branch_id: B3,
      starts_at: '2026-10-09T16:00:00+06:30',
      ends_at: '2026-10-09T16:30:00+06:30',
      reason: 'not_eligible',
    },
  ],
};

const SHIFTS_URL = `/api/v1/schedule/shifts?from=2026-10-05&to=2026-10-11&branch_id=${B3}`;
const CONFLICTS_URL = `/api/v1/schedule/conflicts?branch_id=${B3}&from=2026-10-05&to=2026-10-11`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  address = `branch=${B3}&week=2026-10-05`;
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const route = (me: MeResponse, extra: Parameters<typeof routeFetch>[1] = {}) => {
  routeFetch(fetchMock, {
    [`GET /api/v1/employees?branch_id=${B3}&status=1&limit=100`]: json(200, { items: PEOPLE }),
    [`GET ${SHIFTS_URL}`]: json(200, ROSTER),
    [`GET ${CONFLICTS_URL}`]: json(200, { items: [] }),
    [`GET /api/v1/employees/${EMPLOYEES.aung}/branches`]: json(200, {
      items: [assignment(BRANCHES.B3), assignment(BRANCHES.B1)],
    }),
    ...extra,
  });
  return renderPos(<RosterScreen />, { me, branchId: B3 });
};
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === path && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const pick = (field: string, value: string) => {
  fireEvent.click(screen.getByTestId(field));
  fireEvent.change(screen.getByPlaceholderText('Search'), {
    target: { value: formatTime(value, { locale: 'en' }) },
  });
  fireEvent.click(screen.getByTestId(`${field}-${value}`));
};
const openSunday = async () => {
  fireEvent.click(await screen.findByTestId(SUNDAY));
  await screen.findByTestId('shift-dialog');
};

describe('add-schedule-roster · scheduling · The roster week view', () => {
  it('Scenario: The B3 week — rows by employee code, 12-hour chips, an empty Sunday', async () => {
    route(manager());
    await screen.findByTestId('roster-grid');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => row.getAttribute('data-testid'))).toStrictEqual([
      'roster-row-E002',
      'roster-row-E004',
      'roster-row-E008',
    ]);
    const monday = screen.getByTestId('roster-cell-E004-2026-10-05');
    expect(within(monday).getByText(/9:00 AM – 9:00 PM/)).toBeTruthy();
    expect(within(screen.getByTestId('roster-cell-E004-2026-10-11')).queryByText(/AM/)).toBeNull();
    expect(screen.getByTestId('roster-name-E004').getAttribute('href')).toBe(
      `/team/schedule/pattern?branch=${B3}&employee=${EMPLOYEES.aung}`,
    );
  });

  it('shows the closure notice and the leave block of the read', async () => {
    route(manager());
    expect((await screen.findAllByTestId('roster-closure-2026-10-11')).length).toBe(3);
    expect(screen.getByTestId('roster-cell-E008-2026-10-07').textContent).toContain('On leave');
  });

  it('marks a manual day', async () => {
    const manual = rosterSchema.parse({
      ...ROSTER,
      items: [shift(1, EMPLOYEES.aung, '2026-10-05', ['09:00', '17:00'], { source: 2 })],
    });
    route(manager(), { [`GET ${SHIFTS_URL}`]: json(200, manual) });
    expect(await screen.findByTestId(`roster-manual-${manual.items[0]?.id ?? ''}`)).toBeTruthy();
  });

  it('Scenario: Her own row today — Ma Hnin’s Monday has no control, her Tuesday has', async () => {
    route(manager());
    await screen.findByTestId('roster-grid');
    const monday = screen.getByTestId('roster-cell-E002-2026-10-05');
    expect(within(monday).queryByRole('button')).toBeNull();
    expect(
      within(screen.getByTestId('roster-cell-E002-2026-10-06')).getAllByRole('button').length,
    ).toBeGreaterThan(0);
  });

  it('the week moves through the address (Monday first)', async () => {
    route(manager());
    fireEvent.click(await screen.findByTestId('roster-week-next'));
    expect(replace).toHaveBeenCalledWith(`/team/schedule?branch=${B3}&week=2026-10-12`);
  });
});

describe('add-schedule-roster · scheduling · The roster — cell actions follow the codes', () => {
  it('a `schedule.view` holder sees the grid with no add control and no edit button', async () => {
    route(manager(['view']));
    await screen.findByTestId('roster-grid');
    expect(screen.queryByTestId(SUNDAY)).toBeNull();
    expect(screen.getByTestId('roster-shift-0199a3f2-0000-7000-8004-000000000001').tagName).toBe(
      'SPAN',
    );
  });

  it('without any schedule code the page is refused', () => {
    route(meOf());
    expect(screen.getByTestId('refused-page')).toBeTruthy();
  });
});

describe('add-schedule-roster · scheduling · The roster — the shift dialog', () => {
  it('Scenario: Add and reset from the grid — Ko Aung’s Sunday, 10:00 AM – 4:00 PM, POST /schedule/shifts', async () => {
    route(manager(), {
      'POST /api/v1/schedule/shifts': json(201, {
        ...shift(30, EMPLOYEES.aung, '2026-10-11', ['10:00', '16:00'], { source: 2 }),
        warnings: [],
      }),
    });
    await openSunday();
    fireEvent.click(await screen.findByTestId('shift-branch-B3'));
    pick('shift-start', '10:00');
    pick('shift-end', '16:00');
    fireEvent.click(screen.getByTestId('shift-save'));
    await waitFor(() => expect(sent('POST', '/api/v1/schedule/shifts')).toBeDefined());
    expect(sent('POST', '/api/v1/schedule/shifts')).toStrictEqual({
      employee_id: EMPLOYEES.aung,
      branch_id: B3,
      shift_date: '2026-10-11',
      start_time: '10:00',
      end_time: '16:00',
    });
    await waitFor(() => expect(screen.queryByTestId('shift-dialog')).toBeNull());
  });

  it('an end before the start stays in the dialog under the times; nothing is sent', async () => {
    route(manager());
    await openSunday();
    fireEvent.click(await screen.findByTestId('shift-branch-B3'));
    pick('shift-start', '16:00');
    pick('shift-end', '10:00');
    fireEvent.click(screen.getByTestId('shift-save'));
    expect((await screen.findByTestId('shift-field-error')).textContent).toBe(
      'The end must be after the start.',
    );
    expect(sent('POST', '/api/v1/schedule/shifts')).toBeUndefined();
  });

  it('a stale edit — 409 conflict shows the message in the dialog', async () => {
    route(manager(), {
      'PATCH /api/v1/schedule/shifts/0199a3f2-0000-7000-8004-000000000001': json(
        409,
        problem(409, 'conflict'),
      ),
    });
    fireEvent.click(await screen.findByTestId('roster-shift-0199a3f2-0000-7000-8004-000000000001'));
    await screen.findByTestId('shift-dialog');
    pick('shift-end', '17:00');
    fireEvent.click(screen.getByTestId('shift-save'));
    expect((await screen.findByTestId('shift-alert')).textContent).toContain(
      'Someone saved this just now',
    );
    expect(
      sent('PATCH', '/api/v1/schedule/shifts/0199a3f2-0000-7000-8004-000000000001'),
    ).toStrictEqual({
      end_time: '17:00',
      expected_updated_at: '2026-10-05T00:30:00.000+06:30',
    });
  });

  it('Scenario: After removing a Friday — the warning lists the booking, the panel the reason “No shift”', async () => {
    const friday = '0199a3f2-0000-7000-8004-000000000005';
    route(manager(), {
      [`POST /api/v1/schedule/shifts/${friday}/archive`]: json(200, {
        ...shift(5, EMPLOYEES.aung, '2026-10-09', ['09:00', '21:00'], { source: 2 }),
        archived_at: '2026-10-05T10:42:00+06:30',
        warnings: [
          {
            code: 'bookings_outside_shift',
            items: [
              {
                booking_id: BOOKING,
                branch_id: B3,
                starts_at: '2026-10-09T16:00:00+06:30',
                ends_at: '2026-10-09T16:30:00+06:30',
              },
            ],
          },
        ],
      }),
      [`GET ${CONFLICTS_URL}`]: json(200, CONFLICTS),
    });
    fireEvent.click(await screen.findByTestId(`roster-shift-${friday}`));
    await screen.findByTestId('shift-dialog');
    fireEvent.click(screen.getByTestId('shift-remove'));
    expect(await screen.findByTestId('pattern-warning-bookings')).toBeTruthy();
    expect(sent('POST', `/api/v1/schedule/shifts/${friday}/archive`)).toStrictEqual({});
    expect(screen.getByTestId(`conflict-reason-${BOOKING}-no_shift`).textContent).toBe('No shift');
  });

  it('Use the pattern posts the day reset', async () => {
    route(manager(), {
      'POST /api/v1/schedule/days/reset': json(200, { items: [], warnings: [] }),
    });
    await openSunday();
    fireEvent.click(screen.getByTestId('shift-use-pattern'));
    await waitFor(() => expect(sent('POST', '/api/v1/schedule/days/reset')).toBeDefined());
    expect(sent('POST', '/api/v1/schedule/days/reset')).toStrictEqual({
      employee_id: EMPLOYEES.aung,
      date: '2026-10-11',
    });
  });

  it('423 payroll_finalized: the lock banner with the period, the cells of the period read-only', async () => {
    route(manager(), {
      'POST /api/v1/schedule/shifts': json(
        423,
        problem(423, 'payroll_finalized', {
          context: { period: { start: '2026-10-01', end: '2026-10-31' } },
        }),
      ),
    });
    await openSunday();
    fireEvent.click(await screen.findByTestId('shift-branch-B3'));
    pick('shift-start', '10:00');
    pick('shift-end', '16:00');
    fireEvent.click(screen.getByTestId('shift-save'));
    expect((await screen.findByTestId('shift-alert')).textContent).toContain('finalized');
    fireEvent.click(screen.getByTestId('shift-cancel'));
    expect((await screen.findByRole('status')).textContent).toContain(
      'Payroll for 01/Oct/2026 – 31/Oct/2026 is finalized',
    );

    expect(screen.queryByTestId(SUNDAY)).toBeNull();
  });
});

describe('add-schedule-roster · scheduling · The conflicts panel', () => {
  it('Scenario: Nothing to fix — the empty state', async () => {
    route(manager());
    expect(await screen.findByText('Nothing to fix this week.')).toBeTruthy();
  });

  it('one entry per booking with a label per reason', async () => {
    route(manager(), { [`GET ${CONFLICTS_URL}`]: json(200, CONFLICTS) });
    const entry = await screen.findByTestId(`conflict-${BOOKING}`);
    expect(entry.textContent).toContain('4:00 PM');
    expect(entry.textContent).toContain('Ko Aung');
    expect(
      within(entry)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toStrictEqual(['No shift', 'Not eligible']);
  });
});

describe('add-schedule-roster · scheduling · The roster — the barber view (task 5.3 · AD-CAL-06 · AD-CAL-03)', () => {
  const BARBER_URL = `/api/v1/schedule/shifts?from=2026-10-05&to=2026-10-11&employee_id=${EMPLOYEES.zin}`;
  const ZIN = person(EMPLOYEES.zin, 'E001', 'U Kyaw Zin');
  // Scenario "The barber view across branches": B1 09:00–13:00 redacted (a branch the caller cannot see) and
  // B3 14:00–18:00 in the caller's own branch.
  const ACROSS = rosterSchema.parse({
    items: [
      shift(40, EMPLOYEES.zin, '2026-10-05', ['09:00', '13:00'], { branch_id: B1, redacted: true }),
      shift(41, EMPLOYEES.zin, '2026-10-05', ['14:00', '18:00']),
      shift(42, EMPLOYEES.zin, '2026-10-07', ['14:00', '18:00']),
    ],
    leaves: [
      {
        leave_id: '0199a3f2-0000-7000-8009-000000000002',
        employee_id: EMPLOYEES.zin,
        start_at: '2026-10-08T00:00:00+06:30',
        end_at: '2026-10-08T13:00:00+06:30',
        status: LeaveStatus.PENDING,
        leave_type_id: '0199a3f2-0000-7000-8010-000000000001',
      },
    ],
    closures: [],
  });
  const barber = (me: MeResponse = manager(), extra: Parameters<typeof routeFetch>[1] = {}) => {
    address = `branch=${B3}&week=2026-10-05&employee=${EMPLOYEES.zin}`;
    return route(me, {
      [`GET /api/v1/employees?branch_id=${B3}&status=1&limit=100`]: json(200, {
        items: [...PEOPLE, ZIN],
      }),
      [`GET ${BARBER_URL}`]: json(200, ACROSS),
      'GET /api/v1/branches': json(200, { items: [BRANCHES.B1, BRANCHES.B3] }),
      ...extra,
    });
  };

  it('one row per day of the week; the day of two branches shows both, the other branch as a hatched “At …” block', async () => {
    barber();
    await screen.findByTestId('roster-barber');
    expect(screen.getAllByRole('row').map((row) => row.getAttribute('data-testid'))).toStrictEqual(
      WEEK.concat('2026-10-11').map((date) => `roster-barber-day-${date}`),
    );
    const monday = screen.getByTestId('roster-barber-day-2026-10-05');
    const hidden = await within(monday).findByTestId(
      'roster-at-0199a3f2-0000-7000-8004-000000000040',
    );
    expect(hidden.textContent).toContain('At Point 1.0');
    expect(hidden.textContent).toContain('9:00 AM – 1:00 PM');
    expect(hidden.tagName).toBe('SPAN');
    const own = within(monday).getByTestId('roster-shift-0199a3f2-0000-7000-8004-000000000041');
    expect(own.textContent).toContain('Point 3.0');
    expect(own.textContent).toContain('2:00 PM – 6:00 PM');
  });

  it('the shift at a branch the caller may edit is a button; the redacted one is never a control', async () => {
    barber();
    const own = await screen.findByTestId('roster-shift-0199a3f2-0000-7000-8004-000000000042');
    expect(own.tagName).toBe('BUTTON');
    expect(screen.queryByTestId('roster-shift-0199a3f2-0000-7000-8004-000000000040')).toBeNull();
  });

  it('shows the barber’s leave block of the day', async () => {
    barber();
    const thursday = await screen.findByTestId('roster-barber-day-2026-10-08');
    expect(thursday.textContent).toContain('On leave');
    expect(thursday.textContent).toContain('12:00 AM – 1:00 PM');
  });

  it('the barber switch: “Whole branch” first, then the employees; each choice is the address', async () => {
    route(manager());
    fireEvent.click(await screen.findByTestId('roster-employee-E004'));
    expect(replace).toHaveBeenCalledWith(
      `/team/schedule?branch=${B3}&week=2026-10-05&employee=${EMPLOYEES.aung}`,
    );
    expect(screen.getByText('Whole branch')).toBeTruthy();
  });

  it('“Whole branch” leaves the barber view', async () => {
    barber();
    await screen.findByTestId('roster-barber');
    fireEvent.click(screen.getByTestId('roster-employee-all'));
    expect(replace).toHaveBeenCalledWith(`/team/schedule?branch=${B3}&week=2026-10-05`);
  });

  it('the week arrows keep the barber in the address', async () => {
    barber();
    await screen.findByTestId('roster-barber');
    fireEvent.click(screen.getByTestId('roster-week-next'));
    expect(replace).toHaveBeenCalledWith(
      `/team/schedule?branch=${B3}&week=2026-10-12&employee=${EMPLOYEES.zin}`,
    );
  });

  it('a barber of another branch is not offered: an unknown employee in the address shows the branch week', async () => {
    address = `branch=${B3}&week=2026-10-05&employee=0199a3f2-0000-7000-8003-0000000000ff`;
    route(manager());
    expect(await screen.findByTestId('roster-grid')).toBeTruthy();
    expect(screen.queryByTestId('roster-barber')).toBeNull();
  });

  it('a read of the barber that fails shows the error state with a retry, not the branch grid', async () => {
    barber(manager(), { [`GET ${BARBER_URL}`]: json(500, problem(500, 'internal')) });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('roster-grid')).toBeNull();
  });
});

describe('add-schedule-roster · scheduling · The roster follows schedule.changed (task 5.8)', () => {
  const envelope = (branchId: string | null) => ({
    event: 'schedule.changed',
    at: '2026-10-05T10:05:00+06:30',
    branch_id: branchId,
    entity_type: 'employees',
    entity_id: EMPLOYEES.aung,
    actor_user_id: null,
    data: { employee_id: EMPLOYEES.aung, dates: ['2026-10-09', '2026-10-09'] },
  });
  const reads = (path: string) =>
    fetchMock.mock.calls.filter(([url]) => String(url) === path).length;

  it('Scenario: The branch copy loads the week and the conflicts panel once; nothing after unmount', async () => {
    const fake = new FakeRealtimeClient();
    routeFetch(fetchMock, {
      [`GET /api/v1/employees?branch_id=${B3}&status=1&limit=100`]: json(200, { items: PEOPLE }),
      [`GET ${SHIFTS_URL}`]: json(200, ROSTER),
      [`GET ${CONFLICTS_URL}`]: json(200, { items: [] }),
    });
    const view = renderPos(
      <RealtimeProvider createClient={() => fake}>
        <RosterScreen />
      </RealtimeProvider>,
      { me: manager(), branchId: B3 },
    );
    await screen.findByTestId('roster-grid');
    await waitFor(() => expect(reads(CONFLICTS_URL)).toBe(1));
    expect(reads(SHIFTS_URL)).toBe(1);
    act(() => fake.emit('schedule.changed', envelope(B3)));
    await waitFor(() => expect(reads(SHIFTS_URL)).toBe(2));
    await waitFor(() => expect(reads(CONFLICTS_URL)).toBe(2));
    view.unmount();
    act(() => fake.emit('schedule.changed', envelope(B3)));
    expect(reads(SHIFTS_URL)).toBe(2);
    expect(reads(CONFLICTS_URL)).toBe(2);
  });
});
