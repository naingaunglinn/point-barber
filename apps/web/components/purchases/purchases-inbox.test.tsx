// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MeResponse, ScopeType } from '@point/shared';

import { InboxScreen } from '../../app/staff/(authed)/approvals/inbox-screen';
import { registerInboxTab, resetInboxTabs } from '../../lib/inbox/registry';
import { PURCHASES_INBOX_TAB } from '../../lib/purchases/inbox-tab';
import {
  HNIN,
  KYAW_ZIN,
  PURCHASE_IDS,
  SENT,
  listItemOf,
  purchaseOf,
} from '../../test/purchase-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-purchases task 7.6 — spec "The Approvals inbox lists purchases waiting to post" (AD-NTF-04 · P8.DSH.04 ·
// owner D2 · PU7 ★ · design D11): the *Purchases* tab (order 60) for a holder of `purchase.post`, listing the DRAFTs
// whose post request stands, that the caller may post (every line's branch covered) and did not create, with branches,
// lines, total and the request time; its count is the number of those rows; **Post** opens the post confirmation of the
// purchase page.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/approvals',
  useSearchParams: () => new URLSearchParams(),
}));

const WAITING = '/api/v1/purchases?post_requested=true&status=1&limit=100';
const { P1, P2, B1, B3 } = PURCHASE_IDS;

/** U Kyaw Zin as the session knows him: his own user id, so a purchase he created is his. */
const KYAW_ZIN_SELF: MeResponse = {
  ...KYAW_ZIN,
  user: { ...KYAW_ZIN.user, id: PURCHASE_IDS.KYAW_ZIN_USER },
};
/** P1 as the list shows it: Ma Hnin sent it at 9:15 AM. */
const P1_WAITING = listItemOf({ post_requested_at: SENT.at });
const P2_OWN = listItemOf({
  id: P2,
  branch_ids: [B1, B3],
  line_count: 4,
  created_by: { user_id: PURCHASE_IDS.KYAW_ZIN_USER, display_name: 'U Kyaw Zin' },
  post_requested_at: '2026-10-05T10:40:00+06:30',
});

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  resetInboxTabs();
  registerInboxTab(PURCHASES_INBOX_TAB);
});
afterEach(() => {
  cleanup();
  resetInboxTabs();
  vi.unstubAllGlobals();
});

const waiting = (items: unknown[]) => ({
  [`GET ${WAITING}`]: json(200, { items, next_cursor: null }),
});

describe('The Approvals inbox — the Purchases tab (task 7.6)', () => {
  it("Scenario: U Kyaw Zin's inbox — the tab shows 1 and the row 'Point 3.0 · 2 line(s) · 85,000 Ks · sent 9:15 AM'", async () => {
    routeFetch(fetchMock, waiting([P1_WAITING]));
    renderPos(<InboxScreen />, { me: KYAW_ZIN_SELF });
    expect(await screen.findByRole('tab', { name: 'Purchases, 1 waiting' })).toBeTruthy();
    const row = await screen.findByTestId(`inbox-purchase-line-${P1}`);
    expect(row.textContent).toBe('Point 3.0 · 2 line(s) · 85,000 Ks · sent 9:15 AM');
  });

  it('Scenario: His own request is not counted — P2 sent to admin by U Kyaw Zin is not listed', async () => {
    routeFetch(fetchMock, waiting([P1_WAITING, P2_OWN]));
    renderPos(<InboxScreen />, { me: KYAW_ZIN_SELF });
    expect(await screen.findByRole('tab', { name: 'Purchases, 1 waiting' })).toBeTruthy();
    expect(screen.queryByTestId(`inbox-purchase-${P2}`)).toBeNull();
    expect(screen.getByTestId(`inbox-purchase-${P1}`)).toBeTruthy();
  });

  it('Scenario: No tab for a manager — Ma Hnin holds no purchase.post, so there is no Purchases tab', async () => {
    routeFetch(fetchMock, {});
    renderPos(<InboxScreen />, { me: HNIN });
    await waitFor(() => expect(screen.queryByTestId('inbox-tab-purchases')).toBeNull());
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/purchases'))).toHaveLength(
      0,
    );
  });

  it('a purchase with a branch the caller may not post at is not listed or counted', async () => {
    const poster: MeResponse = {
      ...KYAW_ZIN_SELF,
      grants: [{ code: 'purchase.post', scope_type: ScopeType.BRANCHES, branch_ids: [B3] }],
    };
    routeFetch(
      fetchMock,
      waiting([
        P1_WAITING,
        listItemOf({ id: P2, branch_ids: [B1, B3], post_requested_at: SENT.at }),
      ]),
    );
    renderPos(<InboxScreen />, { me: poster });
    expect(await screen.findByRole('tab', { name: 'Purchases, 1 waiting' })).toBeTruthy();
    expect(screen.queryByTestId(`inbox-purchase-${P2}`)).toBeNull();
  });

  it('the count is 99+ from 100 waiting purchases', async () => {
    const items = Array.from({ length: 100 }, (_, index) =>
      listItemOf({
        id: `0199a3f2-0000-7000-8b00-${String(index).padStart(12, '0')}`,
        post_requested_at: SENT.at,
      }),
    );
    routeFetch(fetchMock, waiting(items));
    renderPos(<InboxScreen />, { me: KYAW_ZIN_SELF });
    await waitFor(() =>
      expect(document.querySelector('[data-slot="count-badge"]')?.textContent).toBe('99+'),
    );
  });

  it("Post on a row opens the page's post confirmation with the B3 row and the total 85,000 Ks", async () => {
    routeFetch(fetchMock, {
      ...waiting([P1_WAITING]),
      [`GET /api/v1/purchases/${P1}`]: json(
        200,
        purchaseOf({
          post_requested: SENT,
          actions: { can_edit: false, can_request_post: false, can_post: true, can_cancel: true },
        }),
      ),
    });
    renderPos(<InboxScreen />, { me: KYAW_ZIN_SELF });
    fireEvent.click(await screen.findByTestId(`inbox-purchase-post-${P1}`));
    const dialog = await screen.findByTestId('purchase-post-dialog');
    expect(within(dialog).getByTestId(`post-row-${B3}`).textContent).toContain('Point 3.0');
    expect(within(dialog).getByTestId('post-total').textContent).toBe('Total 85,000 Ks');
  });
});
