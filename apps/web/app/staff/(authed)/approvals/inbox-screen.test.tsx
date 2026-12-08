// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INBOX_PEOPLE, queryCount, registerTestTabs } from '../../../../test/inbox-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json } from '../../../../test/render';
import { registerInboxTab, resetInboxTabs } from '../../../../lib/inbox/registry';

// add-notifications-inbox task 2.2 — `/approvals` (spec "The approvals inbox is a shell where each change
// registers its tab" · AD-STATE-01 … 04 · AD-PERF-03 · design D12): two test tabs in order with their
// counts and the test ids `inbox-tab-<key>`, the first open, a hidden tab, no visible tab → the 403 page
// with a link Home, the empty and error states, a skeleton over 400 ms, the counts refetched on focus.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/approvals',
  useSearchParams: () => new URLSearchParams(),
}));
const { InboxScreen } = await import('./inbox-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  resetInboxTabs();
});
afterEach(() => {
  cleanup();
  resetInboxTabs();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const DISCOUNT = '/test/discount-count';
const LEAVE = '/test/leave-count';
const LEAVE_LIST = 'Leave list';
const countOf = (count: number) => json(200, { count });
const tabsOf = () => screen.getAllByRole('tab').map((tab) => tab.getAttribute('data-testid') ?? '');

describe('add-notifications-inbox · /approvals shell', () => {
  it('Scenario: Two tabs for Ma Hnin — in order, with their counts, the first open', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1${DISCOUNT}`]: countOf(1),
      [`GET /api/v1${LEAVE}`]: countOf(2),
    });
    registerTestTabs({ discount: queryCount(DISCOUNT), leave: queryCount(LEAVE) });
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.hnin });
    expect(tabsOf()).toStrictEqual(['inbox-tab-discount', 'inbox-tab-leave']);
    // The count is part of the accessible name (AD-A11Y).
    expect(await screen.findByRole('tab', { name: 'Discount codes, 1 waiting' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Leave, 2 waiting' })).toBeTruthy();
    expect(screen.getByTestId('inbox-tab-discount').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('inbox-tab-leave').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('Discount list')).toBeTruthy();
    expect(screen.queryByText('Leave list')).toBeNull();
  });

  it('opens the other tab on a click and with the arrow keys', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1${DISCOUNT}`]: countOf(1),
      [`GET /api/v1${LEAVE}`]: countOf(2),
    });
    registerTestTabs({ discount: queryCount(DISCOUNT), leave: queryCount(LEAVE) });
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.hnin });
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    fireEvent.click(screen.getByTestId('inbox-tab-leave'));
    expect(screen.getByText('Leave list')).toBeTruthy();
    expect(screen.getByTestId('inbox-tab-leave').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('inbox-tab-leave'), { key: 'ArrowRight' });
    expect(screen.getByText('Discount list')).toBeTruthy();
  });

  it('Scenario: A tab the user may not see — Ko Htet sees Leave only', async () => {
    routeFetch(fetchMock, { [`GET /api/v1${LEAVE}`]: countOf(2) });
    registerTestTabs({ discount: queryCount(DISCOUNT), leave: queryCount(LEAVE) });
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.htet });
    expect(tabsOf()).toStrictEqual(['inbox-tab-leave']);
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain(`/api/v1${DISCOUNT}`);
  });

  it('Scenario: No tab at all — Ko Aung gets the 403 page with a link Home', () => {
    registerTestTabs();
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain("You don't have access");
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('Scenario: No change has registered a tab yet — the 403 page for everyone', () => {
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.hnin });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
  });

  it('an empty tab shows "Nothing is waiting for your decision."', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1${DISCOUNT}`]: countOf(0),
      [`GET /api/v1${LEAVE}`]: countOf(2),
    });
    registerTestTabs({ discount: queryCount(DISCOUNT), leave: queryCount(LEAVE) });
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.hnin });
    expect((await screen.findByTestId('inbox-empty')).textContent).toContain(
      'Nothing is waiting for your decision.',
    );
    expect(screen.queryByText('Discount list')).toBeNull();
  });

  it('a list that fails shows "The list could not be loaded." with Retry', async () => {
    resetInboxTabs();
    let broken = true;
    registerInboxTab({
      key: 'leave',
      labelKey: 'team.nav.leave',
      order: 20,
      visible: (can) => can('leave.approve'),
      useCount: () => 1,
      List: function BrokenList() {
        if (broken) throw new Error('boom');
        return <p>{LEAVE_LIST}</p>;
      },
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.hnin });
    const error = await screen.findByTestId('inbox-error');
    expect(error.textContent).toContain('The list could not be loaded.');
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByText('Leave list')).toBeTruthy();
    log.mockRestore();
  });

  it('a count still loading shows a skeleton in the tab only after 400 ms', () => {
    vi.useFakeTimers();
    registerTestTabs({ leave: () => undefined });
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.htet });
    const loading = screen.getByTestId('inbox-tab-leave-loading');
    expect(loading.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(loading.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it('Scenario: Focus refreshes the counts — Leave goes from 2 to 1 on return to the window', async () => {
    let leave = 2;
    routeFetch(fetchMock, { [`GET /api/v1${LEAVE}`]: () => countOf(leave) });
    registerTestTabs({ leave: queryCount(LEAVE) });
    renderPos(<InboxScreen />, { me: INBOX_PEOPLE.htet });
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    leave = 1;
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Leave, 1 waiting' })).toBeTruthy());
  });
});
