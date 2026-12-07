// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LeaveStatus } from '@point/shared';

import { AFFECTED, LEAVE_PEOPLE, LEAVES, L, page } from '../../../../../test/leave-fixtures';
import { TYPES } from '../../../../../test/leave-type-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-leave-requests task 6.4 — leave "My leave and the request form" (AD-LV-01 · AD-LIST-02 · AD-STATE-01 …
// 04 · design D10): Ko Aung's list on a 360 px phone — type, `08/Oct/2026`, *Full day*, *Pending* —
// **Edit** and **Cancel** only on PENDING rows, the empty state, the request button and the drawer.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/leave',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const { MyLeaveScreen } = await import('./my-leave-screen');

const LIST = 'GET /api/v1/me/leaves?limit=25';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/me/leave');
  mockViewport(360);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` in every passive effect, and a render still pending here
  // must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
});

const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [LIST]: json(200, page([LEAVES.aung, LEAVES.approved])),
    'GET /api/v1/leave-types?status=1': json(200, { items: [TYPES.paid, TYPES.sick] }),
    ...extra,
  });

describe('add-leave-requests · leave · My leave', () => {
  it('Scenario: Ko Aung on a 360 px phone — a card per leave with the type, the date, the portion, the status', async () => {
    routes();
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    const row = await screen.findByTestId(`leave-row-${L.aung}`);
    const card = row.closest('[data-slot="card"]') as HTMLElement;
    expect(card.textContent).toContain('Paid leave');
    expect(card.textContent).toContain('08/Oct/2026 · Full day');
    expect(card.textContent).toContain('Pending');
    const other = screen
      .getByTestId(`leave-row-${L.approved}`)
      .closest('[data-slot="card"]') as HTMLElement;
    expect(other.textContent).toContain('Training');
    expect(other.textContent).toContain('15/Oct/2026 · Full day');
    expect(other.textContent).toContain('Approved');
  });

  it('Scenario: Edit and Cancel only on the PENDING row', async () => {
    routes();
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-row-${L.aung}`);
    expect(screen.getByTestId(`leave-edit-${L.aung}`)).toBeTruthy();
    expect(screen.getByTestId(`leave-cancel-${L.aung}`)).toBeTruthy();
    expect(screen.queryByTestId(`leave-edit-${L.approved}`)).toBeNull();
    expect(screen.queryByTestId(`leave-cancel-${L.approved}`)).toBeNull();
  });

  it('the table from 768 px — Type · Dates · Day portion · Status', async () => {
    mockViewport(1280);
    routes();
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-row-${L.aung}`);
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers.slice(0, 4)).toStrictEqual(['Type', 'Dates', 'Day portion', 'Status']);
    const cells = within(screen.getAllByRole('row')[1] as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(0, 4)).toStrictEqual(['Paid leave', '08/Oct/2026', 'Full day', 'Pending']);
  });

  it('the empty state', async () => {
    routes({ [LIST]: json(200, page([])) });
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    expect(await screen.findByText('No leave yet.')).toBeTruthy();
  });

  it('a failed load shows the error with Retry; it needs no permission code', async () => {
    routes({ [LIST]: json(500, problem(500, 'internal_error')) });
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('refused-page')).toBeNull();
  });

  it('Request leave opens the form; Edit opens it on the leave; the row opens the drawer', async () => {
    routes({
      [`GET /api/v1/leaves/${L.aung}`]: json(200, { ...LEAVES.aung, affected_bookings: AFFECTED }),
      [`GET /api/v1/leaves/${L.aung}/affected-bookings`]: json(200, { items: AFFECTED }),
    });
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-row-${L.aung}`);
    expect(screen.getByTestId('leave-request').textContent).toBe('Request leave');
    fireEvent.click(screen.getByTestId('leave-request'));
    expect(await screen.findByTestId('leave-form')).toBeTruthy();
    expect(screen.queryByTestId('leave-field-employee_id')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('leave-form')).toBeNull());

    fireEvent.click(screen.getByTestId(`leave-edit-${L.aung}`));
    const form = await screen.findByTestId('leave-form');
    expect(await within(form).findByTestId(`leave-type-${TYPES.paid.id}`)).toBeTruthy();
    expect(
      (within(form).getByRole('textbox', { name: /^Start date/ }) as HTMLInputElement).value,
    ).toBe('08/Oct/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('leave-form')).toBeNull());

    fireEvent.click(screen.getByTestId(`leave-row-${L.aung}`));
    expect(await screen.findByTestId('leave-drawer')).toBeTruthy();
    expect(await screen.findByTestId(`leave-affected-${AFFECTED[0].booking_id}`)).toBeTruthy();
    expect(window.location.search).toBe(`?drawer=leave:${L.aung}`);
  });

  it('the address names the drawer: ?drawer=leave:<id> opens it on load', async () => {
    window.history.replaceState(null, '', `/me/leave?drawer=leave:${L.aung}`);
    routes({
      [`GET /api/v1/leaves/${L.aung}`]: json(200, { ...LEAVES.aung, affected_bookings: [] }),
      [`GET /api/v1/leaves/${L.aung}/affected-bookings`]: json(200, { items: [] }),
    });
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    expect(await screen.findByTestId('leave-summary')).toBeTruthy();
    // No history entry was added for it, so closing takes `?drawer=` out of the address itself.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('leave-drawer')).toBeNull());
    expect(window.location.search).toBe('');
  });

  it('Cancel on a PENDING row asks first, then cancels', async () => {
    routes({
      [`POST /api/v1/leaves/${L.aung}/cancel`]: json(200, {
        ...LEAVES.aung,
        status: LeaveStatus.CANCELLED,
      }),
    });
    renderPos(<MyLeaveScreen />, { me: LEAVE_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId(`leave-cancel-${L.aung}`));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel leave' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url) === `/api/v1/leaves/${L.aung}/cancel` && init?.method === 'POST',
      ),
    ).toBe(true);
    // The list loads again after the write.
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([url]) => String(url) === '/api/v1/me/leaves?limit=25').length,
      ).toBeGreaterThanOrEqual(2),
    );
  });
});
