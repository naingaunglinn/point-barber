// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ATTENDANCE_PEOPLE,
  AUNG,
  KO_MIN,
  MIN_RECORD_ID,
  minRecordOf,
  recordPageOf,
  todayOf,
} from '../../../../../test/attendance-records-fixtures';
import { PICKABLE } from '../../../../../test/leave-fixtures';
import { IDS } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-attendance-records tasks 6.1 – 6.3 (spec "Team › Attendance has Today, Exceptions and Records" · "\"Who is
// in\" today" · AD-ATT-02 / 03 / 04 · AD-DET-03 · design D10): Today's four states at B3, the empty and error
// states, the forbidden page, the Records list and the drawer's record. The actions are tested in
// team-attendance-actions.test.tsx.
const search = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/team/attendance',
  useSearchParams: () => new URLSearchParams(search.query),
}));
const { TeamAttendanceScreen } = await import('./team-attendance-screen');

const B3 = IDS.B3;
const TODAY = `GET /api/v1/attendance/today?branch_id=${B3}`;
const LIST = `GET /api/v1/attendance/records?branch_id=${B3}&limit=25`;
const PICK = `GET /api/v1/employees/pickable?date=2026-10-05&branch_id=${B3}`;
const RECORD = (id: string) => `GET /api/v1/attendance/records/${id}`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  search.query = '';
  window.history.replaceState(null, '', '/team/attendance');
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-attendance-records · Team › Attendance · Today', () => {
  it('Scenario: B3 at 10:30 AM — Ko Aung in, Ko Min in with his LATE flag, Ma Hnin late, U Kyaw Zin not yet', async () => {
    routeFetch(fetchMock, { [TODAY]: json(200, todayOf()) });
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    await screen.findByTestId(`today-row-${AUNG.id}`);
    const states = [...document.querySelectorAll('[data-slot="today-state"]')].map((badge) => [
      badge.closest('li')?.querySelector('[data-testid^="today-row-"]')?.textContent,
      badge.textContent,
    ]);
    expect(states).toStrictEqual([
      ['Ko Aung', 'In'],
      ['Ko Min', 'In'],
      ['Ma Hnin', 'Late'],
      ['U Kyaw Zin', 'Not yet'],
    ]);
    const min = screen.getByTestId(`today-row-${KO_MIN.id}`).closest('li') as HTMLElement;
    expect(min.textContent).toContain('Late');
    expect(min.textContent).toContain('10:12 AM');
    expect(screen.queryByTestId(`today-open-${IDS.AUNG}`)).not.toBeNull();
  });

  it('Scenario: A failed load shows the error state with Retry; a branch with nobody shows the empty state', async () => {
    routeFetch(fetchMock, { [TODAY]: json(500, problem(500, 'internal_error')) });
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    cleanup();
    routeFetch(fetchMock, { [TODAY]: json(200, { date: '2026-10-05', items: [] }) });
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    expect(
      await screen.findByText('Nobody has a shift or a record at this branch today.'),
    ).toBeTruthy();
  });

  it('Scenario: Ko Aung has no attendance code — the forbidden page and no attendance request', () => {
    routeFetch(fetchMock, {});
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('/attendance')),
    ).toHaveLength(0);
  });
});

describe('add-attendance-records · Team › Attendance · Records and the drawer', () => {
  const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
    routeFetch(fetchMock, {
      [LIST]: json(200, recordPageOf()),
      [PICK]: json(200, { items: PICKABLE }),
      ...extra,
    });
  const openRecords = async (me = ATTENDANCE_PEOPLE.hnin) => {
    search.query = 'view=records';
    renderPos(<TeamAttendanceScreen />, { me });
    fireEvent.click(await screen.findByTestId('attendance-view-records'));
    await screen.findByTestId(`record-row-${MIN_RECORD_ID}`);
  };

  it('Scenario: The list names the employees and has distances, never a coordinate', async () => {
    routes();
    await openRecords();
    expect(screen.getAllByTestId(/^record-row-/).map((cell) => cell.textContent)).toStrictEqual([
      'Ko Min',
      'Ko Aung',
    ]);
    expect(screen.getAllByText('44 m').length).toBe(2);
    expect(document.body.textContent).not.toMatch(/latitude|longitude/i);
  });

  it('Scenario: A record opens in the drawer with its times and the late flag', async () => {
    routes({ [RECORD(MIN_RECORD_ID)]: json(200, minRecordOf()) });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    const summary = await screen.findByTestId('record-summary');
    expect(summary.textContent).toContain('Late');
    expect(screen.getByTestId('record-clock-out').textContent).toContain('open');
  });
});
