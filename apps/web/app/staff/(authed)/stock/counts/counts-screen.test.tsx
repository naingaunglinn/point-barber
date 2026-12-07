// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  COUNT_IDS,
  HNIN_COUNTS,
  READER_COUNTS,
  countOf,
  listItemOf,
  openingListItemOf,
} from '../../../../../test/count-fixtures';
import { renderPos } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import {
  AUNG,
  CATEGORIES,
  STOCK_IDS,
  VIEWER,
  stockFetch,
} from '../../../../../test/stock-fixtures';
import { BRANCHES } from '../../../../../test/transfer-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-stock-counts tasks 6.2 / 6.3 — spec "The Stock counts screen lists the counts and starts one" (AD-STK-05 ·
// AD-LIST-01 / 02 / 05 · AD-PERM-02 · design D13): the counts of the chip's branch with progress and differences,
// the status chips and date range in the request, *Start count* behind `stock.count`, and the states.
let search = new URLSearchParams();
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/counts',
  useSearchParams: () => search,
}));
vi.mock('../../../../../lib/session/branch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../../../lib/session/branch')>();
  return {
    ...original,
    useBranch: () => ({ branchId: COUNT_IDS.B3, setBranchId: vi.fn(), startBranch: null }),
  };
});
const { CountsScreen } = await import('./counts-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
  window.history.replaceState(null, '', '/stock/counts');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const RUNNING = listItemOf();
const OPENING = openingListItemOf();

function routes(items = [RUNNING, OPENING], extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    'GET /stock-counts': () => json(200, { items, next_cursor: null, total: items.length }),
    'GET /branches': () => json(200, BRANCHES),
    'GET /product-categories': () => json(200, CATEGORIES),
    ...extra,
  });
}

describe('Stock counts list', () => {
  it('Scenario: The list at Point 3.0 — started, status, progress and the differences of a posted count', async () => {
    routes();
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    const running = (await screen.findByText(/05\/Oct\/2026 10:00 AM · Ma Hnin/)).closest(
      'tr',
    ) as HTMLElement;
    expect(within(running).getByText('In progress')).toBeTruthy();
    expect(within(running).getByText('2 / 3 counted')).toBeTruthy();
    const opening = screen
      .getByText(/01\/Oct\/2026 9:00 AM · Ma Hnin/)
      .closest('tr') as HTMLElement;
    expect(within(opening).getByText('Posted')).toBeTruthy();
    expect(within(opening).getByText('3 / 3 counted')).toBeTruthy();
    expect(within(opening).getByText('3 differ')).toBeTruthy();
  });

  it('Scenario: A row opens its count', async () => {
    routes();
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByText(/05\/Oct\/2026 10:00 AM · Ma Hnin/));
    expect(push).toHaveBeenCalledWith(`/stock/counts/${RUNNING.id}`);
  });

  it('on a phone the rows are cards with the same facts', async () => {
    mockViewport(360);
    routes();
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    const card = await screen.findByTestId(`count-row-${RUNNING.id}`);
    expect(card.textContent).toContain('05/Oct/2026 10:00 AM · Ma Hnin');
    expect(screen.getByText('2 / 3 counted')).toBeTruthy();
  });

  it('Scenario: The request asks for the branch of the chip, every status, 25 rows', async () => {
    const calls = routes();
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    await screen.findByText(/05\/Oct\/2026 10:00 AM/);
    const url = calls.find((call) => call.url.pathname.endsWith('/stock-counts'))?.url;
    expect(url?.searchParams.get('branch_id')).toBe(COUNT_IDS.B3);
    expect(url?.searchParams.get('limit')).toBe('25');
    expect(url?.searchParams.has('status')).toBe(false);
  });

  it('Scenario: A status chip goes to the request and the address', async () => {
    const calls = routes();
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    await screen.findByText(/05\/Oct\/2026 10:00 AM/);
    fireEvent.click(screen.getByRole('button', { name: 'In progress' }));
    await waitFor(() =>
      expect(calls.at(-1)?.url.searchParams.getAll('status')).toStrictEqual(['1']),
    );
    expect(window.location.search).toContain('status=1');
  });

  it('Scenario: The filters of the address come back', async () => {
    search = new URLSearchParams('status=2');
    const calls = routes();
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    await screen.findByText(/05\/Oct\/2026 10:00 AM/);
    const url = calls.find((call) => call.url.pathname.endsWith('/stock-counts'))?.url;
    expect(url?.searchParams.getAll('status')).toStrictEqual(['2']);
  });

  it('Scenario: Nothing yet — the empty state; with a filter it says so', async () => {
    routes([]);
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    expect(await screen.findByText('No counts yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }));
    expect(await screen.findByText('No count matches these filters.')).toBeTruthy();
  });

  it('a failed list shows the error with a retry', async () => {
    stockFetch(fetchMock, {
      'GET /stock-counts': () => json(500, problem(500, 'internal_error')),
      'GET /branches': () => json(200, BRANCHES),
    });
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    expect(await screen.findByRole('button', { name: 'Retry' }, { timeout: 5000 })).toBeTruthy();
  });

  it('Scenario: A user with no stock code gets the forbidden page and no request', () => {
    const calls = routes();
    renderPos(<CountsScreen />, { me: VIEWER });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});

describe('Start count', () => {
  it('Scenario: The Manager starts a whole-branch count — the body names the branch only, the count opens', async () => {
    const calls = routes([RUNNING], {
      'POST /stock-counts': () => json(201, countOf({ id: COUNT_IDS.C1 })),
    });
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-start'));
    fireEvent.click(await screen.findByTestId('count-start-confirm'));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/stock/counts/${COUNT_IDS.C1}`));
    const post = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toStrictEqual({ branch_id: COUNT_IDS.B3 });
  });

  it('Scenario: Chosen categories — the categories and the trimmed notes go in the body', async () => {
    const calls = routes([], {
      'POST /stock-counts': () => json(201, countOf()),
    });
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-start'));
    fireEvent.click(await screen.findByTestId('count-scope-categories'));
    fireEvent.click(await screen.findByTestId(`count-category-${STOCK_IDS.HAIR_CARE}`));
    fireEvent.change(screen.getByRole('textbox', { name: /Notes/ }), {
      target: { value: '  Weekend count ' },
    });
    fireEvent.click(screen.getByTestId('count-start-confirm'));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const post = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toStrictEqual({
      branch_id: COUNT_IDS.B3,
      category_ids: [STOCK_IDS.HAIR_CARE],
      notes: 'Weekend count',
    });
  });

  it('Chosen categories with none chosen asks for one and sends nothing', async () => {
    const calls = routes([]);
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-start'));
    fireEvent.click(await screen.findByTestId('count-scope-categories'));
    fireEvent.click(screen.getByTestId('count-start-confirm'));
    expect(await screen.findByText('This field is required.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('Scenario: A count is already running — the message with a link to it', async () => {
    routes([RUNNING], {
      'POST /stock-counts': () =>
        json(409, problem(409, 'count_in_progress', { context: { count_id: COUNT_IDS.C1 } })),
    });
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-start'));
    fireEvent.click(await screen.findByTestId('count-start-confirm'));
    const message = await screen.findByTestId('count-in-progress');
    expect(message.textContent).toContain('A count is already in progress at Point 3.0.');
    expect(screen.getByTestId('count-in-progress-link').getAttribute('href')).toBe(
      `/stock/counts/${COUNT_IDS.C1}`,
    );
  });

  it('a 422 nothing_to_count is the message at the category field', async () => {
    routes([], {
      'POST /stock-counts': () => json(422, problem(422, 'nothing_to_count')),
    });
    renderPos(<CountsScreen />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-start'));
    fireEvent.click(await screen.findByTestId('count-scope-categories'));
    fireEvent.click(await screen.findByTestId(`count-category-${STOCK_IDS.STYLING}`));
    fireEvent.click(screen.getByTestId('count-start-confirm'));
    expect(await screen.findByText('There is no product to count here.')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('Scenario: The reader and the barber have no Start count', async () => {
    routes();
    renderPos(<CountsScreen />, { me: READER_COUNTS });
    await screen.findByText(/05\/Oct\/2026 10:00 AM/);
    expect(screen.queryByTestId('count-start')).toBeNull();
    cleanup();
    renderPos(<CountsScreen />, { me: AUNG });
    await screen.findByText(/05\/Oct\/2026 10:00 AM/);
    expect(screen.queryByTestId('count-start')).toBeNull();
  });
});
