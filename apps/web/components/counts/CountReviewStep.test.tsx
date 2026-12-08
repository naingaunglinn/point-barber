// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@point/ui';

import { countKeys } from '../../lib/counts/count.keys';
import {
  COUNT_IDS,
  HNIN_COUNTS,
  countOf,
  postedCountOf,
  reviewOf,
} from '../../test/count-fixtures';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { STOCK_IDS, stockFetch } from '../../test/stock-fixtures';
import { BRANCHES } from '../../test/transfer-fixtures';
import { mockViewport } from '../../test/viewport';

// add-stock-counts task 6.5 — spec "The review step shows the differences and posts the count" (AD-STK-05 ·
// AD-CONF-01 / 02 · AD-DET-03 · AD-TOAST-01 · design D13): the tabs and their filter in the request, the summary,
// Post count only with nothing uncounted, the confirmation with the branch / products / short / over and "This
// can't be undone.", `expected_updated_at` from the loaded count, `conflict` reloads, `count_incomplete` opens
// Uncounted, and the toasts.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/stock/counts/${COUNT_IDS.C1}`,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@point/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@point/ui')>();
  return { ...original, toast: { success: vi.fn(), warning: vi.fn() } };
});
const { CountReviewStep } = await import('./CountReviewStep');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.warning).mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(360);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const FULL = { POMADE: { counted: 4 }, HAIR_COLOUR_BLACK: { counted: 3 }, SHAMPOO: { counted: 3 } };
const COUNT = countOf({ lines: FULL, updated_at: '2026-10-05T10:20:00.000+06:30' });

function setup(
  extra: Parameters<typeof stockFetch>[1] = {},
  review: (filter: string) => Response = (filter) =>
    json(200, reviewOf(filter === 'uncounted' || filter === 'different' ? filter : 'all')),
) {
  const calls = stockFetch(fetchMock, {
    [`GET /stock-counts/${COUNT_IDS.C1}/review`]: (url) =>
      review(url.searchParams.get('filter') ?? 'all'),
    'GET /branches': () => json(200, BRANCHES),
    ...extra,
  });
  const onBack = vi.fn();
  const onReload = vi.fn();
  const view = renderPos(<CountReviewStep count={COUNT} onBack={onBack} onReload={onReload} />, {
    me: HNIN_COUNTS,
  });
  view.client.setQueryData(countKeys.one(COUNT.id), COUNT);
  return { calls, onBack, onReload, ...view };
}

const POST_PATH = `POST /stock-counts/${COUNT_IDS.C1}/post`;

describe('CountReviewStep', () => {
  it('Scenario: One short — Different lists Pomade 5 / 4 / −1 and the summary says 3 counted, 1 different, short 1', async () => {
    const { calls } = setup();
    fireEvent.click(screen.getByTestId('count-tab-different'));
    const table = await screen.findByTestId('count-review-table');
    await waitFor(() =>
      expect(calls.some((call) => call.url.searchParams.get('filter') === 'different')).toBe(true),
    );
    await waitFor(() => expect(within(table).queryByText('Shampoo')).toBeNull());
    const row = within(table).getByText('Pomade').closest('tr') as HTMLElement;
    expect(
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent?.trim()),
    ).toStrictEqual(['PomadePMD-001', '5', '4', '−1']);
    expect(screen.getByTestId('count-summary-counted').textContent).toBe('3');
    expect(screen.getByTestId('count-summary-uncounted').textContent).toBe('0');
    expect(screen.getByTestId('count-summary-different').textContent).toBe('1');
    expect(screen.getByTestId('count-summary-short').textContent).toBe('1');
    expect(screen.getByTestId('count-summary-over').textContent).toBe('0');
  });

  it('Scenario: Something is still uncounted — Post count is not offered and Uncounted lists the line', async () => {
    setup({}, (filter) =>
      json(
        200,
        reviewOf(
          filter === 'all' || filter === 'uncounted' || filter === 'different' ? filter : 'all',
          {
            POMADE: 4,
            HAIR_COLOUR_BLACK: null,
            SHAMPOO: 3,
          },
        ),
      ),
    );
    await screen.findByTestId('count-review-table');
    expect(screen.queryByTestId('count-post')).toBeNull();
    expect(screen.getByTestId('count-uncounted-left').textContent).toBe(
      'Count the 1 remaining products first.',
    );
    fireEvent.click(screen.getByTestId('count-tab-uncounted'));
    const table = await screen.findByTestId('count-review-table');
    await waitFor(() => expect(within(table).queryByText('Pomade')).toBeNull());
    expect(within(table).getByText('Hair colour black')).toBeTruthy();
    expect(within(table).getByText('Not counted')).toBeTruthy();
  });

  it('Scenario: Post one difference — the dialog names the branch, 1 product, short 1, over 0 and says it can’t be undone; the post carries the loaded updated_at', async () => {
    const posted = { ...postedCountOf(), warnings: [] };
    const { calls } = setup({ [POST_PATH]: () => json(200, posted) });
    fireEvent.click(await screen.findByTestId('count-post'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain(
      "Stock at Point 3.0 changes for 1 products: short 1, over 0. This can't be undone.",
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Post count' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Count posted.'));
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)).toStrictEqual({ expected_updated_at: COUNT.updated_at });
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('the warnings of the post are one warning toast after "Count posted."', async () => {
    const posted = {
      ...postedCountOf(),
      warnings: [
        {
          code: 'negative_stock',
          params: { branch_id: COUNT_IDS.B3, product_id: STOCK_IDS.POMADE, quantity_on_hand: -1 },
        },
        {
          code: 'low_stock',
          params: { branch_id: COUNT_IDS.B3, product_id: STOCK_IDS.SHAMPOO, quantity_on_hand: 1 },
        },
      ],
    };
    setup({ [POST_PATH]: () => json(200, posted) });
    fireEvent.click(await screen.findByTestId('count-post'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Post count' }),
    );
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(vi.mocked(toast.warning).mock.calls[0]?.[0]).toBe(
      'Count posted. Stock of Pomade at Point 3.0 is now −1. Stock of Shampoo at Point 3.0 is low: 1 left.',
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('a conflict reloads the count and the review under a message, nothing is posted twice', async () => {
    const { onReload, calls } = setup({ [POST_PATH]: () => json(409, problem(409, 'conflict')) });
    fireEvent.click(await screen.findByTestId('count-post'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Post count' }),
    );
    expect(await screen.findByTestId('count-review-alert')).toBeTruthy();
    expect(screen.getByText(/Someone saved this just now/)).toBeTruthy();
    expect(onReload).toHaveBeenCalled();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('count_incomplete opens the Uncounted tab', async () => {
    const { calls } = setup({
      [POST_PATH]: () => json(422, problem(422, 'count_incomplete', { context: { uncounted: 1 } })),
    });
    fireEvent.click(await screen.findByTestId('count-post'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Post count' }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('count-tab-uncounted').getAttribute('aria-selected')).toBe('true'),
    );
    await waitFor(() =>
      expect(calls.some((call) => call.url.searchParams.get('filter') === 'uncounted')).toBe(true),
    );
  });

  it('Back returns to the count step', async () => {
    const { onBack } = setup();
    await screen.findByTestId('count-review-table');
    fireEvent.click(screen.getByTestId('count-back'));
    expect(onBack).toHaveBeenCalled();
  });

  it('a failed review shows the error with a retry', async () => {
    setup({}, () => json(500, problem(500, 'internal_error')));
    expect(await screen.findByRole('button', { name: 'Retry' }, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByTestId('count-post')).toBeNull();
  });
});

// add-purchases task 7.8 — spec "The product page and the count review show the cost when it is given" (AD-STK-05 ·
// P6.CNT.06 · owner CN-R1 = A · PU8 ★): a *Cost* column and "Approx. cost of the differences" when the API gives
// them, nothing of cost when it gives null (a counter without `purchase.view`).
describe('CountReviewStep · cost (add-purchases 7.8)', () => {
  // Hair colour black 7 against 3 is not the spec's day; the arithmetic here is the fixture's own: Pomade 4 of 5 at
  // 9,000 and Shampoo 4 of 3 at 5,000 → 9,000 + 5,000 = 14,000.
  const COSTS = { POMADE: 9_000, SHAMPOO: 5_000 };
  const COUNTED = { POMADE: 4, HAIR_COLOUR_BLACK: 3, SHAMPOO: 4 };
  const withCost = (filter: string) =>
    json(
      200,
      reviewOf(filter === 'uncounted' || filter === 'different' ? filter : 'all', COUNTED, COSTS),
    );

  it('Scenario: A purchase viewer sees the Cost column and the approximate cost of the differences', async () => {
    setup({}, withCost);
    const table = await screen.findByTestId('count-review-table');
    expect(within(table).getByRole('columnheader', { name: 'Cost' })).toBeTruthy();
    const pomade = within(table).getByText('Pomade').closest('tr') as HTMLElement;
    expect(within(pomade).getAllByRole('cell').at(-1)?.textContent).toContain('9,000');
    // A line with no known cost shows a dash, never 0.
    const black = within(table).getByText('Hair colour black').closest('tr') as HTMLElement;
    expect(within(black).getAllByRole('cell').at(-1)?.textContent).toBe('–');
    expect(screen.getByTestId('count-summary-approxCost').textContent).toContain('14,000');
    expect(screen.getByText('Approx. cost of the differences')).toBeTruthy();
  });

  it('Scenario: A counter without a purchase code sees no cost at all', async () => {
    setup();
    await screen.findByTestId('count-review-table');
    expect(screen.queryByRole('columnheader', { name: 'Cost' })).toBeNull();
    expect(screen.queryByTestId('count-summary-approxCost')).toBeNull();
    expect(screen.queryByText('Approx. cost of the differences')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Ks/);
  });

  it('a count whose lines have no known cost shows neither the column nor the summary', async () => {
    setup({}, (filter) =>
      json(
        200,
        reviewOf(filter === 'uncounted' || filter === 'different' ? filter : 'all', COUNTED, {}),
      ),
    );
    await screen.findByTestId('count-review-table');
    expect(screen.queryByRole('columnheader', { name: 'Cost' })).toBeNull();
    expect(screen.queryByTestId('count-summary-approxCost')).toBeNull();
  });

  it('on a phone the cost sits under the product, so the table keeps its width', async () => {
    setup({}, withCost);
    const table = await screen.findByTestId('count-review-table');
    const pomade = within(table).getByText('Pomade').closest('tr') as HTMLElement;
    expect(
      within(pomade).getByTestId(`count-line-cost-${COUNT_IDS.I_POMADE}`).textContent,
    ).toContain('9,000');
  });
});
