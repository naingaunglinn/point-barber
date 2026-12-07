// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';
import { toast } from '@point/ui';

import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';
import { kyawZin, maHnin, managerOverview, overviewOf } from '../../../../test/website-fixtures';

// add-website-management task 7.3 — spec "The overview screen shows the site status and the manual refresh"
// (AD-WEB-01 · AD-WEB-02 · P8.WEB.01 · P8.WEB.12 · AD-STATE-01 … 04): the site address, the three counts,
// each branch with Public / Hidden, "Hours set" / "Hours not set" and the next closure, the links to the
// sections, and *Refresh the website now* with "Refresh queued".
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website',
  useSearchParams: () => new URLSearchParams(),
}));
const { OverviewScreen } = await import('./overview-screen');

const OVERVIEW = 'GET /api/v1/website';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(me: MeResponse, routes = {}, locale: 'en' | 'my' = 'en') {
  routeFetch(fetchMock, { [OVERVIEW]: json(200, overviewOf()), ...routes });
  return renderPos(<OverviewScreen />, { me, locale });
}

describe('the overview', () => {
  it("Scenario: The admin's overview — address, counts, three branches, B3's hours and next closure", async () => {
    open(kyawZin());
    expect((await screen.findByTestId('website-address')).textContent).toBe('https://point.test');
    expect(screen.getByTestId('website-count-public_branches').textContent).toBe('3');
    expect(screen.getByTestId('website-count-services_on_website').textContent).toBe('4');
    expect(screen.getByTestId('website-count-public_team').textContent).toBe('2');
    const rows = within(screen.getByTestId('website-branches')).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('data-testid'))).toStrictEqual([
      'website-branch-B1',
      'website-branch-B2',
      'website-branch-B3',
    ]);
    expect(screen.getByTestId('website-hours-B3').textContent).toBe('Hours set');
    expect(screen.getByTestId('website-hours-B1').textContent).toBe('Hours not set');
    expect(screen.getByTestId('website-closure-B3').textContent).toBe(
      'Next closure 12/Oct/2026 – 13/Oct/2026',
    );
    expect(screen.queryByTestId('website-closure-B1')).toBeNull();
    expect(within(rows[2] as HTMLElement).getByTestId('website-branch-status').textContent).toBe(
      'Public',
    );
    expect(rows[2]?.getAttribute('href')).toBe(
      '/website/branches/0199a3f2-0000-7000-8001-0000000000b3',
    );
  });

  it('a hidden branch says Hidden', async () => {
    const overview = overviewOf();
    open(kyawZin(), {
      [OVERVIEW]: json(200, {
        ...overview,
        branches: overview.branches.map((branch) =>
          branch.code === 'B2' ? { ...branch, is_public: false } : branch,
        ),
      }),
    });
    const row = await screen.findByTestId('website-branch-B2');
    expect(within(row).getByTestId('website-branch-status').textContent).toBe('Hidden');
  });

  it('Scenario: The links — each section the user may open, the overview itself not among them', async () => {
    open(kyawZin());
    const links = await screen.findByTestId('website-sections');
    expect(
      within(links)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toStrictEqual(['/website/branches', '/website/team', '/website/qr']);
  });

  it("Scenario: A branch manager's overview — B3 only and no refresh button", async () => {
    open(maHnin(), { [OVERVIEW]: json(200, managerOverview()) });
    await screen.findByTestId('website-branch-B3');
    expect(screen.queryByTestId('website-branch-B1')).toBeNull();
    expect(screen.queryByTestId('website-refresh')).toBeNull();
  });

  it('in Myanmar the same screen reads in Myanmar', async () => {
    open(kyawZin(), {}, 'my');
    expect((await screen.findByTestId('website-hours-B3')).textContent).toBe(
      'ဖွင့်ချိန် သတ်မှတ်ပြီး',
    );
    expect(screen.getByTestId('website-refresh').textContent).toBe('Website ကို အခု ပြန်ဆန်းမည်');
  });
});

describe('Refresh the website now', () => {
  it('Scenario: Refresh by hand — one call without tags and the toast "Refresh queued"', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    open(kyawZin(), {
      'POST /api/v1/website/revalidate': json(202, { queued_tags: ['site', 'home'] }),
    });
    fireEvent.click(await screen.findByTestId('website-refresh'));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Refresh queued'));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(String(call?.[0])).toBe('/api/v1/website/revalidate');
    expect(JSON.parse(String(call?.[1]?.body))).toStrictEqual({});
  });

  it('a refusal is the alert, not a toast', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    open(kyawZin(), {
      'POST /api/v1/website/revalidate': json(403, problem(403, 'company_scope_required')),
    });
    fireEvent.click(await screen.findByTestId('website-refresh'));
    expect(await screen.findByTestId('website-refresh-alert')).toBeTruthy();
    expect(success).not.toHaveBeenCalled();
  });
});

describe('the states', () => {
  it('Scenario: loading — a skeleton, no branches yet', async () => {
    routeFetch(fetchMock, { [OVERVIEW]: () => new Promise<Response>(() => undefined) });
    renderPos(<OverviewScreen />, { me: kyawZin() });
    expect(await screen.findByTestId('website-loading')).toBeTruthy();
  });

  it('Scenario: a failed first load — the error state with Retry, which loads again', async () => {
    let calls = 0;
    open(kyawZin(), {
      [OVERVIEW]: () =>
        ++calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, overviewOf()),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('website-address')).toBeTruthy();
  });

  it('a refused overview (403) is the no-access page', async () => {
    open(kyawZin(), { [OVERVIEW]: json(403, problem(403, 'forbidden')) });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });

  it('no branch in the grant — the empty state', async () => {
    open(kyawZin(), { [OVERVIEW]: json(200, overviewOf({ branches: [] })) });
    expect(await screen.findByText('There are no branches to show.')).toBeTruthy();
  });
});
