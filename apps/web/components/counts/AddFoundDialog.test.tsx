// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COUNT_IDS, HNIN_COUNTS, countOf } from '../../test/count-fixtures';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { CATEGORIES, STOCK_IDS, pickOf, stockFetch } from '../../test/stock-fixtures';
import { mockViewport } from '../../test/viewport';

// add-stock-counts task 6.4 — spec "The count screen is a blind entry step", scenario "Add a product found on the
// shelf" (P6.CNT.05 · design D13): the picker of the count's branch with `purpose=count` and no quantity in its
// rows, then an optional quantity, then `POST /v1/stock-counts/<id>/items`.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/stock/counts/${COUNT_IDS.C1}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { AddFoundDialog } = await import('./AddFoundDialog');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));

function setup(post: () => Response = () => json(200, countOf())) {
  const calls = stockFetch(fetchMock, {
    'GET /products/picker': () =>
      json(200, { items: [pickOf('POMADE', { quantity_on_hand: 5 }), pickOf('SHAMPOO')] }),
    'GET /product-categories': () => json(200, CATEGORIES),
    [`POST /stock-counts/${COUNT_IDS.C1}/items`]: post,
  });
  const onClose = vi.fn();
  renderPos(<AddFoundDialog countId={COUNT_IDS.C1} branchId={COUNT_IDS.B3} onClose={onClose} />, {
    me: HNIN_COUNTS,
  });
  return { calls, onClose };
}

describe('AddFoundDialog', () => {
  it('Scenario: Add Pomade with quantity 5 — the picker is for purpose count and shows no quantity', async () => {
    const { calls, onClose } = setup();
    const row = await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    expect(row.textContent).not.toMatch(/\b5\b/);
    const picker = calls.find((call) => call.url.pathname.endsWith('/products/picker'));
    expect(picker?.url.searchParams.get('purpose')).toBe('count');
    expect(picker?.url.searchParams.get('branch_id')).toBe(COUNT_IDS.B3);
    fireEvent.click(row);
    expect(screen.getByTestId('count-add-product').textContent).toBe('Pomade');
    fireEvent.change(screen.getByTestId('count-add-quantity'), { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('count-add-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)).toStrictEqual({ product_id: STOCK_IDS.POMADE, counted_quantity: 5 });
  });

  it('the quantity is optional: left blank, the body names the product only', async () => {
    const { calls, onClose } = setup();
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`));
    fireEvent.click(screen.getByTestId('count-add-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toStrictEqual({
      product_id: STOCK_IDS.SHAMPOO,
    });
  });

  it('a product already on the count is the message at the top and the dialog stays open', async () => {
    const { onClose } = setup(() => json(409, problem(409, 'already_in_count')));
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`));
    fireEvent.click(screen.getByTestId('count-add-confirm'));
    expect(await screen.findByText('This product is already on the count.')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a quantity that is not a whole number is refused at the field and not sent', async () => {
    const { calls } = setup();
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`));
    fireEvent.change(screen.getByTestId('count-add-quantity'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByTestId('count-add-confirm'));
    expect(await screen.findByText('This value has the wrong format.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });
});
