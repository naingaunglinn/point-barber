// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Leave, LeaveStatus } from '@point/shared';

import { LEAVE_PEOPLE, LEAVES, L, leaveOf } from '../../test/leave-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { FakeRealtimeClient } from '../../lib/realtime/client';

// add-leave-requests task 6.8 — the *Leave* tab of the approvals inbox (spec "Pending leaves appear in the
// approvals inbox" · AD-NTF-04 · AD-NTF-05 · AD-RT-01 · P2.LV.01 · design D10): Ma Hnin sees 2 (Ko Aung and
// Ko Min, her own left out), approves in place, and the count drops to 1 on a `leave.decided` event.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/approvals',
  useSearchParams: () => new URLSearchParams(),
}));
const { InboxScreen } = await import('../../app/staff/(authed)/approvals/inbox-screen');

const PENDING = '/api/v1/leaves?limit=100&status=1';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const page = (items: readonly Leave[]) => json(200, { items, next_cursor: null, total: null });
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === path && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const three = [LEAVES.aung, LEAVES.min, LEAVES.hnin];

describe('add-leave-requests · the Leave tab of the approvals inbox', () => {
  it("Scenario: Ma Hnin's inbox — the Leave tab shows 2: Ko Aung's and Ko Min's leaves, not her own", async () => {
    routeFetch(fetchMock, { [`GET ${PENDING}`]: page(three) });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    // The first test of the file also pays for loading the screen's modules.
    expect(
      await screen.findByRole('tab', { name: 'Leave, 2 waiting' }, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.getByTestId('inbox-tab-leave')).toBeTruthy();
    const list = await screen.findByTestId('inbox-leave-list');
    expect(within(list).getByTestId(`inbox-leave-${L.aung}`)).toBeTruthy();
    expect(within(list).getByTestId(`inbox-leave-${L.min}`)).toBeTruthy();
    expect(within(list).queryByTestId(`inbox-leave-${L.hnin}`)).toBeNull();
    // The card names the person, the type and the date, with Approve and Reject in place.
    const card = screen.getByTestId(`inbox-leave-${L.aung}`);
    expect(card.textContent).toContain('Ko Aung');
    expect(card.textContent).toContain('08/Oct/2026');
    expect(within(card).getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Reject' })).toBeTruthy();
  });

  it('asks for the pending leaves only (status=1)', async () => {
    routeFetch(fetchMock, { [`GET ${PENDING}`]: page(three) });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(PENDING);
  });

  it('Scenario: Approve in place — the request is sent and the count falls to 1', async () => {
    let remaining: readonly Leave[] = three;
    routeFetch(fetchMock, {
      [`GET ${PENDING}`]: () => page(remaining),
      [`POST /api/v1/leaves/${L.aung}/approve`]: () => {
        remaining = [LEAVES.min, LEAVES.hnin];
        return json(200, { ...LEAVES.aung, status: LeaveStatus.APPROVED });
      },
    });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    const card = await screen.findByTestId(`inbox-leave-${L.aung}`);
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Leave, 1 waiting' })).toBeTruthy());
    expect(sent('POST', `/api/v1/leaves/${L.aung}/approve`)).toStrictEqual({});
    expect(screen.queryByTestId(`inbox-leave-${L.aung}`)).toBeNull();
  });

  it('Scenario: Reject needs a note — an empty note is refused here, then the note is sent', async () => {
    routeFetch(fetchMock, {
      [`GET ${PENDING}`]: page(three),
      [`POST /api/v1/leaves/${L.min}/reject`]: json(200, {
        ...LEAVES.min,
        status: LeaveStatus.REJECTED,
      }),
    });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    const card = await screen.findByTestId(`inbox-leave-${L.min}`);
    fireEvent.click(within(card).getByRole('button', { name: 'Reject' }));
    fireEvent.click(within(card).getAllByRole('button', { name: 'Reject' }).at(-1) as HTMLElement);
    expect((await screen.findByTestId(`inbox-leave-alert-${L.min}`)).textContent).toContain(
      'This field is required.',
    );
    expect(sent('POST', `/api/v1/leaves/${L.min}/reject`)).toBeUndefined();
    fireEvent.change(within(card).getByRole('textbox'), { target: { value: 'Short staffed' } });
    fireEvent.click(within(card).getAllByRole('button', { name: 'Reject' }).at(-1) as HTMLElement);
    await waitFor(() =>
      expect(sent('POST', `/api/v1/leaves/${L.min}/reject`)).toStrictEqual({
        decision_note: 'Short staffed',
      }),
    );
  });

  it('a refusal of the API stays under the card (the leave is no longer pending)', async () => {
    routeFetch(fetchMock, {
      [`GET ${PENDING}`]: page(three),
      [`POST /api/v1/leaves/${L.aung}/approve`]: json(422, problem(422, 'leave_not_pending')),
    });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    const card = await screen.findByTestId(`inbox-leave-${L.aung}`);
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    expect((await screen.findByTestId(`inbox-leave-alert-${L.aung}`)).textContent).toContain(
      'This leave is no longer waiting for approval.',
    );
  });

  it('Scenario: nobody else is waiting — Ma Hnin with only her own leave sees the empty inbox', async () => {
    routeFetch(fetchMock, { [`GET ${PENDING}`]: page([LEAVES.hnin]) });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    expect((await screen.findByTestId('inbox-empty')).textContent).toContain(
      'Nothing is waiting for your decision.',
    );
    expect(screen.getByRole('tab', { name: 'Leave, 0 waiting' })).toBeTruthy();
  });

  it('Ko Aung (no leave.approve) has no Leave tab: the 403 page, and no request', () => {
    routeFetch(fetchMock, { [`GET ${PENDING}`]: page(three) });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalledWith(PENDING, expect.anything());
  });

  it('Scenario: A decision elsewhere — a leave.decided event removes the leave and the count becomes 1', async () => {
    let remaining: readonly Leave[] = three;
    routeFetch(fetchMock, { [`GET ${PENDING}`]: () => page(remaining) });
    const fake = new FakeRealtimeClient();
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin, realtime: fake });
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    // U Kyaw Zin approves Ko Min's leave on his laptop.
    remaining = [LEAVES.aung, LEAVES.hnin];
    act(() =>
      fake.emit('leave.decided', {
        event: 'leave.decided',
        at: '2026-10-05T10:50:00+06:30',
        branch_id: null,
        entity_type: 'leaves',
        entity_id: L.min,
        actor_user_id: null,
        data: { leave_id: L.min, status: LeaveStatus.APPROVED },
      }),
    );
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Leave, 1 waiting' })).toBeTruthy());
    expect(screen.queryByTestId(`inbox-leave-${L.min}`)).toBeNull();
  });

  it('Scenario: Focus refreshes the count — 2 becomes 1 when the window is back', async () => {
    let remaining: readonly Leave[] = three;
    routeFetch(fetchMock, { [`GET ${PENDING}`]: () => page(remaining) });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    await screen.findByRole('tab', { name: 'Leave, 2 waiting' });
    remaining = [LEAVES.min, LEAVES.hnin];
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Leave, 1 waiting' })).toBeTruthy());
  });

  it('a leave of another type and portion reads from the same card (no branch line)', async () => {
    const half = leaveOf(L.min, 'min', 'sick', { day_portion: 2 });
    routeFetch(fetchMock, { [`GET ${PENDING}`]: page([half]) });
    renderPos(<InboxScreen />, { me: LEAVE_PEOPLE.hnin });
    const card = await screen.findByTestId(`inbox-leave-${L.min}`);
    expect(card.textContent).toContain('Morning (until 1:00 PM)');
  });
});
