// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StockCountStatus } from '@point/shared';

import {
  COUNT_IDS,
  HNIN_COUNTS,
  READER_COUNTS,
  cancelledCountOf,
  countOf,
  postedCountOf,
  reviewOf,
} from '../../../../../../test/count-fixtures';
import { renderPos } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import { AUNG, CATEGORIES, REASONS, stockFetch } from '../../../../../../test/stock-fixtures';
import { BRANCHES } from '../../../../../../test/transfer-fixtures';
import { mockViewport } from '../../../../../../test/viewport';

// add-stock-counts tasks 6.4 / 6.5 — spec "The count screen is a blind entry step" and "The review step shows the
// differences and posts the count" (AD-STK-05 · AD-WIZ-01 · AD-DET-03 · AD-RSN-01 · AD-PERM-02 · design D13): the
// steps Count › Review › Post, Cancel with a reason, the lock banners of a POSTED and a CANCELLED count with their
// values as text, and the reader who sees a blind count as text and is never offered the review.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/stock/counts/${COUNT_IDS.C1}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { CountScreen } = await import('./count-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(360);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const COUNT_PATH = `/stock-counts/${COUNT_IDS.C1}`;

function routes(stored = countOf(), extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    [`GET ${COUNT_PATH}`]: () => json(200, stored),
    [`GET ${COUNT_PATH}/review`]: (url) => {
      const filter = url.searchParams.get('filter');
      return json(200, reviewOf(filter === 'uncounted' || filter === 'different' ? filter : 'all'));
    },
    'GET /branches': () => json(200, BRANCHES),
    'GET /product-categories': () => json(200, CATEGORIES),
    'GET /stock-adjustment-reasons': () => json(200, REASONS),
    ...extra,
  });
}

describe('The count page', () => {
  it('Scenario: A count in progress opens on step Count — 0 / 3 counted, blind lines, Count › Review › Post', async () => {
    routes();
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    expect(await screen.findByText('0 / 3 counted')).toBeTruthy();
    expect(screen.getByText('Point 3.0')).toBeTruthy();
    for (const label of ['Count', 'Review', 'Post']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByTestId('count-add')).toBeTruthy();
    expect(screen.getByTestId('count-cancel')).toBeTruthy();
  });

  it('Review moves to the review step, which asks for the review of this count only now', async () => {
    const calls = routes(
      countOf({
        lines: {
          POMADE: { counted: 4 },
          HAIR_COLOUR_BLACK: { counted: 3 },
          SHAMPOO: { counted: 3 },
        },
      }),
    );
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    await screen.findByText('3 / 3 counted');
    expect(calls.some((call) => call.url.pathname.endsWith('/review'))).toBe(false);
    fireEvent.click(screen.getByTestId('count-review-next'));
    expect(await screen.findByTestId('count-review-table')).toBeTruthy();
    expect(calls.some((call) => call.url.pathname.endsWith('/review'))).toBe(true);
    fireEvent.click(screen.getByTestId('count-back'));
    expect(await screen.findByTestId('count-entry')).toBeTruthy();
  });

  it('Scenario: Add a product found on the shelf opens the picker for the count’s branch', async () => {
    const calls = routes(countOf(), {
      'GET /products/picker': () => json(200, { items: [] }),
    });
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-add'));
    expect(await screen.findByTestId('add-found-dialog')).toBeTruthy();
    await waitFor(() =>
      expect(
        calls.find((call) => call.url.pathname.endsWith('/products/picker'))?.url.search,
      ).toContain('purpose=count'),
    );
  });

  it('Scenario: Cancel with a reason — the reason is sent, the cancelled lock banner shows and the fields become text', async () => {
    const cancelled = cancelledCountOf();
    const calls = routes(countOf(), {
      [`POST ${COUNT_PATH}/cancel`]: () => json(200, cancelled),
    });
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-cancel'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Nothing is posted; the count is kept as cancelled.');
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'Started by mistake' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel count' }));
    expect(await screen.findByText('Cancelled · 05/Oct/2026 10:15 AM')).toBeTruthy();
    const post = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toStrictEqual({ reason: 'Started by mistake' });
    expect(screen.queryByTestId('count-entry')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Cancel asks for a reason before it sends anything', async () => {
    const calls = routes();
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-cancel'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel count' }));
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('a refusal of the cancel is the message in the dialog', async () => {
    routes(countOf(), {
      [`POST ${COUNT_PATH}/cancel`]: () =>
        json(
          409,
          problem(409, 'invalid_transition', { context: { status: StockCountStatus.POSTED } }),
        ),
    });
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    fireEvent.click(await screen.findByTestId('count-cancel'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Late' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel count' }));
    expect(await within(dialog).findByText('This can no longer be changed here.')).toBeTruthy();
  });
});

describe('A count that is no longer open', () => {
  it('Scenario: A posted count shows the lock banner with who and when, and the values as text', async () => {
    const calls = routes(postedCountOf());
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    expect(await screen.findByText('Posted by Ma Hnin · 05/Oct/2026 10:30 AM')).toBeTruthy();
    const table = screen.getByTestId('count-values');
    const pomade = within(table).getByText('Pomade').closest('tr') as HTMLElement;
    expect(
      within(pomade)
        .getAllByRole('cell')
        .map((cell) => cell.textContent?.trim()),
    ).toStrictEqual(['PomadePMD-001Lost', '5', '4', '−1']);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('count-review-next')).toBeNull();
    expect(screen.queryByTestId('count-cancel')).toBeNull();
    expect(calls.some((call) => call.url.pathname.endsWith('/review'))).toBe(false);
  });

  it('Scenario: A cancelled count shows its lock banner and the lines as text, not the steps', async () => {
    routes(cancelledCountOf());
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    expect(await screen.findByText('Cancelled · 05/Oct/2026 10:15 AM')).toBeTruthy();
    expect(screen.getByTestId('count-values')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('A reader without stock.count', () => {
  it.each([
    ['a holder of stock.view', READER_COUNTS],
    ['a barber with stock.usage', AUNG],
  ])('%s reads a blind count as text and is offered no step and no review', async (_name, me) => {
    const calls = routes(countOf({ lines: { POMADE: { counted: 4 } } }));
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me });
    const table = await screen.findByTestId('count-values');
    expect(within(table).getByText('Pomade')).toBeTruthy();
    expect(within(table).getAllByText('Not counted')).toHaveLength(2);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('count-review-next')).toBeNull();
    expect(screen.queryByTestId('count-add')).toBeNull();
    expect(screen.queryByTestId('count-cancel')).toBeNull();
    expect(table.textContent).not.toMatch(/System|Difference/);
    expect(calls.some((call) => call.url.pathname.endsWith('/review'))).toBe(false);
  });
});

describe('A count that cannot be read', () => {
  it('shows the error state with a retry for a failed load', async () => {
    stockFetch(fetchMock, {
      [`GET ${COUNT_PATH}`]: () => json(500, problem(500, 'internal_error')),
    });
    renderPos(<CountScreen id={COUNT_IDS.C1} />, { me: HNIN_COUNTS });
    expect(await screen.findByRole('button', { name: 'Retry' }, { timeout: 5000 })).toBeTruthy();
  });
});
