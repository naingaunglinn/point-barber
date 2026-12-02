// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import {
  AUNG,
  CATEGORIES,
  REASONS,
  STOCK_IDS,
  VIEWER,
  levelOf,
  movementOf,
  pickOf,
  stockFetch,
} from '../../../../../test/stock-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-stock-levels-usage task 7.2 — spec "The Usage screen records a bottle in three taps and checks a lost reply"
// (AD-STK-05 · AD-LAY-06 · AD-NET-01 / 02 · design D9 · D14): the picker list, three taps to a saved usage with the
// warning as a toast, the key made when the sheet opens, the 15-second check with *Retry* on the same key, the
// one-time branch choice on `branch_required`, *My recent usage* and the refused page.
const toastSuccess = vi.hoisted(() => vi.fn());
const toastWarning = vi.hoisted(() => vi.fn());
vi.mock('@point/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@point/ui')>()),
  toast: { success: toastSuccess, warning: toastWarning },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/usage',
  useSearchParams: () => new URLSearchParams(),
}));
const { UsageScreen } = await import('./usage-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  toastSuccess.mockReset();
  toastWarning.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(360);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const keyOf = (init: RequestInit | undefined) => new Headers(init?.headers).get('Idempotency-Key');
const USAGE_ID = '0199a3f2-0000-7000-8020-0000000000a1';

// Shampoo went from 3 to 2: at its threshold of 2, so the answer warns `low_stock` (spec "Three taps").
const SAVED = {
  movement: movementOf(USAGE_ID, 'SHAMPOO', { balance_after: 2 }),
  level: levelOf('SHAMPOO', { quantity_on_hand: 2, effective_threshold: 2 }),
  warnings: [
    {
      code: 'low_stock',
      params: {
        branch_id: STOCK_IDS.B3,
        product_id: STOCK_IDS.SHAMPOO,
        quantity_on_hand: 2,
        threshold: 2,
      },
    },
  ],
};

function routes(extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    'GET /products/picker': () =>
      json(200, {
        items: [
          pickOf('SHAMPOO', { quantity_on_hand: 3, recent: true }),
          pickOf('HAIR_COLOUR_BLACK', { quantity_on_hand: 3 }),
          pickOf('POMADE'),
        ],
      }),
    'GET /me/stock-usages': () =>
      json(200, { items: [movementOf(USAGE_ID, 'POMADE', { balance_after: 4 })] }),
    'GET /product-categories': () => json(200, CATEGORIES),
    'GET /stock-adjustment-reasons': () => json(200, REASONS),
    ...extra,
  });
}

const pickShampoo = async () =>
  fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`));

describe('Usage', () => {
  it('Scenario: Three taps — Shampoo then Save records one usage and the low-stock toast shows', async () => {
    const calls = routes({ 'POST /stock-usages': () => json(201, SAVED) });
    renderPos(<UsageScreen />, { me: AUNG });
    // 1 (Usage) is the screen itself: 2 — the product, 3 — Save.
    await pickShampoo();
    fireEvent.click(await screen.findByTestId('usage-save'));
    await waitFor(() => expect(toastWarning).toHaveBeenCalled());
    expect(toastWarning.mock.calls[0]?.[0]).toBe('Low stock: Shampoo 2 left at Point 3.0.');
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(1);
    // The quantity is preset to 1 and no branch is sent: the server picks it (P6-RULE-06).
    expect(bodyOf(posts[0]?.init)).toStrictEqual({ product_id: STOCK_IDS.SHAMPOO, quantity: 1 });
    expect(keyOf(posts[0]?.init)).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.queryByTestId('usage-sheet')).toBeNull());
  });

  it('the list opens with the recent product marked and the quantities', async () => {
    routes();
    renderPos(<UsageScreen />, { me: AUNG });
    const row = await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`);
    expect(within(row).getByText('Recent')).toBeTruthy();
    expect(screen.getByTestId('stock-usage').textContent).toContain('Used up a bottle/box');
  });

  it('a negative result is announced with its minus', async () => {
    routes({
      'POST /stock-usages': () =>
        json(201, {
          ...SAVED,
          warnings: [
            {
              code: 'negative_stock',
              params: {
                branch_id: STOCK_IDS.B3,
                product_id: STOCK_IDS.SHAMPOO,
                quantity_on_hand: -1,
              },
            },
            { code: 'low_stock', params: { branch_id: STOCK_IDS.B3, quantity_on_hand: -1 } },
          ],
        }),
    });
    renderPos(<UsageScreen />, { me: AUNG });
    await pickShampoo();
    fireEvent.click(await screen.findByTestId('usage-save'));
    await waitFor(() => expect(toastWarning).toHaveBeenCalled());
    expect(toastWarning.mock.calls[0]?.[0]).toBe('Stock of Shampoo at Point 3.0 is now −1.');
  });

  it('a save without a warning says Saved', async () => {
    routes({ 'POST /stock-usages': () => json(201, { ...SAVED, warnings: [] }) });
    renderPos(<UsageScreen />, { me: AUNG });
    await pickShampoo();
    fireEvent.click(await screen.findByTestId('usage-save'));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Saved'));
  });

  it('the quantity steps from 1 to 99 and goes into the request; the reason and note are folded', async () => {
    const calls = routes({ 'POST /stock-usages': () => json(201, { ...SAVED, warnings: [] }) });
    renderPos(<UsageScreen />, { me: AUNG });
    await pickShampoo();
    const sheet = await screen.findByTestId('usage-sheet');
    expect(within(sheet).queryByTestId('usage-note')).toBeNull();
    expect((within(sheet).getByTestId('usage-less') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(sheet).getByTestId('usage-more'));
    fireEvent.click(within(sheet).getByTestId('usage-more'));
    expect(within(sheet).getByTestId('usage-quantity').textContent).toBe('3');
    fireEvent.click(within(sheet).getByTestId('usage-details'));
    fireEvent.change(within(sheet).getByTestId('usage-note'), { target: { value: ' spilled ' } });
    fireEvent.click(await within(sheet).findByRole('radio', { name: 'Damaged' }));
    fireEvent.click(screen.getByTestId('usage-save'));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)).toStrictEqual({
      product_id: STOCK_IDS.SHAMPOO,
      quantity: 3,
      adjustment_reason_id: STOCK_IDS.DAMAGED,
      note: 'spilled',
    });
  });

  it('Scenario: Choose the branch once — branch_required asks, then the same key goes again with the branch', async () => {
    let attempt = 0;
    const calls = routes({
      'POST /stock-usages': () => {
        attempt += 1;
        return attempt === 1
          ? json(
              422,
              problem(422, 'branch_required', {
                context: { branch_ids: [STOCK_IDS.B1, STOCK_IDS.B3] },
              }),
            )
          : json(201, SAVED);
      },
    });
    renderPos(<UsageScreen />, { me: AUNG });
    await pickShampoo();
    fireEvent.click(await screen.findByTestId('usage-save'));
    const group = await screen.findByTestId('usage-branches');
    expect(within(group).getByText('Which branch are you working at today?')).toBeTruthy();
    fireEvent.click(await screen.findByTestId(`usage-branch-${STOCK_IDS.B3}`));
    await waitFor(() => expect(toastWarning).toHaveBeenCalled());
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(bodyOf(posts[0]?.init)).not.toHaveProperty('branch_id');
    expect(bodyOf(posts[1]?.init)).toMatchObject({ branch_id: STOCK_IDS.B3 });
    expect(keyOf(posts[1]?.init)).toBe(keyOf(posts[0]?.init));
  });

  it('a refusal shows its message and keeps the sheet and its key for the next tap', async () => {
    let attempt = 0;
    const calls = routes({
      'POST /stock-usages': () => {
        attempt += 1;
        return attempt === 1 ? json(422, problem(422, 'product_archived')) : json(201, SAVED);
      },
    });
    renderPos(<UsageScreen />, { me: AUNG });
    await pickShampoo();
    fireEvent.click(await screen.findByTestId('usage-save'));
    expect((await screen.findByTestId('usage-alert')).textContent).toContain('archived');
    fireEvent.click(screen.getByTestId('usage-save'));
    await waitFor(() => expect(toastWarning).toHaveBeenCalled());
    const posts = calls.filter((call) => call.method === 'POST');
    expect(keyOf(posts[1]?.init)).toBe(keyOf(posts[0]?.init));
  });

  it('Scenario: The reply was lost — after 15 s it checks, finds nothing, and Retry sends the same key', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let attempt = 0;
    const calls = routes({
      'POST /stock-usages': () => {
        attempt += 1;
        return attempt === 1 ? new Promise<Response>(() => undefined) : json(201, SAVED);
      },
    });
    // The lookup path carries the key: answer any `/me/requests/…` with 404.
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input, init) => {
      if (new URL(String(input), 'http://localhost').pathname.includes('/me/requests/')) {
        calls.push({ method: 'GET', url: new URL(String(input), 'http://localhost'), init });
        return json(404, problem(404, 'not_found'));
      }
      return base === undefined ? json(404, problem(404, 'not_found')) : base(input, init);
    });
    renderPos(<UsageScreen />, { me: AUNG });
    await pickShampoo();
    fireEvent.click(await screen.findByTestId('usage-save'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect((await screen.findByTestId('usage-not-saved')).textContent).toBe(
      "It wasn't saved. Try again.",
    );
    fireEvent.click(screen.getByTestId('usage-retry'));
    await waitFor(() => expect(toastWarning).toHaveBeenCalled());
    const posts = calls.filter((call) => call.method === 'POST');
    const lookup = calls.find((call) => call.url.pathname.includes('/me/requests/'));
    expect(posts).toHaveLength(2);
    expect(keyOf(posts[1]?.init)).toBe(keyOf(posts[0]?.init));
    expect(lookup?.url.pathname.endsWith(String(keyOf(posts[0]?.init)))).toBe(true);
  });

  it('Scenario: My recent usage lists what the barber recorded', async () => {
    routes();
    renderPos(<UsageScreen />, { me: AUNG });
    const list = await screen.findByTestId('my-usages');
    expect(within(list).getByText('Pomade')).toBeTruthy();
    expect(within(list).getByText('−1')).toBeTruthy();
  });

  it('an empty history says so', async () => {
    routes({ 'GET /me/stock-usages': () => json(200, { items: [] }) });
    renderPos(<UsageScreen />, { me: AUNG });
    expect(await screen.findByText('Nothing recorded in the last 30 days.')).toBeTruthy();
  });

  it('Scenario: No `stock.usage` — the 403 page and no request', () => {
    const calls = routes();
    renderPos(<UsageScreen />, { me: VIEWER });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});
