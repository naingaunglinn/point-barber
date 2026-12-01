// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { plusDays } from '@point/shared';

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
