// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { INBOX_PEOPLE, queryCount, registerTestTabs } from '../../test/inbox-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { resetInboxTabs } from '../../lib/inbox/registry';

// add-notifications-inbox task 2.3 — the item **Approvals** of the rail and of the phone bottom navigation
// (spec "The approvals inbox is a shell…" · AD-NAV-01 · AD-NTF-05 · NT-1 · design D12): the summed badge for
// Ma Hnin (3), the one-tab badge for Ko Htet (2), absent for Ko Aung and while no tab is registered; after
// Today in the rail and before More on a phone; `99+` above 99. Since add-dashboards (owner DS9 ★) the badge is the `total`
// of `GET /v1/approvals/counts`, one request, not the sum of the tabs.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { StaffBottomNav, useStaffRail } = await import('./StaffBottomNav');

const fetchMock = vi.fn<typeof fetch>();
const DISCOUNT = '/test/discount-count';
const LEAVE = '/test/leave-count';
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  resetInboxTabs();
});
afterEach(() => {
  cleanup();
  resetInboxTabs();
  vi.unstubAllGlobals();
});
// The badge is `total` of `GET /v1/approvals/counts` (add-dashboards task 3.5 · owner DS9 ★), which the server computes: it
// is the sum of the two counts unless the test gives another.
const answer = (discount: number, leave: number, total = discount + leave) =>
  routeFetch(fetchMock, {
    'GET /api/v1/approvals/counts': json(200, { total, items: [] }),
    'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
    [`GET /api/v1${DISCOUNT}`]: json(200, { count: discount }),
    [`GET /api/v1${LEAVE}`]: json(200, { count: leave }),
  });
const tabs = () => registerTestTabs({ discount: queryCount(DISCOUNT), leave: queryCount(LEAVE) });

function RailProbe() {
  const rail = useStaffRail();
  // Ma Hnin also holds `leave.*`, so the rail has Team too: this test looks at Today and Approvals only.
  const keys = rail.nav
    .map((module) => module.key)
    .filter((key) => key === 'today' || key === 'approvals');
  const approvals = rail.nav.find((module) => module.key === 'approvals');
  return (
    <output data-testid="rail">
      {JSON.stringify([
        keys,
        approvals === undefined
          ? null
          : [approvals.label, approvals.href, approvals.badge ?? null, approvals.testId],
      ])}
    </output>
  );
}
const railOf = (me: MeResponse) => {
  renderPos(<RailProbe />, { me });
  return JSON.parse(screen.getByTestId('rail').textContent) as [string[], unknown];
};

describe('add-notifications-inbox · rail item Approvals', () => {
  it('Scenario: No change has registered a tab yet — no user sees the item', () => {
    answer(0, 0);
    const [keys, approvals] = railOf(INBOX_PEOPLE.hnin);
    expect(keys).toStrictEqual(['today']);
    expect(approvals).toBeNull();
  });

  it('Scenario: Ma Hnin — after Today, badge 3 (2 + 1)', async () => {
    answer(1, 2);
    tabs();
    renderPos(<RailProbe />, { me: INBOX_PEOPLE.hnin });
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('rail').textContent)).toStrictEqual([
        ['today', 'approvals'],
        ['Approvals', '/approvals', 3, 'nav-approvals'],
      ]),
    );
  });

  it('Scenario: Ko Htet — the badge is the server total, the leave tab only (2)', async () => {
    answer(1, 2, 2);
    tabs();
    renderPos(<RailProbe />, { me: INBOX_PEOPLE.htet });
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('rail').textContent)).toStrictEqual([
        ['today', 'approvals'],
        ['Approvals', '/approvals', 2, 'nav-approvals'],
      ]),
    );
  });

  it('Scenario: Ko Aung — no Approvals item', () => {
    answer(1, 2);
    tabs();
    const [keys, approvals] = railOf(INBOX_PEOPLE.aung);
    expect(keys).toStrictEqual(['today']);
    expect(approvals).toBeNull();
  });

  it('a user with a tab and zero waiting sees the item without a badge', async () => {
    answer(0, 0);
    tabs();
    renderPos(<RailProbe />, { me: INBOX_PEOPLE.hnin });
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('rail').textContent)).toStrictEqual([
        ['today', 'approvals'],
        ['Approvals', '/approvals', null, 'nav-approvals'],
      ]),
    );
  });
});

describe('add-notifications-inbox · bottom navigation item Approvals', () => {
  it('Scenario: Ma Hnin — before More, with the sum 3 in its name', async () => {
    answer(1, 2);
    tabs();
    renderPos(<StaffBottomNav />, { me: INBOX_PEOPLE.hnin });
    const link = await screen.findByTestId('nav-approvals');
    await waitFor(() => expect(link.textContent).toContain('3'));
    expect(link.getAttribute('href')).toBe('/approvals');
    expect(screen.getAllByRole('link').map((item) => item.getAttribute('href'))).toStrictEqual([
      '/today',
      '/bookings', // add-staff-booking D12 · AD-NAV-02: every staff user's own bookings, after Today
      '/approvals',
      '/more',
    ]);
  });

  it('Scenario: Ko Htet — badge 2', async () => {
    answer(1, 2, 2);
    tabs();
    renderPos(<StaffBottomNav />, { me: INBOX_PEOPLE.htet });
    const link = await screen.findByTestId('nav-approvals');
    await waitFor(() => expect(link.textContent).toContain('2'));
  });

  it('Scenario: Ko Aung and no registered tab — the item is absent', () => {
    answer(1, 2);
    tabs();
    renderPos(<StaffBottomNav />, { me: INBOX_PEOPLE.aung });
    expect(screen.queryByTestId('nav-approvals')).toBeNull();
    cleanup();
    resetInboxTabs();
    renderPos(<StaffBottomNav />, { me: INBOX_PEOPLE.hnin });
    expect(screen.queryByTestId('nav-approvals')).toBeNull();
  });

  it('Scenario: Count over 99 — 100 reads 99+', async () => {
    answer(60, 40);
    tabs();
    renderPos(<StaffBottomNav />, { me: INBOX_PEOPLE.hnin });
    const link = await screen.findByTestId('nav-approvals');
    await waitFor(() => expect(link.textContent).toContain('99+'));
  });
});
