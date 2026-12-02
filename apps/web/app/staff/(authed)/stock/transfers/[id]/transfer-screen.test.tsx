// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StockTransferStatus } from '@point/shared';
import { Toaster } from '@point/ui';

import { renderPos } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import { stockFetch } from '../../../../../../test/stock-fixtures';
import {
  AUNG_NO_CODE,
  BRANCHES,
  HNIN_TRANSFERS,
  TRANSFER_IDS,
  ZAW,
  sentTransferOf,
  transferOf,
} from '../../../../../../test/transfer-fixtures';
import { mockViewport } from '../../../../../../test/viewport';

// add-stock-transfers task 6.4 — spec "The transfers screens" (AD-STK-04 · AD-WIZ-01 · AD-DET-03 · AD-CONF-02 ·
// design D11): the steps, the lock banner of a SENT, RECEIVED or CANCELLED transfer with its correction, hidden
// actions, the receive form for whoever `can_receive`, and the refused page.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/stock/transfers/${TRANSFER_IDS.T1}`,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../../../../../lib/session/branch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../../../../lib/session/branch')>();
  return {
    ...original,
    useBranch: () => ({ branchId: TRANSFER_IDS.B3, setBranchId: vi.fn(), startBranch: null }),
  };
});
const { TransferScreen } = await import('./transfer-screen');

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

const GET = `GET /stock-transfers/${TRANSFER_IDS.T1}`;
const LOCK_SENT =
  'In transit — sent by Ko Zaw at 10:00 AM. To correct it, receive 0 with a reason at the receiving branch.';

function open(
  me: Parameters<typeof renderPos>[1] extends infer O ? NonNullable<O>['me'] : never,
  transfer: object,
) {
  const calls = stockFetch(fetchMock, {
    'GET /branches': () => json(200, BRANCHES),
    'GET /product-categories': () => json(200, { items: [] }),
    [GET]: () => json(200, transfer),
  });
  renderPos(
    <>
      <Toaster />
      <TransferScreen id={TRANSFER_IDS.T1} />
    </>,
    { me },
  );
  return calls;
}

describe('The transfer page', () => {
  it('Scenario: Ko Zaw’s draft is the draft form with Save, Send and Cancel, at step Draft', async () => {
    open(ZAW, transferOf());
    expect(await screen.findByTestId('transfer-form')).toBeTruthy();
    expect(screen.getByTestId('transfer-send')).toBeTruthy();
    expect(screen.getByTestId('transfer-cancel')).toBeTruthy();
    expect(screen.queryByTestId('receive-form')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    const step = document.querySelector('[data-slot="stepper-row"] [aria-current="step"]');
    expect(step?.textContent).toContain('Draft');
  });

  it('Scenario: The manager reads a sent transfer — the lock banner, Receive, no Edit, Send or Cancel', async () => {
    open(HNIN_TRANSFERS, sentTransferOf());
    expect((await screen.findByRole('status')).textContent).toContain(LOCK_SENT);
    expect(screen.getByTestId('receive-submit')).toBeTruthy();
    for (const hidden of ['transfer-save', 'transfer-send', 'transfer-cancel']) {
      expect(screen.queryByTestId(hidden)).toBeNull();
    }
    const step = document.querySelector('[data-slot="stepper-row"] [aria-current="step"]');
    expect(step?.textContent).toContain('Sent');
  });

  it('Scenario: The sending manager reads his sent transfer — the banner and the lines as text, nothing to do', async () => {
    open(ZAW, sentTransferOf({ can_receive: false }));
    expect((await screen.findByRole('status')).textContent).toContain(LOCK_SENT);
    expect(screen.getByTestId('transfer-lines-text')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('receive-submit')).toBeNull();
    expect(screen.queryByTestId('transfer-send')).toBeNull();
  });

  it('Scenario: Ko Aung opens it from Today without a code — he receives, and the page then shows RECEIVED', async () => {
    const received = transferOf({
      status: StockTransferStatus.RECEIVED,
      sent_at: '2026-10-05T10:00:00.000+06:30',
      sent_by: { user_id: TRANSFER_IDS.ZAW_USER, display_name: 'Ko Zaw' },
      received_at: '2026-10-05T14:30:00.000+06:30',
      received_by: { user_id: TRANSFER_IDS.AUNG_USER, display_name: 'Ko Aung' },
      can_receive: false,
      actions: { can_edit: false, can_send: false, can_cancel: false },
      totals: { sent: 5, received: 4, short: 1, over: 0 },
      items: [
        {
          ...sentTransferOf().items[0]!,
          quantity_received: 4,
          difference: -1,
          difference_reason: 'One jar cracked on the way',
          flag: 'short',
        },
      ],
    });
    const calls = open(AUNG_NO_CODE, sentTransferOf());
    const row = await screen.findByTestId(`receive-quantity-${TRANSFER_IDS.L1}`);
    fireEvent.change(row, { target: { value: '4' } });
    fireEvent.change(await screen.findByTestId(`receive-reason-${TRANSFER_IDS.L1}`), {
      target: { value: 'One jar cracked on the way' },
    });
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://localhost');
      if (init?.method === 'POST') return json(200, { ...received, warnings: [] });
      return url.pathname.endsWith('/branches') ? json(200, BRANCHES) : json(200, received);
    });
    fireEvent.click(screen.getByTestId('receive-submit'));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Received by Ko Aung at 2:30 PM.'),
    );
    const line = screen.getByTestId(`transfer-item-${TRANSFER_IDS.L1}`);
    expect(within(line).getByText('Short 1')).toBeTruthy();
    expect(screen.queryByTestId('receive-submit')).toBeNull();
    expect(calls.length).toBeGreaterThan(0);
  });

  it('Scenario: A cancelled draft shows its banner and no steps', async () => {
    open(
      ZAW,
      transferOf({
        status: StockTransferStatus.CANCELLED,
        cancelled_at: '2026-10-05T10:10:00.000+06:30',
        actions: { can_edit: false, can_send: false, can_cancel: false },
      }),
    );
    expect((await screen.findByRole('status')).textContent).toBe(
      'Cancelled on 05/Oct/2026 10:10 AM.',
    );
    expect(document.querySelector('[data-slot="stepper"]')).toBeNull();
  });

  it('Scenario: A draft the reader may not edit is text, with no actions', async () => {
    open(
      HNIN_TRANSFERS,
      transferOf({ actions: { can_edit: false, can_send: false, can_cancel: false } }),
    );
    expect(await screen.findByTestId('transfer-lines-text')).toBeTruthy();
    expect(screen.queryByTestId('transfer-form')).toBeNull();
    expect(screen.queryByTestId('receive-form')).toBeNull();
  });

  it('Scenario: The route names both branches, even the one outside the reader’s scope', async () => {
    open(HNIN_TRANSFERS, sentTransferOf());
    await screen.findByTestId('transfer-page');
    await waitFor(() => expect(screen.getByText('Point 1.0 → Point 3.0')).toBeTruthy());
  });

  it('Scenario: A transfer between two other branches is a 404 — the refused page', async () => {
    stockFetch(fetchMock, {
      'GET /branches': () => json(200, BRANCHES),
      [GET]: () => json(404, problem(404, 'not_found')),
    });
    renderPos(<TransferScreen id={TRANSFER_IDS.T1} />, { me: HNIN_TRANSFERS });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });

  it('Scenario: A failure that is neither — the error state with Retry', async () => {
    stockFetch(fetchMock, {
      'GET /branches': () => json(200, BRANCHES),
      [GET]: () => json(500, problem(500, 'internal_error')),
    });
    renderPos(<TransferScreen id={TRANSFER_IDS.T1} />, { me: HNIN_TRANSFERS });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
