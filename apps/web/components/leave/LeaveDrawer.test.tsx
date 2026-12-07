// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Leave, LeaveStatus } from '@point/shared';

import { AFFECTED, LEAVE_PEOPLE, LEAVES, leaveOf, L } from '../../test/leave-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-leave-requests task 6.6 — leave "The leave drawer shows the affected bookings and the actions the
// user may take" (AD-LV-02 · AD-LIST-03 / 04 · AD-RSN-01 · AD-CONF-02 · D-BKG-19 · design D10): the two
// bookings of 08/Oct as links; the actions per status and grant; **Reject** needs a note; **Cancel leave**
// states its consequence.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/team/leave',
  useSearchParams: () => new URLSearchParams(),
}));
const { LeaveDrawer } = await import('./LeaveDrawer');
const { LeaveCancelDialog } = await import('./LeaveCancelDialog');

const fetchMock = vi.fn<typeof fetch>();
const onEdit = vi.fn<(leave: Leave) => void>();
const onCancel = vi.fn<(leave: Leave) => void>();
const onClose = vi.fn<() => void>();
beforeEach(() => {
  fetchMock.mockReset();
  onEdit.mockReset();
  onCancel.mockReset();
  onClose.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` in every passive effect, and a render still pending here
  // must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
});

const open = (
  leave: Leave,
  me = LEAVE_PEOPLE.hnin,
  bookings: readonly unknown[] = AFFECTED,
  routes = {},
) => {
  routeFetch(fetchMock, {
    [`GET /api/v1/leaves/${leave.id}`]: json(200, { ...leave, affected_bookings: bookings }),
    [`GET /api/v1/leaves/${leave.id}/affected-bookings`]: json(200, { items: bookings }),
    ...routes,
  });
  return renderPos(
    <LeaveDrawer id={leave.id} onClose={onClose} onEdit={onEdit} onCancel={onCancel} />,
    { me },
  );
};
const ready = () => screen.findByTestId('leave-summary');
const actions = () =>
  ['leave-approve', 'leave-reject', 'leave-edit', 'leave-cancel'].filter(
    (id) => screen.queryByTestId(id) !== null,
  );
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === path && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};

describe('add-leave-requests · leave · The leave drawer', () => {
  it('Scenario: Ma Hnin opens Ko Aung’s leave — his two bookings as links, not cancelled, and all four actions', async () => {
    open(LEAVES.aung);
    await ready();
    const [first, second] = AFFECTED;
    const one = await screen.findByTestId(`leave-affected-${first.booking_id}`);
    expect(one.textContent).toBe('10:00 AM · Ma Su · Point 3.0');
    expect(one.getAttribute('href')).toBe(`/bookings/${first.booking_id}`);
    const two = screen.getByTestId(`leave-affected-${second.booking_id}`);
    expect(two.textContent).toBe('2:00 PM · Ko Phyo · Point 3.0');
    expect(two.getAttribute('href')).toBe(`/bookings/${second.booking_id}`);
    expect(
      screen.getByText('These bookings are not cancelled. Open one to reschedule it.'),
    ).toBeTruthy();
    expect(screen.getByTestId('leave-summary').textContent).toContain('Paid leave');
    expect(screen.getByTestId('leave-summary').textContent).toContain('08/Oct/2026 · Full day');
    expect(actions()).toStrictEqual([
      'leave-approve',
      'leave-reject',
      'leave-edit',
      'leave-cancel',
    ]);
  });

  it('a leave with no bookings says so', async () => {
    open(LEAVES.aung, LEAVE_PEOPLE.hnin, []);
    expect((await screen.findByTestId('leave-no-bookings')).textContent).toBe(
      'No bookings during this leave.',
    );
  });

  it('Scenario: Ma Hnin on her own PENDING leave — no Approve, no Reject; she may still edit and cancel it', async () => {
    open(LEAVES.hnin, LEAVE_PEOPLE.hnin, []);
    await ready();
    expect(actions()).toStrictEqual(['leave-edit', 'leave-cancel']);
  });

  it('Scenario: Ko Aung on his PENDING leave edits and cancels; on his APPROVED leave he has no Cancel', async () => {
    const view = open(LEAVES.aung, LEAVE_PEOPLE.aung, []);
    await ready();
    expect(actions()).toStrictEqual(['leave-edit', 'leave-cancel']);
    view.unmount();
    open(LEAVES.approved, LEAVE_PEOPLE.aung, []);
    await ready();
    expect(actions()).toStrictEqual([]);
    expect(screen.getByTestId('leave-summary').textContent).toContain('Approved');
  });

  it('Ma Hnin cancels an APPROVED leave (leave.approve); a rejected one shows its note and no bookings', async () => {
    const view = open(LEAVES.approved, LEAVE_PEOPLE.hnin, []);
    await ready();
    expect(actions()).toStrictEqual(['leave-cancel']);
    view.unmount();
    const rejected = leaveOf(L.aung, 'aung', 'paid', {
      status: LeaveStatus.REJECTED,
      decision_note: 'Short staffed',
      decided_at: '2026-10-05T11:00:00.000+06:30',
    });
    open(rejected, LEAVE_PEOPLE.hnin, []);
    await ready();
    expect(screen.getByTestId('leave-decision-note').textContent).toContain('Short staffed');
    expect(screen.queryByTestId('leave-bookings')).toBeNull();
    expect(actions()).toStrictEqual([]);
  });

  it('Scenario: Approve with a note sends it; a refusal stays in the drawer', async () => {
    open(LEAVES.aung, LEAVE_PEOPLE.hnin, [], {
      [`POST /api/v1/leaves/${L.aung}/approve`]: json(422, problem(422, 'leave_not_pending')),
    });
    await ready();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), { target: { value: 'Enjoy' } });
    fireEvent.click(screen.getByTestId('leave-approve'));
    const alert = await screen.findByTestId('leave-drawer-alert');
    expect(alert.textContent).toContain('This leave is no longer waiting for approval.');
    expect(sent('POST', `/api/v1/leaves/${L.aung}/approve`)).toStrictEqual({
      decision_note: 'Enjoy',
    });
  });

  it('Scenario: Reject needs a note — the dialog keeps itself open without one, then sends it', async () => {
    open(LEAVES.aung, LEAVE_PEOPLE.hnin, [], {
      [`POST /api/v1/leaves/${L.aung}/reject`]: json(200, {
        ...LEAVES.aung,
        status: LeaveStatus.REJECTED,
      }),
    });
    await ready();
    fireEvent.click(screen.getByTestId('leave-reject'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain("Ko Aung's leave on 08/Oct/2026 will be rejected.");
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Enter a reason.')).toBeTruthy();
    expect(sent('POST', `/api/v1/leaves/${L.aung}/reject`)).toBeUndefined();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Short staffed' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(sent('POST', `/api/v1/leaves/${L.aung}/reject`)).toStrictEqual({
        decision_note: 'Short staffed',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('Edit and Cancel leave hand the leave to the screen', async () => {
    open(LEAVES.aung, LEAVE_PEOPLE.hnin, []);
    await ready();
    fireEvent.click(screen.getByTestId('leave-cancel'));
    expect(onCancel).toHaveBeenCalledWith(expect.objectContaining({ id: L.aung }));
    // Edit closes the drawer first, then hands the leave over.
    fireEvent.click(screen.getByTestId('leave-edit'));
    await waitFor(() =>
      expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: L.aung })),
    );
  });

  it('an unknown or out-of-scope leave is the 404 page', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/leaves/${L.aung}`]: json(404, problem(404, 'not_found')),
    });
    renderPos(<LeaveDrawer id={L.aung} onClose={onClose} onEdit={onEdit} onCancel={onCancel} />, {
      me: LEAVE_PEOPLE.hnin,
    });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });
});

describe('add-leave-requests · leave · Cancel leave', () => {
  it('Scenario: the consequence in words, the note optional, Keep leave — then the cancel with the note', async () => {
    routeFetch(fetchMock, {
      [`POST /api/v1/leaves/${L.aung}/cancel`]: json(200, {
        ...LEAVES.aung,
        status: LeaveStatus.CANCELLED,
      }),
    });
    renderPos(<LeaveCancelDialog leave={LEAVES.aung} onClose={onClose} />, {
      me: LEAVE_PEOPLE.aung,
    });
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain(
      "Ko Aung's leave on 08/Oct/2026 will be cancelled and the time can be booked again. This can't be undone.",
    );
    expect(within(dialog).getByRole('button', { name: 'Keep leave' })).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Plans changed' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel leave' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent('POST', `/api/v1/leaves/${L.aung}/cancel`)).toStrictEqual({
      note: 'Plans changed',
    });
  });

  it('a refusal stays in the dialog with the note kept; Keep leave sends nothing', async () => {
    routeFetch(fetchMock, {
      [`POST /api/v1/leaves/${L.approved}/cancel`]: json(403, problem(403, 'forbidden')),
    });
    renderPos(<LeaveCancelDialog leave={LEAVES.approved} onClose={onClose} />, {
      me: LEAVE_PEOPLE.aung,
    });
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Oops' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel leave' }));
    expect(await screen.findByTestId('leave-cancel-alert')).toBeTruthy();
    expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toBe('Oops');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep leave' }));
    expect(onClose).toHaveBeenCalled();
  });
});
