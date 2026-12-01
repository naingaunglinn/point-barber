// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';
import { toast } from '@point/ui';

import { BRANCH_IDS, branchOf } from '../../../../../../test/branch-fixtures';
import { renderPos, routeFetch, type Route } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import {
  closureOf,
  kyawZin,
  maHnin,
  overviewOf,
  reader,
  weekOf,
} from '../../../../../../test/website-fixtures';

// add-website-management task 7.4 — spec "The branch screen keeps the public card, the weekly hours and the
// closures": the card *On the website* (P1.BR.04 with `expected_updated_at`; read-only without `branch.update`
// — a website-only holder never calls `GET /v1/branches/<id>`), and the screen's access rules (AD-PERM-02).
const open = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/branches/x',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../../../../../lib/session/navigate', () => ({
  navigation: { assign: vi.fn(), open },
}));
const { WebsiteBranchScreen } = await import('./branch-screen');

const B3 = BRANCH_IDS.B3;
const ROUTES: Record<string, Route> = {
  'GET /api/v1/website': json(200, overviewOf()),
  [`GET /api/v1/website/branches/${B3}/hours`]: json(200, weekOf()),
  [`GET /api/v1/website/closures?branch_id=${B3}&limit=100`]: json(200, {
    items: [closureOf()],
    next_cursor: null,
    total: null,
  }),
};
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  open.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openBranch(me: MeResponse, id = B3, routes: Record<string, Route> = {}) {
  routeFetch(fetchMock, { ...ROUTES, ...routes });
  return renderPos(<WebsiteBranchScreen id={id} />, { me });
}
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));
const patchBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  return JSON.parse(String(call?.[1]?.body)) as unknown;
};

describe('the card On the website', () => {
  const T1 = '2026-10-05T09:30:00.123+06:30';
  const branch = branchOf({ updated_at: T1 });

  it('Scenario: The admin saves — Hidden and a map link go with the updated_at it loaded, then the live toast', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    openBranch(kyawZin(), B3, {
      [`GET /api/v1/branches/${B3}`]: json(200, branch),
      [`PATCH /api/v1/branches/${B3}`]: json(200, {
        ...branch,
        is_public: false,
        map_url: 'https://maps.example/b3',
        updated_at: '2026-10-05T10:00:00.000+06:30',
      }),
    });
    const form = await screen.findByTestId('website-card-form');
    fireEvent.click(within(form).getByTestId('website-card-hidden'));
    fireEvent.change(within(screen.getByTestId('branch-field-map_url')).getByRole('textbox'), {
      target: { value: 'https://maps.example/b3' },
    });
    fireEvent.click(screen.getByTestId('website-card-save'));
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(patchBody()).toStrictEqual({
      is_public: false,
      map_url: 'https://maps.example/b3',
      expected_updated_at: T1,
    });
    const [text, action] = success.mock.calls[0] ?? [];
    expect(text).toBe('Saved — live on the website within a few seconds');
    action?.onPress();
    expect(open).toHaveBeenCalledWith('https://point.test/branches/B3');
  });

  it('Scenario: Ma Hnin has no branch.update — the values as text, and the branch is never loaded', async () => {
    openBranch(maHnin());
    const card = await screen.findByTestId('website-card');
    expect(within(card).getByText('Public')).toBeTruthy();
    expect(within(card).queryByTestId('website-card-form')).toBeNull();
    await screen.findByTestId('website-hours');
    expect(urls().some((url) => url.startsWith('/api/v1/branches/'))).toBe(false);
  });

  it('Scenario: A stale save keeps the input and offers Reload, which loads the branch again', async () => {
    let loads = 0;
    openBranch(kyawZin(), B3, {
      [`GET /api/v1/branches/${B3}`]: () => {
        loads += 1;
        return json(200, branch);
      },
      [`PATCH /api/v1/branches/${B3}`]: json(409, problem(409, 'conflict')),
    });
    const form = await screen.findByTestId('website-card-form');
    fireEvent.click(within(form).getByTestId('website-card-hidden'));
    fireEvent.click(screen.getByTestId('website-card-save'));
    const banner = await screen.findByTestId('website-card-conflict');
    const before = loads;
    fireEvent.click(within(banner).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(loads).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByTestId('website-card-conflict')).toBeNull());
  });

  it('a field message from the API lands under the map link', async () => {
    openBranch(kyawZin(), B3, {
      [`GET /api/v1/branches/${B3}`]: json(200, branch),
    });
    const form = await screen.findByTestId('website-card-form');
    fireEvent.change(within(screen.getByTestId('branch-field-map_url')).getByRole('textbox'), {
      target: { value: 'not a link' },
    });
    fireEvent.click(within(form).getByTestId('website-card-save'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('branch-field-map_url'))
          .getByRole('textbox')
          .getAttribute('aria-invalid'),
      ).toBe('true'),
    );
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });
});

describe('who may open the branch screen', () => {
  it('Scenario: A branch outside the grant — the 403 page, no hours or closures request', async () => {
    routeFetch(fetchMock, {
      ...ROUTES,
      'GET /api/v1/website': json(200, overviewOf({ branches: [] })),
    });
    renderPos(<WebsiteBranchScreen id={BRANCH_IDS.B1} />, { me: maHnin() });
    await screen.findByTestId('refused-page');
    expect(
      urls().filter((url) => url.includes('/hours') || url.includes('/closures')),
    ).toStrictEqual([]);
  });

  it('Scenario: A website reader sees the screen without a control that writes', async () => {
    const overview = overviewOf();
    openBranch(reader(), B3, {
      'GET /api/v1/website': json(200, {
        ...overview,
        branches: overview.branches.map((row) => ({ ...row, editable: false })),
      }),
    });
    await screen.findByTestId('website-hours-text');
    expect(screen.queryByTestId('website-hours-form')).toBeNull();
    expect(screen.queryByTestId('website-closure-add')).toBeNull();
    await screen.findByTestId('website-closures-list');
    expect(screen.queryByTestId('website-closure-edit')).toBeNull();
    expect(screen.queryByTestId('website-closure-delete')).toBeNull();
  });

  it('the title is the branch name and the site, the code and Public follow it', async () => {
    openBranch(kyawZin(), B3, { [`GET /api/v1/branches/${B3}`]: json(200, branchOf()) });
    const page = await screen.findByTestId('website-branch');
    expect(within(page).getByRole('heading', { level: 1, name: 'Point 3.0' })).toBeTruthy();
    expect(within(page).getAllByText('B3').length).toBeGreaterThan(0);
  });
});
