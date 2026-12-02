// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mockViewport } from '../../test/viewport';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import {
  CATEGORIES,
  HNIN,
  REASONS,
  STOCK_IDS,
  levelOf,
  pickOf,
  stockFetch,
} from '../../test/stock-fixtures';

// add-stock-levels-usage task 6.5 — spec "The adjustment dialog records an addition or a removal with a reason"
// (AD-STK-05 · AD-FORM-04 / 14 · AD-NET-01): the product preset from a levels row, Add / Remove with a
// quantity sent as ± `quantity_delta`, the reason required, and one `Idempotency-Key` from opening to the answer.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => new URLSearchParams(),
}));
const { AdjustmentDialog } = await import('./AdjustmentDialog');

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

const POMADE = levelOf('POMADE').product;
const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const keyOf = (init: RequestInit | undefined) => new Headers(init?.headers).get('Idempotency-Key');
const RESULT = { movement: {}, level: levelOf('POMADE', { quantity_on_hand: 4 }), warnings: [] };

function open(extra: { product?: typeof POMADE } = { product: POMADE }) {
  const onClose = vi.fn();
  renderPos(<AdjustmentDialog branchId={STOCK_IDS.B3} {...extra} onClose={onClose} />, {
    me: HNIN,
  });
  return onClose;
}

describe('AdjustmentDialog', () => {
  it('Scenario: Remove one damaged jar — quantity_delta −1 with the reason, one key', async () => {
    const calls = stockFetch(fetchMock, {
      'GET /stock-adjustment-reasons': () => json(200, REASONS),
      'POST /stock-adjustments': () => json(201, RESULT),
    });
    const onClose = open();
    expect(screen.getByTestId('adjust-product').textContent).toBe('Pomade');
    fireEvent.click(screen.getByTestId('adjust-remove'));
    fireEvent.change(screen.getByRole('textbox', { name: /Quantity/ }), { target: { value: '1' } });
    fireEvent.click(await screen.findByRole('radio', { name: 'Damaged' }));
    fireEvent.click(screen.getByTestId('adjust-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)).toStrictEqual({
      branch_id: STOCK_IDS.B3,
      product_id: STOCK_IDS.POMADE,
      quantity_delta: -1,
      reason_id: STOCK_IDS.DAMAGED,
    });
    expect(keyOf(post?.init)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('Scenario: Add 5 with a note — a positive delta and the trimmed note', async () => {
    const calls = stockFetch(fetchMock, {
      'GET /stock-adjustment-reasons': () => json(200, REASONS),
      'POST /stock-adjustments': () => json(201, RESULT),
    });
    const onClose = open();
    fireEvent.change(screen.getByRole('textbox', { name: /Quantity/ }), { target: { value: '5' } });
    fireEvent.click(await screen.findByRole('radio', { name: 'Entry error' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: ' Box found in the store room ' },
    });
    fireEvent.click(screen.getByTestId('adjust-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toMatchObject({
      quantity_delta: 5,
      reason_id: STOCK_IDS.ENTRY_ERROR,
      note: 'Box found in the store room',
    });
  });

  it('Scenario: The reason is required — the message shows under Reason and nothing is sent', async () => {
    const calls = stockFetch(fetchMock, {
      'GET /stock-adjustment-reasons': () => json(200, REASONS),
    });
    open();
    await screen.findByRole('radio', { name: 'Damaged' });
    fireEvent.change(screen.getByRole('textbox', { name: /Quantity/ }), { target: { value: '1' } });
    fireEvent.click(screen.getByTestId('adjust-save'));
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(document.querySelector('[data-slot="field-message"], [role="alert"]')).not.toBeNull();
  });

  it('a quantity of 0 or above 100,000 sends nothing', async () => {
    const calls = stockFetch(fetchMock, {
      'GET /stock-adjustment-reasons': () => json(200, REASONS),
    });
    open();
    fireEvent.click(await screen.findByRole('radio', { name: 'Lost' }));
    for (const value of ['0', '100001']) {
      fireEvent.change(screen.getByRole('textbox', { name: /Quantity/ }), { target: { value } });
      fireEvent.click(screen.getByTestId('adjust-save'));
    }
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('a retry after a refusal sends the same key', async () => {
    let attempts = 0;
    const calls = stockFetch(fetchMock, {
      'GET /stock-adjustment-reasons': () => json(200, REASONS),
      'POST /stock-adjustments': () => {
        attempts += 1;
        return attempts === 1 ? json(422, problem(422, 'product_archived')) : json(201, RESULT);
      },
    });
    const onClose = open();
    fireEvent.change(screen.getByRole('textbox', { name: /Quantity/ }), { target: { value: '2' } });
    fireEvent.click(await screen.findByRole('radio', { name: 'Lost' }));
    fireEvent.click(screen.getByTestId('adjust-save'));
    expect(await screen.findByTestId('adjust-alert')).toBeTruthy();
    fireEvent.click(screen.getByTestId('adjust-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const keys = calls.filter((call) => call.method === 'POST').map((call) => keyOf(call.init));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('without a preset product the picker (purpose adjust) chooses it', async () => {
    const calls = stockFetch(fetchMock, {
      'GET /stock-adjustment-reasons': () => json(200, REASONS),
      'GET /products/picker': () => json(200, { items: [pickOf('SHAMPOO')] }),
      'GET /product-categories': () => json(200, CATEGORIES),
    });
    open({});
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`));
    expect(screen.getByTestId('adjust-product').textContent).toBe('Shampoo');
    const picker = calls.find((call) => call.url.pathname.endsWith('/products/picker'));
    expect(picker?.url.searchParams.get('purpose')).toBe('adjust');
  });
});
