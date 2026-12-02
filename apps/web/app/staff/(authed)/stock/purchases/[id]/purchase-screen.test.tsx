// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PurchaseStatus } from '@point/shared';

import { renderPos } from '../../../../../../test/pos-render';
import {
  AUNG,
  HNIN,
  KYAW_ZIN,
  PURCHASE_IDS,
  POSTER,
  SUPPLIERS,
  ZAW,
  purchaseOf,
  purchaseP2,
} from '../../../../../../test/purchase-fixtures';
import { json } from '../../../../../../test/render';
import { CATEGORIES, stockFetch } from '../../../../../../test/stock-fixtures';
import { mockViewport } from '../../../../../../test/viewport';

// add-purchases task 7.4 — spec "The purchase page — steps, send, post, cancel and the lock banner" (AD-STK-03 ·
// AD-WIZ-01 · AD-DET-03 · AD-CONF-01 / 02 · AD-RSN-01 · PU4 ★ – PU6 ★): the steps, who sees which action, the
// post confirmation with the branch rows and the changed-total answer, the cancel reason, the lock banners and
// the partial view.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/purchases/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { PurchaseScreen } = await import('./purchase-screen');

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

const bodyOf = (init: RequestInit | undefined): Record<string, unknown> =>
  JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;

function routes(purchase = purchaseOf(), extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    [`GET /purchases/${purchase.id}`]: () => json(200, purchase),
    'GET /suppliers/picker': () => json(200, SUPPLIERS),
    'GET /product-categories': () => json(200, CATEGORIES),
    ...extra,
  });
}

const SENT = {
  at: '2026-10-05T09:15:00+06:30',
  by: { user_id: PURCHASE_IDS.HNIN_USER, display_name: 'Ma Hnin' },
};
const step = () => screen.getAllByRole('progressbar')[0];

describe('The purchase page — Ma Hnin', () => {
  it('Scenario: after sending — Sent to admin is current, Edit and Cancel are shown, Post is not', async () => {
    routes(purchaseOf({ post_requested: SENT }));
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: HNIN });
    await screen.findByTestId('purchase-form');
    expect(step()?.getAttribute('aria-valuetext')).toBe('Sent to admin');
    expect(screen.getByTestId('purchase-requested').textContent).toBe(
      'Sent to admin by Ma Hnin at 9:15 AM. Editing the draft takes it back; send it again after.',
    );
    expect(screen.getByTestId('purchase-save')).toBeTruthy();
    expect(screen.getByTestId('purchase-cancel')).toBeTruthy();
    expect(screen.getByTestId('purchase-send')).toBeTruthy();
    expect(screen.queryByTestId('purchase-post')).toBeNull();
  });

  it('Send to admin sends the request and puts the answer on the page', async () => {
    const after = purchaseOf({ post_requested: SENT });
    const calls = routes(purchaseOf(), {
      [`POST /purchases/${PURCHASE_IDS.P1}/request-post`]: () => json(200, after),
    });
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: HNIN });
    fireEvent.click(await screen.findByTestId('purchase-send'));
    await waitFor(() => expect(screen.getByTestId('purchase-requested')).toBeTruthy());
    const send = calls.find((call) => call.url.pathname.endsWith('/request-post'));
    expect(send?.init?.body).toBeUndefined();
  });

  it('unsaved edits hold Send, Post and Cancel', async () => {
    routes();
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: HNIN });
    await screen.findByTestId('purchase-form');
    const send = screen.getByTestId('purchase-send') as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    fireEvent.change(screen.getByTestId('purchase-notes'), { target: { value: 'More' } });
    expect(send.disabled).toBe(true);
    expect((screen.getByTestId('purchase-cancel') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Scenario: a posted purchase — the lock banner names the Admin and the time, no action', async () => {
    routes(
      purchaseOf({
        status: PurchaseStatus.POSTED,
        posted_at: '2026-10-05T10:00:00.000+06:30',
        posted_by: { user_id: PURCHASE_IDS.KYAW_ZIN_USER, display_name: 'U Kyaw Zin' },
        post_requested: null,
        totals_by_branch: [
          {
            branch_id: PURCHASE_IDS.B3,
            line_count: 2,
            quantity: 13,
            amount: 85_000,
            expense_id: '0199a3f2-0000-7000-800e-000000000001',
          },
        ],
        actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
      }),
    );
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: HNIN });
    const lock = await screen.findByTestId('purchase-lock');
    expect(
      within(lock).getByText("Posted by U Kyaw Zin at 10:00 AM. It can't be changed."),
    ).toBeTruthy();
    expect(within(lock).getByText(/Purchase entry error/)).toBeTruthy();
    expect(within(lock).getByText(/An admin deletes the expense in Finance/)).toBeTruthy();
    for (const id of ['purchase-form', 'purchase-send', 'purchase-post', 'purchase-cancel']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    // Ma Hnin holds neither `stock.adjust` nor `expense.view`: the corrections are sentences, not links.
    expect(screen.queryByTestId('lock-adjust')).toBeNull();
    expect(screen.queryByTestId(`lock-expense-${PURCHASE_IDS.B3}`)).toBeNull();
    expect(screen.getByTestId(`purchase-branch-${PURCHASE_IDS.B3}`)).toBeTruthy();
  });

  it('a cancelled purchase shows the cancel date only', async () => {
    routes(
      purchaseOf({
        status: PurchaseStatus.CANCELLED,
        cancelled_at: '2026-10-05T09:30:00.000+06:30',
        actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
      }),
    );
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: HNIN });
    expect(await screen.findByText('Cancelled on 05/Oct/2026.')).toBeTruthy();
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
  });
});

describe('The purchase page — the Admin', () => {
  it('Scenario: the Post dialog lists the branch rows, the total and the hint — and only Post purchase posts', async () => {
    const stored = purchaseP2();
    const posted = purchaseP2({
      status: PurchaseStatus.POSTED,
      actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
    });
    const calls = routes(stored, {
      [`POST /purchases/${stored.id}/post`]: () => json(200, posted),
    });
    renderPos(<PurchaseScreen id={stored.id} />, { me: KYAW_ZIN });
    await screen.findByTestId('purchase-form');
    // The Admin can post: Send to admin is not offered.
    expect(screen.queryByTestId('purchase-send')).toBeNull();
    fireEvent.click(screen.getByTestId('purchase-post'));
    const dialog = await screen.findByTestId('purchase-post-dialog');
    expect(screen.getByRole('alertdialog').textContent).toContain(
      "Stock goes in at each branch now and the expenses are recorded. This can't be undone.",
    );
    expect(within(dialog).getByTestId(`post-row-${PURCHASE_IDS.B1}`).textContent).toBe(
      'Point 1.0 · 1 line(s) · 5 pcs · 30,000 Ks — recorded as an expense',
    );
    expect(within(dialog).getByTestId(`post-row-${PURCHASE_IDS.B2}`).textContent).toBe(
      'Point 2.0 · 1 line(s) · 1 pcs · 0 — no expense',
    );
    expect(within(dialog).getByTestId(`post-row-${PURCHASE_IDS.B3}`).textContent).toBe(
      'Point 3.0 · 2 line(s) · 10 pcs · 55,000 Ks — recorded as an expense',
    );
    expect(within(dialog).getByTestId('post-total').textContent).toBe('Total 85,000 Ks');
    expect(within(dialog).getByText(/Stock purchase payment — recorded in Stock/)).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Post purchase' }),
    );
    await waitFor(() =>
      expect(calls.some((call) => call.url.pathname.endsWith('/post'))).toBe(true),
    );
    const body = bodyOf(calls.find((call) => call.url.pathname.endsWith('/post'))?.init);
    expect(body).toEqual({ expected_total_amount: 85_000, expected_updated_at: stored.updated_at });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await screen.findByTestId('purchase-lock')).toBeTruthy();
  });

  it('Scenario: a changed total shows the new rows and the message; nothing is posted', async () => {
    const stored = purchaseP2();
    const changed = purchaseP2({
      updated_at: '2026-10-05T10:40:00.000+06:30',
      total_amount: 95_000,
      totals_by_branch: [
        {
          branch_id: PURCHASE_IDS.B1,
          line_count: 1,
          quantity: 5,
          amount: 30_000,
          expense_id: null,
        },
        { branch_id: PURCHASE_IDS.B2, line_count: 1, quantity: 1, amount: 0, expense_id: null },
        {
          branch_id: PURCHASE_IDS.B3,
          line_count: 2,
          quantity: 10,
          amount: 65_000,
          expense_id: null,
        },
      ],
    });
    let reads = 0;
    const calls = routes(stored, {
      [`GET /purchases/${stored.id}`]: () => json(200, (reads += 1) === 1 ? stored : changed),
      [`POST /purchases/${stored.id}/post`]: () =>
        json(409, {
          code: 'total_changed',
          request_id: 'req-4',
          context: { total_amount: 95_000 },
        }),
    });
    renderPos(<PurchaseScreen id={stored.id} />, { me: KYAW_ZIN });
    fireEvent.click(await screen.findByTestId('purchase-post'));
    await screen.findByTestId('purchase-post-dialog');
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Post purchase' }),
    );
    expect(await screen.findByTestId('purchase-post-changed')).toBeTruthy();
    expect(
      screen.getByText('The lines changed since you opened this. Check the new totals.'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId('post-total').textContent).toBe('Total 95,000 Ks'),
    );
    expect(screen.getByTestId(`post-row-${PURCHASE_IDS.B3}`).textContent).toContain('65,000 Ks');
    expect(calls.filter((call) => call.url.pathname.endsWith('/post'))).toHaveLength(1);
  });

  it('Scenario: Cancel purchase asks for a reason and sends it', async () => {
    const stored = purchaseP2();
    const cancelled = purchaseP2({
      status: PurchaseStatus.CANCELLED,
      cancelled_at: '2026-10-05T10:50:00.000+06:30',
      actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
    });
    const calls = routes(stored, {
      [`POST /purchases/${stored.id}/cancel`]: () => json(200, cancelled),
    });
    renderPos(<PurchaseScreen id={stored.id} />, { me: KYAW_ZIN });
    fireEvent.click(await screen.findByTestId('purchase-cancel'));
    const dialog = await screen.findByRole('alertdialog');
    // A blank reason is refused in the dialog and sends nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel purchase' }));
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Entered twice' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel purchase' }));
    await waitFor(() =>
      expect(calls.some((call) => call.url.pathname.endsWith('/cancel'))).toBe(true),
    );
    expect(bodyOf(calls.find((call) => call.url.pathname.endsWith('/cancel'))?.init)).toEqual({
      reason: 'Entered twice',
    });
    expect(await screen.findByText(/Cancelled on 05\/Oct\/2026/)).toBeTruthy();
  });

  it('a posted purchase shows the links of the corrections to an Admin', async () => {
    const expense = '0199a3f2-0000-7000-800e-000000000001';
    routes(
      purchaseP2({
        status: PurchaseStatus.POSTED,
        posted_at: '2026-10-05T11:00:00.000+06:30',
        posted_by: { user_id: PURCHASE_IDS.KYAW_ZIN_USER, display_name: 'U Kyaw Zin' },
        totals_by_branch: [
          {
            branch_id: PURCHASE_IDS.B1,
            line_count: 1,
            quantity: 5,
            amount: 30_000,
            expense_id: expense,
          },
        ],
        actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
      }),
    );
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P2} />, {
      me: {
        ...KYAW_ZIN,
        grants: [
          ...KYAW_ZIN.grants,
          { code: 'expense.view', scope_type: 1, branch_ids: [] },
          { code: 'stock.adjust', scope_type: 1, branch_ids: [] },
        ],
      },
    });
    const adjust = await screen.findByTestId('lock-adjust');
    expect(adjust.getAttribute('href')).toBe(
      `/stock/levels?branch=${PURCHASE_IDS.B1}&product=0199a3f2-0000-7000-8012-000000000001`,
    );
    expect(screen.getByTestId(`lock-expense-${PURCHASE_IDS.B1}`).getAttribute('href')).toBe(
      `/finance/expenses/${expense}`,
    );
  });
});

describe('The purchase page — other readers', () => {
  it('Scenario: Ko Zaw reads P2 as text — hidden lines are counted, no total, no action', async () => {
    routes(
      purchaseOf({
        id: PURCHASE_IDS.P2,
        items: [purchaseP2().items[0] ?? purchaseP2().items[0]!],
        totals_by_branch: [
          {
            branch_id: PURCHASE_IDS.B1,
            line_count: 1,
            quantity: 5,
            amount: 30_000,
            expense_id: null,
          },
        ],
        other_branches: [
          { branch_id: PURCHASE_IDS.B2, line_count: 1 },
          { branch_id: PURCHASE_IDS.B3, line_count: 2 },
        ],
        partial_view: true,
        total_amount: null,
        actions: { can_edit: false, can_request_post: false, can_post: false, can_cancel: false },
      }),
    );
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P2} />, { me: ZAW });
    await screen.findByTestId('purchase-lines');
    expect(screen.getByTestId(`purchase-hidden-${PURCHASE_IDS.B2}`).textContent).toBe(
      '1 line(s) at another branch — hidden',
    );
    expect(screen.getByTestId(`purchase-hidden-${PURCHASE_IDS.B3}`).textContent).toBe(
      '2 line(s) at another branch — hidden',
    );
    expect(screen.queryByTestId('purchase-grand-total')).toBeNull();
    expect(screen.queryByTestId('purchase-form')).toBeNull();
    expect(screen.queryByTestId('purchase-actions')).toBeNull();
  });

  it('a poster reads the draft as text and has Post only', async () => {
    routes(
      purchaseOf({
        actions: { can_edit: false, can_request_post: false, can_post: true, can_cancel: false },
      }),
    );
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: POSTER });
    await screen.findByTestId('purchase-lines');
    expect(screen.getByTestId('purchase-post')).toBeTruthy();
    expect(screen.queryByTestId('purchase-send')).toBeNull();
    expect(screen.queryByTestId('purchase-cancel')).toBeNull();
    expect(screen.queryByTestId('purchase-form')).toBeNull();
  });

  it('Scenario: No purchase code — the 403 page and no request', () => {
    const calls = routes();
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: AUNG });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('an unknown purchase is the 404 page', async () => {
    stockFetch(fetchMock, {});
    renderPos(<PurchaseScreen id={PURCHASE_IDS.P1} />, { me: HNIN });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });
});
