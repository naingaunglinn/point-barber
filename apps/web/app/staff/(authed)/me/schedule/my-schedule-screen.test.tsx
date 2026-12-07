// @vitest-environment jsdom
import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { plusDays } from '@point/shared';

import { FakeRealtimeClient } from '../../../../../lib/realtime/client';
import { RealtimeProvider } from '../../../../../lib/realtime/provider';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { B3, SCHEDULE_PEOPLE, rosterOf } from '../../../../../test/schedule-fixtures';

// add-schedule-patterns task 6.5 — "My schedule" (AD-NAV-02 · P2.SHF.02 · AD-STATE-01 – 03 · D-PLT-05): Ko
// Aung on Monday 05/Oct/2026 sees 05 … 26 Oct (window 14 + 7) with his 19 shifts "Point 3.0 · 9:00 AM –
// 9:00 PM" and 11, 18 and 25 Oct as days off, the closure notice of a branch date, and the three states.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/schedule',
  useSearchParams: () => new URLSearchParams(),
}));
const { MyScheduleScreen } = await import('./my-schedule-screen');

const URL = '/api/v1/me/shifts?from=2026-10-05&to=2026-10-26';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const WORKING = Array.from({ length: 22 }, (_, i) => plusDays('2026-10-05', i)).filter(
  (day) => !['2026-10-11', '2026-10-18', '2026-10-25'].includes(day),
);

describe('add-schedule-patterns · scheduling · My schedule', () => {
  it('Scenario: Ko Aung’s next days — 19 shifts, three Sundays off, a closure notice', async () => {
    routeFetch(fetchMock, {
      [`GET ${URL}`]: json(
        200,
        rosterOf(WORKING, [
          {
            branch_id: B3,
            date: '2026-10-10',
            notice_mm: 'ပိတ်ရက်',
            notice_en: 'Closed for the festival',
          },
        ]),
      ),
    });
    renderPos(<MyScheduleScreen />, { me: SCHEDULE_PEOPLE.aung });
    await screen.findByTestId('my-schedule-list');
    expect(screen.getAllByTestId(/^my-shift-/)).toHaveLength(19);
    expect(screen.getAllByTestId(/^my-schedule-day-/)).toHaveLength(22);
    const monday = screen.getByTestId('my-schedule-day-2026-10-05');
    expect(within(monday).getByRole('heading').textContent).toBe('Mon, 05/Oct/2026');
    expect(monday.textContent).toContain('Point 3.0 · 9:00 AM – 9:00 PM');
    for (const day of ['11', '18', '25']) {
      expect(screen.getByTestId(`my-day-off-2026-10-${day}`).textContent).toBe('Day off');
    }
    expect(screen.getByTestId('my-closure-2026-10-10').textContent).toBe(
      'Closed · Point 3.0 · Closed for the festival',
    );
  });

  it('Scenario: No shifts yet — the empty state', async () => {
    routeFetch(fetchMock, { [`GET ${URL}`]: json(200, rosterOf([])) });
    renderPos(<MyScheduleScreen />, { me: SCHEDULE_PEOPLE.aung });
    expect(await screen.findByText('No shifts yet.')).toBeTruthy();
  });

  it('Scenario: A failed read — the error state with Retry, shown only without data', async () => {
    routeFetch(fetchMock, { [`GET ${URL}`]: json(500, problem(500, 'internal_error')) });
    renderPos(<MyScheduleScreen />, { me: SCHEDULE_PEOPLE.aung });
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });
});

describe('add-schedule-roster · scheduling · My schedule follows schedule.changed (task 5.8)', () => {
  const AUNG = '0199a3f2-0000-7000-8003-00000000e004';
  const MIN = '0199a3f2-0000-7000-8003-00000000e005';
  const B3_ID = '0199a3f2-0000-7000-8001-0000000000b3';
  const copy = (branchId: string | null, employeeId: string) => ({
    event: 'schedule.changed',
    at: '2026-10-05T10:05:00+06:30',
    branch_id: branchId,
    entity_type: 'employees',
    entity_id: employeeId,
    actor_user_id: null,
    data: { employee_id: employeeId, dates: ['2026-10-09', '2026-10-09'] },
  });
  const reads = () => fetchMock.mock.calls.filter(([url]) => String(url) === URL).length;

  it('Scenario: An event naming Ko Aung — carrying branch_id or not — loads his own read once; another employee’s event and an unmounted page load nothing', async () => {
    const fake = new FakeRealtimeClient();
    routeFetch(fetchMock, { [`GET ${URL}`]: json(200, rosterOf(WORKING)) });
    const view = renderPos(
      <RealtimeProvider createClient={() => fake}>
        <MyScheduleScreen />
      </RealtimeProvider>,
      { me: SCHEDULE_PEOPLE.aung },
    );
    await screen.findByTestId('my-schedule-list');
    expect(reads()).toBe(1);
    act(() => fake.emit('schedule.changed', copy(B3_ID, MIN)));
    expect(reads()).toBe(1);
    act(() => fake.emit('schedule.changed', copy(B3_ID, AUNG)));
    await waitFor(() => expect(reads()).toBe(2));
    act(() => fake.emit('schedule.changed', copy(null, AUNG)));
    await waitFor(() => expect(reads()).toBe(3));
    view.unmount();
    act(() => fake.emit('schedule.changed', copy(B3_ID, AUNG)));
    expect(reads()).toBe(3);
  });
});
