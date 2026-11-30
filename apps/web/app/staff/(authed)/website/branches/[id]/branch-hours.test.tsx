// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BranchHoursWeek } from '@point/shared';
import { toast } from '@point/ui';

import { BRANCH_IDS } from '../../../../../../test/branch-fixtures';
import { renderPos, routeFetch, type Route } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import {
  HOURS_STAMP,
  emptyWeek,
  maHnin,
  overviewOf,
  weekOf,
} from '../../../../../../test/website-fixtures';

// add-website-management task 7.4 — spec "The branch screen keeps the public card, the weekly hours and the
// closures" · "An hours save is a whole valid week" · "An hours save writes only the weekdays that change"
// (P8.WEB.03 / 04 · owner WM3 ★ · AD-FORM-01 / 02 / 04 / 08 · AD-RT-02): Monday – Sunday with a *Closed*
// switch and two times, the per-day error under its day, the `conflict` banner, the saved toast.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/branches/x',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../../../../../lib/session/navigate', () => ({
  navigation: { assign: vi.fn(), open: vi.fn() },
}));
const { WebsiteBranchScreen } = await import('./branch-screen');

const B3 = BRANCH_IDS.B3;
const HOURS = `/api/v1/website/branches/${B3}/hours`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openHours(week: BranchHoursWeek = weekOf(), routes: Record<string, Route> = {}) {
  routeFetch(fetchMock, {
    'GET /api/v1/website': json(200, overviewOf()),
    [`GET ${HOURS}`]: json(200, week),
    [`GET /api/v1/website/closures?branch_id=${B3}&limit=100`]: json(200, {
      items: [],
      next_cursor: null,
      total: null,
    }),
    ...routes,
  });
  return renderPos(<WebsiteBranchScreen id={B3} />, { me: maHnin() });
}
const row = (day: number) => screen.getByTestId(`website-hours-row-${day}`);
const closedSwitch = (day: number) => screen.getByTestId(`website-hours-closed-${day}`);
const putBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
  return JSON.parse(String(call?.[1]?.body)) as {
    days: {
      day_of_week: number;
      is_closed: boolean;
      opens_at: string | null;
      closes_at: string | null;
    }[];
    expected_updated_at: string | null;
  };
};
// A long list opens with its first 40 options and shows the rest right after (ChoiceGroup), so the option
// is waited for.
const choose = async (trigger: HTMLElement, time: string) => {
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: time }, { timeout: 4000 }));
};

describe('the weekly hours', () => {
  it('Scenario: B3 shows Monday – Sunday, each open 9:00 AM – 9:00 PM', async () => {
    openHours();
    await screen.findByTestId('website-hours-form');
    expect(
      [1, 2, 3, 4, 5, 6, 7].map((day) => row(day).querySelector('span')?.textContent),
    ).toStrictEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(closedSwitch(1).getAttribute('aria-checked')).toBe('false');
    expect(within(row(1)).getByTestId('website-hours-opens-1').textContent).toContain('9:00 AM');
    expect(within(row(1)).getByTestId('website-hours-closes-1').textContent).toContain('9:00 PM');
  });

  it('Scenario: Monday closed — only Monday changes in the body, with the updated_at it loaded', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    const saved = weekOf({
      days: weekOf().days.map((day) =>
        day.day_of_week === 1 ? { ...day, is_closed: true, opens_at: null, closes_at: null } : day,
      ),
      updated_at: '2026-10-05T10:00:00.000+06:30',
    });
    let stored = weekOf();
    openHours(weekOf(), {
      [`GET ${HOURS}`]: () => json(200, stored),
      [`PUT ${HOURS}`]: () => {
        stored = saved;
        return json(200, saved);
      },
    });
    await screen.findByTestId('website-hours-form');
    fireEvent.click(closedSwitch(1));
    expect(within(row(1)).queryByTestId('website-hours-opens-1')).toBeNull();
    fireEvent.click(screen.getByTestId('website-hours-save'));
    await waitFor(() => expect(success).toHaveBeenCalled());
    const body = putBody();
    expect(body.expected_updated_at).toBe(HOURS_STAMP);
    expect(body.days[0]).toStrictEqual({
      day_of_week: 1,
      is_closed: true,
      opens_at: null,
      closes_at: null,
    });
    expect(
      body.days.slice(1).every((day) => day.opens_at === '09:00' && day.closes_at === '21:00'),
    ).toBe(true);
    // The saved week starts the form again: Monday stays closed.
    await waitFor(() => expect(closedSwitch(1).getAttribute('aria-checked')).toBe('true'));
  });

  it('a time is chosen from the list', async () => {
    openHours(weekOf(), { [`PUT ${HOURS}`]: json(200, weekOf()) });
    await screen.findByTestId('website-hours-form');
    await choose(screen.getByTestId('website-hours-closes-2'), '8:30 PM');
    fireEvent.click(screen.getByTestId('website-hours-save'));
    await waitFor(() => expect(putBody().days[1]?.closes_at).toBe('20:30'));
  });

  it('Scenario: A branch with no rows — every day closed, the notice, and an open day without times is asked for', async () => {
    openHours(emptyWeek());
    await screen.findByTestId('website-hours-unset');
    expect(
      [1, 2, 3, 4, 5, 6, 7].every(
        (day) => closedSwitch(day).getAttribute('aria-checked') === 'true',
      ),
    ).toBe(true);
    fireEvent.click(closedSwitch(3));
    fireEvent.click(screen.getByTestId('website-hours-save'));
    expect((await screen.findByTestId('website-hours-error-3')).textContent).toBe(
      'Enter the opening and closing times.',
    );
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it("Scenario: the API's day error lands under its day and the rest of the week stays", async () => {
    openHours(weekOf(), {
      [`PUT ${HOURS}`]: json(400, {
        ...problem(400, 'validation'),
        errors: [{ field: 'days[2]', code: 'overnight_not_allowed' }],
      }),
    });
    await screen.findByTestId('website-hours-form');
    await choose(screen.getByTestId('website-hours-opens-1'), '10:00 AM');
    fireEvent.click(screen.getByTestId('website-hours-save'));
    expect((await screen.findByTestId('website-hours-error-3')).textContent).toBe(
      "Opening hours can't run past midnight.",
    );
    expect(within(row(1)).getByTestId('website-hours-opens-1').textContent).toContain('10:00 AM');
  });

  it('Scenario: A stale save shows the banner; Reload shows the stored week', async () => {
    let loads = 0;
    openHours(weekOf(), {
      [`GET ${HOURS}`]: () => {
        loads += 1;
        return json(200, weekOf());
      },
      [`PUT ${HOURS}`]: json(409, problem(409, 'conflict')),
    });
    await screen.findByTestId('website-hours-form');
    fireEvent.click(closedSwitch(2));
    fireEvent.click(screen.getByTestId('website-hours-save'));
    const banner = await screen.findByTestId('website-hours-conflict');
    // The input stays while the banner is shown (AD-RT-02).
    expect(closedSwitch(2).getAttribute('aria-checked')).toBe('true');
    const before = loads;
    fireEvent.click(within(banner).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(loads).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByTestId('website-hours-conflict')).toBeNull());
    expect(closedSwitch(2).getAttribute('aria-checked')).toBe('false');
  });

  it('a time the API saved off the 15-minute list (09:01) is shown', async () => {
    const week = weekOf({
      days: weekOf().days.map((day) =>
        day.day_of_week === 1 ? { ...day, closes_at: '09:01' } : day,
      ),
    });
    openHours(week);
    await screen.findByTestId('website-hours-form');
    expect(within(row(1)).getByTestId('website-hours-closes-1').textContent).toContain('9:01 AM');
  });

  it('a failed load of the week is the error state with Retry', async () => {
    let calls = 0;
    openHours(weekOf(), {
      [`GET ${HOURS}`]: () =>
        ++calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, weekOf()),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('website-hours-form')).toBeTruthy();
  });
});
