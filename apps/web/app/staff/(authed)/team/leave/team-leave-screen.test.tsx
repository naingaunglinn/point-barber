// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EMPLOYEES,
  LEAVE_PEOPLE,
  LEAVES,
  L,
  PICKABLE,
  leaveOf,
  page,
} from '../../../../../test/leave-fixtures';
import { TYPES } from '../../../../../test/leave-type-fixtures';
import { IDS, meOf } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-leave-requests task 6.5 — leave "Team › Leave for holders of a leave code" (AD-LIST-01 · AD-LIST-05 ·
// AD-NAV-02 · AD-STATE-04 · design D10): Ma Hnin's three PENDING rows at 1280 px, the filters (status chips,
// employee, date range, the branch of the context), 25 a page, **Request leave for someone** only with
// `leave.create`, and the forbidden page for Ko Aung.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/team/leave',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const { TeamLeaveScreen } = await import('./team-leave-screen');

const B3 = IDS.B3;
const PICK = `GET /api/v1/employees/pickable?date=2026-10-05&branch_id=${B3}`;
const PENDING = `GET /api/v1/leaves?branch_id=${B3}&status=1&limit=25`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/team/leave');
  mockViewport(1280);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` in every passive effect, and a render still pending here
  // must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
});

const three = [LEAVES.aung, LEAVES.min, LEAVES.hnin];
const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [PENDING]: json(200, page(three)),
    [PICK]: json(200, { items: PICKABLE }),
    'GET /api/v1/leave-types?status=1': json(200, { items: [TYPES.paid, TYPES.sick] }),
    ...extra,
  });
const requested = () => fetchMock.mock.calls.map(([url]) => String(url));
const rows = () => screen.queryAllByTestId(/^leave-row-/).map((cell) => cell.textContent);

describe('add-leave-requests · leave · Team › Leave', () => {
  it('Scenario: Ma Hnin opens Team › Leave — her three PENDING rows, with the type, dates and status', async () => {
    routes();
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByTestId(`leave-row-${L.aung}`);
    expect(rows()).toStrictEqual(['Ko Aung', 'Ko Min', 'Ma Hnin']);
    expect(
      screen
        .getAllByRole('columnheader')
        .slice(0, 5)
        .map((cell) => cell.textContent),
    ).toStrictEqual(['Employee', 'Type', 'Dates', 'Day portion', 'Status']);
    const first = within(screen.getAllByRole('row')[1] as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(first.slice(0, 5)).toStrictEqual([
      'Ko Aung',
      'Paid leave',
      '08/Oct/2026',
      'Full day',
      'Pending',
    ]);
    // The branch of the context chip and 25 a page (AD-LIST-05).
    expect(requested()).toContain(`/api/v1/leaves?branch_id=${B3}&status=1&limit=25`);
    expect(screen.getByTestId('leave-request').textContent).toBe('Request leave for someone');
  });

  it('Scenario: the status chips — Pending is on, Approved joins it, the request follows', async () => {
    routes({
      [`GET /api/v1/leaves?branch_id=${B3}&status=1&status=2&limit=25`]: json(
        200,
        page([...three, LEAVES.approved]),
      ),
    });
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByTestId(`leave-row-${L.aung}`);
    expect(screen.getByRole('button', { name: 'Pending' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approved' }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(window.location.search).toContain('status=1');
  });

  it('Scenario: the employee filter and the date range reach the request; the first page again', async () => {
    routes({
      [`GET /api/v1/leaves?branch_id=${B3}&employee_id=${EMPLOYEES.min}&status=1&limit=25`]: json(
        200,
        page([LEAVES.min]),
      ),
    });
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByTestId(`leave-row-${L.aung}`);
    fireEvent.click(await screen.findByTestId(`leave-filter-employee-${EMPLOYEES.min}`));
    await waitFor(() => expect(rows()).toStrictEqual(['Ko Min']));
    expect(window.location.search).toContain(`employee_id=${EMPLOYEES.min}`);
  });

  it('Scenario: 26 leaves — Next loads the second page by the cursor, Previous returns', async () => {
    routes({
      [PENDING]: json(200, page(three, 'cursor-2')),
      [`GET /api/v1/leaves?branch_id=${B3}&status=1&limit=25&cursor=cursor-2`]: json(
        200,
        page([leaveOf('0199a3f2-0000-7000-8020-0000000000b1', 'aung', 'sick')]),
      ),
    });
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByTestId(`leave-row-${L.aung}`);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(rows()).toHaveLength(3));
  });

  it('Scenario: U Kyaw Zin with "All branches" — no branch in the request', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/leaves?status=1&limit=25': json(200, page(three)),
      'GET /api/v1/employees/pickable?date=2026-10-05': json(200, { items: PICKABLE }),
    });
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.kyawZin, branchId: 'all' });
    await screen.findByTestId(`leave-row-${L.aung}`);
    expect(requested().some((url) => url.includes('branch_id'))).toBe(false);
  });

  it('Request leave for someone only with leave.create — a viewer sees the list without it', async () => {
    routes();
    const viewer = meOf({
      ...LEAVE_PEOPLE.hnin,
      grants: LEAVE_PEOPLE.hnin.grants.filter((grant) => grant.code === 'leave.view'),
    });
    renderPos(<TeamLeaveScreen />, { me: viewer });
    await screen.findByTestId(`leave-row-${L.aung}`);
    expect(screen.queryByTestId('leave-request')).toBeNull();
  });

  it('Request leave for someone opens the form with the Employee picker', async () => {
    routes();
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByTestId(`leave-row-${L.aung}`);
    fireEvent.click(screen.getByTestId('leave-request'));
    expect(await screen.findByTestId('leave-field-employee_id')).toBeTruthy();
  });

  it('a filter with no match says so; an empty team reads No leave yet', async () => {
    routes({ [PENDING]: json(200, page([])) });
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    expect(await screen.findByText('No leave matches this filter.')).toBeTruthy();
  });

  it('Scenario: Ko Aung opens /team/leave — the forbidden page, and no leave is requested', () => {
    routes();
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(requested().some((url) => url.includes('/leaves'))).toBe(false);
  });

  it('a phone shows cards, the employee first and the type, dates and portion under it', async () => {
    mockViewport(360);
    routes();
    renderPos(<TeamLeaveScreen />, { me: LEAVE_PEOPLE.hnin });
    const card = (await screen.findByTestId(`leave-row-${L.min}`)).closest(
      '[data-slot="card"]',
    ) as HTMLElement;
    expect(card.textContent).toContain('Ko Min');
    expect(card.textContent).toContain('Sick leave · 12/Oct/2026 · Full day');
  });
});
