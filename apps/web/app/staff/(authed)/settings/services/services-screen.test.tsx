// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ServiceStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { ALL_BRANCHES } from '@point/ui';

import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { CATEGORY, SERVICES, SERVICE_PEOPLE, service } from '../../../../../test/service-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-service-catalogue task 7.2 — services-pricing spec "The service list and the category panel" (the
// Admin's list, a service without a price, search and branch) and the forbidden page of "The Services &
// categories menu and its reach" (AD-SVC-01 · AD-LIST-01 / 02 / 05 · AD-STATE-01 … 04 · design D11).
const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/services',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const { ServicesScreen } = await import('./services-screen');

const { branches } = FIXTURE_IDS;
const CATEGORIES = '/api/v1/service-categories?status=0&status=1&include_counts=true';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/settings/services');
  mockViewport(1280);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` again in every passive effect, and a render of the
  // last test still pending here must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = (items: readonly object[], next_cursor: string | null = null) =>
  json(200, { items, next_cursor, total: null });
const listOf = (
  items: readonly object[],
  routes: Parameters<typeof routeFetch>[1] = {},
  path = '/api/v1/services?limit=25&status=0&status=1',
) =>
  routeFetch(fetchMock, {
    [`GET ${path}`]: page(items),
    [`GET ${CATEGORIES}`]: json(200, { items: [CATEGORY] }),
    ...routes,
  });
const names = () => screen.queryAllByTestId(/^service-row-/).map((cell) => cell.textContent);
const asked = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('add-service-catalogue · services-pricing · The service list', () => {
  it("Scenario: The Admin's list — Name · Category · Pricing · Branches · Duration, New service", async () => {
    listOf([SERVICES.haircut, SERVICES.shave, SERVICES.hairWash]);
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: ALL_BRANCHES });
    await screen.findByTestId(`service-row-${SERVICES.haircut.id}`);
    expect(names()).toStrictEqual(['Haircut', 'Shave', 'Hair wash']);
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    const rows = screen.getAllByRole('row').slice(1);
    expect(cells(rows[0] as HTMLElement).slice(0, 5)).toStrictEqual([
      'Haircut',
      'Services',
      'Simple',
      'B1, B2, B3',
      '30 min',
    ]);
    expect(cells(rows[2] as HTMLElement)[4]).toBe('10–20 min');
    // A name opens the service page (add-service-catalogue task 7.6).
    expect(
      within(screen.getByTestId(`service-row-${SERVICES.haircut.id}`))
        .getByRole('link', { name: 'Haircut' })
        .getAttribute('href'),
    ).toBe(`/settings/services/${SERVICES.haircut.id}`);
    expect(screen.getByTestId('service-new').textContent).toBe('New service');
    fireEvent.click(screen.getByTestId('service-new'));
    expect(push).toHaveBeenCalledWith('/settings/services/new');
    // No badge on an ACTIVE service (AD-CMP-05 master data), no flag on a priced one.
    expect(
      screen.getByTestId('services-list').querySelector('[data-slot="status-badge"]'),
    ).toBeNull();
    expect(screen.queryByText(/No price/)).toBeNull();
  });

  it('Scenario: The Myanmar screen on a phone — three cards in order', async () => {
    mockViewport(360);
    listOf([SERVICES.haircut, SERVICES.shave, SERVICES.hairWash]);
    renderPos(<ServicesScreen />, {
      me: SERVICE_PEOPLE.kyawZin,
      branchId: ALL_BRANCHES,
      locale: 'my',
    });
    await screen.findByTestId(`service-row-${SERVICES.haircut.id}`);
    expect(names()).toStrictEqual(['ဆံပင်ညှပ်', 'မုတ်ဆိတ်ရိတ်', 'ခေါင်းလျှော်']);
    expect(
      screen.getByTestId(`service-row-${SERVICES.shave.id}`).closest('[data-slot="card"]'),
    ).not.toBeNull();
  });

  it('Scenario: A service without a price — the flag names the branch; an INACTIVE one has the muted badge', async () => {
    const kids = service(FIXTURE_IDS.services.HAIRCUT, {
      name_mm: 'ကလေးဆံပင်ညှပ်',
      name_en: 'Kids haircut',
      sort_order: 4,
      branch_ids: [branches.B3],
      unpriced_branch_ids: [branches.B3],
      duration_range: { min: 20, max: 20 },
    });
    const off = { ...SERVICES.shave, status: ServiceStatus.INACTIVE };
    listOf([kids, off]);
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: ALL_BRANCHES });
    const row = (await screen.findByTestId(`service-row-${kids.id}`)).closest('tr') as HTMLElement;
    expect(within(row).getByText('No price at B3')).toBeTruthy();
    expect(within(row).getByText('20 min')).toBeTruthy();
    const shave = screen.getByTestId(`service-row-${off.id}`).closest('tr') as HTMLElement;
    expect(within(shave).getByText('Inactive')).toBeTruthy();
  });

  it('a service sold nowhere shows a dash for branches and duration', async () => {
    listOf([
      service(SERVICES.haircut.id, {
        name_mm: 'a',
        name_en: 'Idle',
        sort_order: 1,
        branch_ids: [],
        duration_range: { min: 0, max: 0 },
      }),
    ]);
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: ALL_BRANCHES });
    const row = (await screen.findByTestId(`service-row-${SERVICES.haircut.id}`)).closest(
      'tr',
    ) as HTMLElement;
    const cells = within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect([cells[3], cells[4]]).toStrictEqual(['—', '—']);
  });

  it('Scenario: Search and branch — the request carries the text, the status chip and the branch of the chip', async () => {
    listOf([SERVICES.haircut], {
      [`GET /api/v1/services?limit=25&status=0&status=1&branch_id=${branches.B3}`]: page([
        SERVICES.haircut,
      ]),
      [`GET /api/v1/services?limit=25&q=hair&status=1&branch_id=${branches.B3}`]: page([
        SERVICES.haircut,
      ]),
      [`GET /api/v1/services?limit=25&status=1&branch_id=${branches.B3}`]: page([SERVICES.haircut]),
    });
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: branches.B3 });
    await screen.findByTestId(`service-row-${SERVICES.haircut.id}`);
    expect(asked()).toContain(
      `/api/v1/services?limit=25&status=0&status=1&branch_id=${branches.B3}`,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Active' }));
    await waitFor(() =>
      expect(asked()).toContain(`/api/v1/services?limit=25&status=1&branch_id=${branches.B3}`),
    );
    fireEvent.change(screen.getByPlaceholderText('Search services'), { target: { value: 'hair' } });
    await waitFor(() =>
      expect(asked()).toContain(
        `/api/v1/services?limit=25&q=hair&status=1&branch_id=${branches.B3}`,
      ),
    );
    // Let the last page land before the test ends (no render after the viewport stub is removed).
    await screen.findByTestId(`service-row-${SERVICES.haircut.id}`);
  });

  it('pages by cursor — the next page is asked with the cursor the server gave', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/services?limit=25&status=0&status=1': page([SERVICES.haircut], 'c1'),
      'GET /api/v1/services?limit=25&cursor=c1&status=0&status=1': page([SERVICES.shave]),
      [`GET ${CATEGORIES}`]: json(200, { items: [CATEGORY] }),
    });
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: ALL_BRANCHES });
    await screen.findByTestId(`service-row-${SERVICES.haircut.id}`);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByTestId(`service-row-${SERVICES.shave.id}`);
    expect(names()).toStrictEqual(['Shave']);
  });

  it('an empty filtered list says so; a failed load shows the error with Retry', async () => {
    listOf([]);
    const { unmount } = renderPos(<ServicesScreen />, {
      me: SERVICE_PEOPLE.kyawZin,
      branchId: ALL_BRANCHES,
    });
    expect(await screen.findByText('No services match this filter.')).toBeTruthy();
    unmount();
    routeFetch(fetchMock, {
      'GET /api/v1/services?limit=25&status=0&status=1': json(500, problem(500, 'internal_error')),
      [`GET ${CATEGORIES}`]: json(200, { items: [CATEGORY] }),
    });
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: ALL_BRANCHES });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('Scenario: Ma Hnin sees the list without New service; Ko Aung gets the forbidden page and no request', async () => {
    listOf([SERVICES.haircut], {
      [`GET /api/v1/services?limit=25&status=0&status=1&branch_id=${branches.B3}`]: page([
        SERVICES.haircut,
      ]),
    });
    const { unmount } = renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.hnin });
    await screen.findByTestId(`service-row-${SERVICES.haircut.id}`);
    expect(screen.queryByTestId('service-new')).toBeNull();
    unmount();
    fetchMock.mockClear();
    renderPos(<ServicesScreen />, { me: SERVICE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(asked().filter((url) => url.includes('/services'))).toStrictEqual([]);
  });
});
