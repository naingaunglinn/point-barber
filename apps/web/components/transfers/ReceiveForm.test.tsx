// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StockTransferStatus } from '@point/shared';
import { Toaster } from '@point/ui';

import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { STOCK_IDS, stockFetch } from '../../test/stock-fixtures';
import {
  AUNG_NO_CODE,
  BRANCHES,
  SHAMPOO_LINE,
  TRANSFER_IDS,
  sentTransferOf,
  transferOf,
} from '../../test/transfer-fixtures';
import { mockViewport } from '../../test/viewport';

// add-stock-transfers task 6.5 — spec "The receive form starts from the sent quantities" (AD-STK-04 · AD-RSN-02 ·
// AD-CMP-05 · design D7 · D11): every line prefilled with `quantity_sent`; a differing quantity shows the live
// "Short N" / "Over N" flag and a required reason; no note for the whole receipt; Receive sends every line once.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/stock/transfers/${TRANSFER_IDS.T1}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { ReceiveForm } = await import('./ReceiveForm');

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

const SENT = sentTransferOf();
const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const RECEIVE = `POST /stock-transfers/${TRANSFER_IDS.T1}/receive`;

function open(transfer = SENT, extra: Parameters<typeof stockFetch>[1] = {}) {
  const calls = stockFetch(fetchMock, { 'GET /branches': () => json(200, BRANCHES), ...extra });
  renderPos(
    <>
      <Toaster />
      <ReceiveForm transfer={transfer} />
    </>,
    { me: AUNG_NO_CODE },
  );
  return calls;
}
const quantity = () =>
  screen.getByTestId(`receive-quantity-${TRANSFER_IDS.L1}`) as HTMLInputElement;

describe('The receive form', () => {
  it('Scenario: Every line starts at the sent quantity, with no reason field and no receipt note', () => {
    open();
    expect(quantity().value).toBe('5');
    expect(screen.queryByTestId(`receive-difference-${TRANSFER_IDS.L1}`)).toBeNull();
    expect(screen.queryByLabelText('Note')).toBeNull();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it('Scenario: Ko Aung receives 4 of 5 — "Short 1", the reason is required, then the body carries it', async () => {
    const calls = open(SENT, {
      [RECEIVE]: () =>
        json(200, {
          ...transferOf({ status: StockTransferStatus.RECEIVED }),
          warnings: [{ code: 'short_received', params: {} }],
        }),
    });
    fireEvent.change(quantity(), { target: { value: '4' } });
    const difference = await screen.findByTestId(`receive-difference-${TRANSFER_IDS.L1}`);
    expect(difference.textContent).toContain('Short 1');
    fireEvent.click(screen.getByTestId('receive-submit'));
    expect(await screen.findByText('Enter a reason.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByTestId(`receive-reason-${TRANSFER_IDS.L1}`), {
      target: { value: 'One jar cracked on the way' },
    });
    fireEvent.click(screen.getByTestId('receive-submit'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toStrictEqual({
      items: [
        {
          item_id: TRANSFER_IDS.L1,
          quantity_received: 4,
          difference_reason: 'One jar cracked on the way',
        },
      ],
    });
    expect(await screen.findByText('Transfer received.')).toBeTruthy();
  });

  it('Scenario: More than sent is "Over N"; back to the sent quantity the reason goes and is not sent', async () => {
    const calls = open(SENT, {
      [RECEIVE]: () =>
        json(200, { ...transferOf({ status: StockTransferStatus.RECEIVED }), warnings: [] }),
    });
    fireEvent.change(quantity(), { target: { value: '6' } });
    expect(
      (await screen.findByTestId(`receive-difference-${TRANSFER_IDS.L1}`)).textContent,
    ).toContain('Over 1');
    fireEvent.change(screen.getByTestId(`receive-reason-${TRANSFER_IDS.L1}`), {
      target: { value: 'extra' },
    });
    fireEvent.change(quantity(), { target: { value: '5' } });
    await waitFor(() =>
      expect(screen.queryByTestId(`receive-difference-${TRANSFER_IDS.L1}`)).toBeNull(),
    );
    fireEvent.click(screen.getByTestId('receive-submit'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toStrictEqual({
      items: [{ item_id: TRANSFER_IDS.L1, quantity_received: 5 }],
    });
  });

  it('Scenario: Nothing arrived — 0 with a reason is allowed', async () => {
    const calls = open(SENT, {
      [RECEIVE]: () =>
        json(200, { ...transferOf({ status: StockTransferStatus.RECEIVED }), warnings: [] }),
    });
    fireEvent.change(quantity(), { target: { value: '0' } });
    fireEvent.change(await screen.findByTestId(`receive-reason-${TRANSFER_IDS.L1}`), {
      target: { value: 'Lost' },
    });
    fireEvent.click(screen.getByTestId('receive-submit'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init).items[0]).toStrictEqual({
      item_id: TRANSFER_IDS.L1,
      quantity_received: 0,
      difference_reason: 'Lost',
    });
  });

  it('Scenario: Two lines — both are sent once, in order', async () => {
    const two = sentTransferOf({ items: [...SENT.items, SHAMPOO_LINE] });
    const calls = open(two, {
      [RECEIVE]: () =>
        json(200, { ...transferOf({ status: StockTransferStatus.RECEIVED }), warnings: [] }),
    });
    expect(screen.getByTestId(`receive-quantity-${SHAMPOO_LINE.id}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('receive-submit'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init).items).toStrictEqual([
      { item_id: TRANSFER_IDS.L1, quantity_received: 5 },
      { item_id: SHAMPOO_LINE.id, quantity_received: 2 },
    ]);
    expect(STOCK_IDS.SHAMPOO).toBe(SHAMPOO_LINE.product.id);
  });

  it('Scenario: Someone received it first — the refusal is shown and nothing else changes', async () => {
    open(SENT, { [RECEIVE]: () => json(409, problem(409, 'invalid_transition')) });
    fireEvent.click(screen.getByTestId('receive-submit'));
    expect(await screen.findByText('This can no longer be changed here.')).toBeTruthy();
    expect(quantity().value).toBe('5');
  });
});
