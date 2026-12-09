// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  KO_AUNG,
  KO_HTET,
  KYAW_ZIN,
  MA_HNIN,
  MY_DAY,
  TILE_MONTH,
  TILE_REVENUE,
  TILE_VISITS,
  attentionOf,
  card,
  overviewOf,
} from '../../test/dashboard-fixtures';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

// add-dashboards part B1 (tasks 3.2 · 3.3 — spec "Home shows the tiles and the panel to holders, My day to everyone else" ·
// "The branch dropdown follows the caller's scope" · "Home stays fresh and says when it was computed" · owner DS1 – DS3, DS5,
// DS6, DS10 ★ · the ★ of 09/Dec/2026 for a card holder without a tile code): Home as each person sees it.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/home',
  useSearchParams: () => new URLSearchParams(),
}));
const { HomeScreen } = await import('../../app/staff/(authed)/home/home-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ADMIN_ROUTES = {
  'GET /api/v1/dashboard/overview': json(200, overviewOf([TILE_REVENUE, TILE_VISITS, TILE_MONTH])),
  'GET /api/v1/dashboard/attention': json(
    200,
    attentionOf([card('leave_pending', 4, '/approvals', { tab: 'leave' }), card('low_stock', 0)]),
  ),
};

describe('Home — the tiles and the panel', () => {
  it('Scenario: U Kyaw Zin’s Home — tiles in order, ▲ / ▼ with the words, the panel, "Updated 4:00 PM"', async () => {
    routeFetch(fetchMock, ADMIN_ROUTES);
    renderPos(<HomeScreen />, { me: KYAW_ZIN, branchId: 'all' });
    const revenue = await screen.findByTestId('home-tile-revenue_today');
    expect(revenue.textContent).toContain('Revenue today');
    expect(revenue.textContent).toContain('27,000 Ks');
    expect(revenue.textContent).toContain('▲');
    expect(revenue.textContent).toContain('35%');
    expect(revenue.textContent).toContain('vs yesterday');
    expect(screen.getByTestId('home-tile-revenue_month').textContent).toContain('▼');
    expect(screen.getByTestId('home-tile-revenue_month').textContent).toContain('vs last month');
    expect(screen.getByTestId('home-tile-service_visits_today').textContent).not.toContain('vs');
    expect(
      screen.getAllByTestId(/^home-tile-/).map((node) => node.getAttribute('data-testid')),
    ).toStrictEqual([
      'home-tile-revenue_today',
      'home-tile-service_visits_today',
      'home-tile-revenue_month',
    ]);
    expect(revenue.querySelector('a')?.getAttribute('href')).toBe(
      '/reports/sales?from=2026-10-05&to=2026-10-05',
    );
    expect((await screen.findByTestId('home-card-leave_pending')).textContent).toContain(
      'Leave requests4',
    );
    expect(screen.getByTestId('home-updated').textContent).toBe('Updated 4:00 PM');
    expect(screen.queryByTestId('my-day')).toBeNull();
  });

  it('Scenario: The panel lists only the cards above 0, and says so when none is left', async () => {
    routeFetch(fetchMock, {
      ...ADMIN_ROUTES,
      'GET /api/v1/dashboard/attention': json(200, attentionOf([card('low_stock', 0)])),
    });
    renderPos(<HomeScreen />, { me: KYAW_ZIN, branchId: 'all' });
    expect((await screen.findByTestId('home-attention-empty')).textContent).toBe(
      'Nothing needs attention',
    );
    expect(screen.queryByTestId('home-card-low_stock')).toBeNull();
  });

  it('Scenario: A failed panel shows the error with Retry and leaves the tiles alone', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      ...ADMIN_ROUTES,
      'GET /api/v1/dashboard/attention': () => {
        calls += 1;
        return calls === 1
          ? json(500, problem(500, 'internal_error'))
          : json(200, attentionOf([card('leave_pending', 2)]));
      },
    });
    renderPos(<HomeScreen />, { me: KYAW_ZIN, branchId: 'all' });
    expect(await screen.findByTestId('home-tile-revenue_today')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect((await screen.findByTestId('home-card-leave_pending')).textContent).toContain('2');
    expect(screen.getByTestId('home-tile-revenue_today')).toBeTruthy();
  });

  it('Scenario: A branch is asked for with branch_id; All branches sends none', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/dashboard/overview?branch_id=${IDS.B3}`]: json(200, overviewOf([TILE_VISITS])),
      [`GET /api/v1/dashboard/attention?branch_id=${IDS.B3}`]: json(200, attentionOf([])),
    });
    renderPos(<HomeScreen />, { me: MA_HNIN, branchId: IDS.B3 });
    expect(await screen.findByTestId('home-tile-service_visits_today')).toBeTruthy();
  });
});

describe('Home — the branch dropdown', () => {
  it('Scenario: The manager sees one branch as a label, with no dropdown', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/dashboard/overview?branch_id=${IDS.B3}`]: json(200, overviewOf([TILE_VISITS])),
      [`GET /api/v1/dashboard/attention?branch_id=${IDS.B3}`]: json(200, attentionOf([])),
    });
    renderPos(<HomeScreen />, { me: MA_HNIN, branchId: IDS.B3 });
    const branch = await screen.findByTestId('home-branch');
    expect(branch.textContent).toContain('Point 3.0');
    expect(screen.queryByRole('button', { name: /Point 3.0/ })).toBeNull();
  });

  it('Scenario: The admin has a dropdown that offers All branches', async () => {
    routeFetch(fetchMock, ADMIN_ROUTES);
    renderPos(<HomeScreen />, { me: KYAW_ZIN, branchId: 'all' });
    const branch = await screen.findByTestId('home-branch');
    expect(branch.textContent).toContain('All branches');
    expect(branch.querySelector('button')).not.toBeNull();
  });
});

describe('Home — My day', () => {
  it('Scenario: Ko Aung’s Home — My day, no tile, and the three stock cards of his code', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/dashboard/me': json(200, MY_DAY),
      'GET /api/v1/dashboard/attention': json(
        200,
        attentionOf([
          card('low_stock', 1),
          card('negative_stock', 1),
          card('stock_counts_in_progress', 1),
        ]),
      ),
    });
    renderPos(<HomeScreen />, { me: KO_AUNG });
    expect(await screen.findByTestId('my-day')).toBeTruthy();
    expect(screen.getByTestId('my-day-finished').textContent).toBe('1 finished today');
    expect(screen.getByTestId('my-day-unread').textContent).toBe('Unread notifications: 2');
    expect(screen.getByTestId('my-day-pending-leave').textContent).toBe(
      'My leave requests waiting: 1',
    );
    expect(screen.queryByTestId('my-day-earnings')).toBeNull();
    expect(screen.queryByTestId('home-branch')).toBeNull();
    expect(screen.queryAllByTestId(/^home-tile-/)).toHaveLength(0);
    expect(await screen.findByTestId('home-card-low_stock')).toBeTruthy();
    expect(screen.getByTestId('home-card-negative_stock')).toBeTruthy();
    expect(screen.getByTestId('home-card-stock_counts_in_progress')).toBeTruthy();
  });

  it('Scenario: A barber with no card code gets no panel and no request for it', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/dashboard/me': json(200, MY_DAY) });
    renderPos(<HomeScreen />, { me: KO_HTET });
    expect(await screen.findByTestId('my-day')).toBeTruthy();
    expect(screen.queryByTestId('home-attention')).toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toStrictEqual([
      '/api/v1/dashboard/me',
    ]);
  });

  it('Scenario: The earnings block only when the answer carries earnings', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/dashboard/me': json(200, {
        ...MY_DAY,
        earnings_visible: true,
        earnings: {
          today_sales_amount: 25_000,
          month_sales_amount: 2_265_000,
          commission_estimate_amount: 340_500,
          note: 'final_at_month_end',
        },
      }),
    });
    renderPos(<HomeScreen />, { me: KO_HTET });
    expect((await screen.findByTestId('my-day-earnings')).textContent).toContain('25,000 Ks');
  });

  it('Scenario: Myanmar — the texts come from the language file', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/dashboard/me': json(200, MY_DAY) });
    renderPos(<HomeScreen />, { me: KO_HTET, locale: 'my' });
    expect((await screen.findByTestId('my-day-finished')).textContent).toBe('ဒီနေ့ ပြီးပြီ 1');
  });
});

describe('Home — fresh', () => {
  it('Scenario: Five minutes later — the tile reads the new value and "Updated 4:05 PM"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    routeFetch(fetchMock, {
      ...ADMIN_ROUTES,
      'GET /api/v1/dashboard/overview': () => {
        calls += 1;
        return json(
          200,
          calls === 1
            ? overviewOf([TILE_REVENUE])
            : overviewOf([{ ...TILE_REVENUE, value: 29_000 }], '2026-10-05T16:05:00+06:30'),
        );
      },
    });
    renderPos(<HomeScreen />, { me: KYAW_ZIN, branchId: 'all' });
    expect((await screen.findByTestId('home-tile-revenue_today')).textContent).toContain(
      '27,000 Ks',
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300_000);
    });
    await waitFor(() =>
      expect(screen.getByTestId('home-tile-revenue_today').textContent).toContain('29,000 Ks'),
    );
    expect(screen.getByTestId('home-updated').textContent).toBe('Updated 4:05 PM');
  });
});

describe('Home — the address', () => {
  it('Scenario: The manager’s address holds ?branch=B3', async () => {
    window.history.replaceState(null, '', '/home');
    routeFetch(fetchMock, {
      [`GET /api/v1/dashboard/overview?branch_id=${IDS.B3}`]: json(200, overviewOf([TILE_VISITS])),
      [`GET /api/v1/dashboard/attention?branch_id=${IDS.B3}`]: json(200, attentionOf([])),
    });
    renderPos(<HomeScreen />, { me: MA_HNIN, branchId: IDS.B3 });
    await screen.findByTestId('home-branch');
    await waitFor(() => expect(window.location.search).toBe('?branch=B3'));
  });
});
