// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type CustomerDto, CustomerStatus } from '@point/shared';
import { toast } from '@point/ui';

import { CUSTOMER_IDS, PEOPLE, customerOf } from '../../../../../test/customer-fixtures';
import { renderPos, routeFetch, type Route } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-customer-management tasks 4.8 / 4.9 — "The customer page edits, deactivates, archives and restores for
// the right holders" (AD-CUS-02 · AD-FORM-08 · AD-RT-02 · AD-RSN-01 · AD-CONF-02 · AD-PERM-02 · owner CM5 ·
// design D11): the Edit sheet (only for customer.update; changed members + expected_updated_at; 409 conflict
// with Reload; 409 already_exists; the discard prompt) and the status actions (Deactivate / Re-activate at
// once, Archive through the reason dialog with the count of a 409, the archived page with Restore only).
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/customers/${CUSTOMER_IDS.MA_SU}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { CustomerScreen } = await import('./customer-screen');

const T1 = '2026-10-05T09:30:00.123+06:30';
const T2 = '2026-10-05T09:31:00.456+06:30';
const ARCHIVED_AT = '2026-10-05T09:00:00.000+06:30';
const ID = CUSTOMER_IDS.MA_SU;
const DETAIL = `GET /api/v1/customers/${ID}`;
const PATCH = `PATCH /api/v1/customers/${ID}`;
const STATUS = `POST /api/v1/customers/${ID}/status`;
const ARCHIVE = `POST /api/v1/customers/${ID}/archive`;
const RESTORE = `POST /api/v1/customers/${ID}/restore`;
const MA_SU = customerOf({ updated_at: T1 });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Routes the detail to the customers given, in turn (the last one stays), and the other routes as given. */
function serve(customers: readonly CustomerDto[], routes: Record<string, Route> = {}) {
  const list = [...customers];
  routeFetch(fetchMock, {
    ...routes,
    [DETAIL]: () => json(200, list.length > 1 ? list.shift() : list[0]),
  });
}

const field = (member: string) => screen.getByTestId(`customer-field-${member}`);
const input = (member: string) => within(field(member)).getByRole('textbox') as HTMLInputElement;
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const bodyOf = (method: string) => {
  const call = fetchMock.mock.calls.filter(([, init]) => init?.method === method).at(-1);
  return JSON.parse(String(call?.[1]?.body)) as unknown;
};
const sent = (method: string, path: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === method && String(url) === `/api/v1/customers/${path}`,
  ).length;
const openMenu = () =>
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), {
    button: 0,
    pointerType: 'mouse',
  });
const badge = () => screen.queryByTestId('customer-status-badge');

async function save() {
  const button = screen.getByTestId('customer-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}

async function openSheet(me = PEOPLE.hnin) {
  renderPos(<CustomerScreen id={ID} />, { me });
  fireEvent.click(await screen.findByTestId('customer-edit'));
  await screen.findByTestId('customer-form');
}

describe('The Edit sheet (task 4.8)', () => {
  it('is offered only with customer.update', async () => {
    serve([MA_SU]);
    const { unmount } = renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.aung });
    await screen.findByTestId('customer-header');
    await screen.findByTestId('customer-overview');
    expect(screen.queryByTestId('customer-edit')).toBeNull();
    unmount();
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.hnin });
    expect(await screen.findByTestId('customer-edit')).toBeTruthy();
  });

  it('Scenario: Ma Hnin edits the notes — only notes and expected_updated_at are sent, then the toast and the new notes', async () => {
    const toastSpy = vi.spyOn(toast, 'success');
    const saved = customerOf({ notes: 'Prefers a short fade. Allergic.', updated_at: T2 });
    serve([MA_SU, saved], { [PATCH]: json(200, saved) });
    await openSheet();
    expect(input('name').value).toBe('Ma Su');
    expect(input('phone').value).toBe('09 7712 3456');
    type(input('notes'), 'Prefers a short fade. Allergic.');
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({
      notes: 'Prefers a short fade. Allergic.',
      expected_updated_at: T1,
    });
    expect(toastSpy).toHaveBeenCalledWith('Customer saved');
    expect(screen.queryByTestId('customer-form')).toBeNull();
    expect(screen.getByTestId('customer-notes').textContent).toContain('Allergic.');
  });

  it('sends the phone only when its number changed, and empty notes as null', async () => {
    const saved = customerOf({
      phone: '09 7712 9999',
      phone_normalized: '+95977129999',
      notes: null,
    });
    serve([MA_SU, saved], { [PATCH]: json(200, saved) });
    await openSheet();
    type(input('phone'), '09 7712 9999');
    type(input('notes'), '');
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({
      phone: '09 7712 9999',
      notes: null,
      expected_updated_at: T1,
    });
  });

  it('the same number in another format sends no phone', async () => {
    serve([MA_SU, MA_SU], { [PATCH]: json(200, MA_SU) });
    await openSheet();
    type(input('phone'), '+95 9 7712 3456');
    type(input('name'), 'Ma Su Su');
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({ name: 'Ma Su Su', expected_updated_at: T1 });
  });

  it('a blank Name says "required" under it and nothing is sent', async () => {
    serve([MA_SU]);
    await openSheet();
    type(input('name'), '');
    await save();
    expect(sent('PATCH', ID)).toBe(0);
    expect(
      document.getElementById(input('name').getAttribute('aria-describedby')?.split(' ')[0] ?? '')
        ?.textContent,
    ).toBe('This field is required.');
  });

  it('Scenario: 409 conflict — the banner with Reload, the typed values kept; Reload loads the customer again', async () => {
    const newer = customerOf({ notes: 'Changed by Ko Zaw.', updated_at: T2 });
    serve([MA_SU, newer], { [PATCH]: json(409, problem(409, 'conflict')) });
    await openSheet();
    type(input('notes'), 'My own change');
    await save();
    const banner = screen.getByTestId('customer-conflict-banner');
    expect(banner.textContent).toContain(
      'This customer was changed by someone else. Reload to see the changes.',
    );
    expect(input('notes').value).toBe('My own change');
    fireEvent.click(within(banner).getByRole('button', { name: 'Reload' }));
    await flush();
    await flush();
    expect(screen.queryByTestId('customer-conflict-banner')).toBeNull();
    expect(input('notes').value).toBe('My own change');
    expect(screen.getByTestId('customer-notes').textContent).toContain('Changed by Ko Zaw.');
  });

  it('409 already_exists shows the taken-phone alert with Open customer, the typed values kept', async () => {
    serve([MA_SU], {
      [PATCH]: json(
        409,
        problem(409, 'already_exists', {
          context: {
            customer_id: CUSTOMER_IDS.DAW_MYA,
            status: CustomerStatus.ACTIVE,
            archived: false,
          },
        }),
      ),
    });
    await openSheet();
    type(input('phone'), '09 4500 1122');
    await save();
    const alert = screen.getByTestId('customer-phone-taken');
    expect(alert.textContent).toContain('A customer with this phone already exists.');
    expect(input('phone').value).toBe('09 4500 1122');
    fireEvent.click(within(alert).getByRole('button', { name: 'Open customer' }));
    expect(push).toHaveBeenCalledWith(`/customers/${CUSTOMER_IDS.DAW_MYA}`);
  });

  it('closing with unsaved edits asks "Discard changes?"; Keep editing keeps them, Discard closes', async () => {
    serve([MA_SU]);
    await openSheet();
    type(input('notes'), 'Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(input('notes').value).toBe('Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const again = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(again).getByRole('button', { name: 'Discard' }));
    await flush();
    expect(screen.queryByTestId('customer-form')).toBeNull();
    expect(sent('PATCH', ID)).toBe(0);
  });
});

describe('The status actions (task 4.9)', () => {
  it('Scenario: U Kyaw Zin deactivates Ma Su at once — no dialog, the Inactive badge and Re-activate', async () => {
    const toastSpy = vi.spyOn(toast, 'success');
    const inactive = customerOf({ status: CustomerStatus.INACTIVE, updated_at: T2 });
    serve([MA_SU, inactive], { [STATUS]: json(200, inactive) });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('customer-deactivate'));
    await flush();
    await flush();
    expect(bodyOf('POST')).toStrictEqual({ status: CustomerStatus.INACTIVE });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(toastSpy).toHaveBeenCalledWith('Customer set to Inactive');
    expect(badge()?.textContent).toBe('Inactive');
    expect(screen.queryByTestId('customer-deactivate')).toBeNull();
    expect(screen.getByTestId('customer-reactivate').tagName).toBe('BUTTON');
  });

  it('Re-activate sends status 1 at once and the badge goes', async () => {
    const inactive = customerOf({ status: CustomerStatus.INACTIVE });
    const active = customerOf({ updated_at: T2 });
    serve([inactive, active], { [STATUS]: json(200, active) });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('customer-reactivate'));
    await flush();
    await flush();
    expect(bodyOf('POST')).toStrictEqual({ status: CustomerStatus.ACTIVE });
    expect(badge()).toBeNull();
    expect(screen.getByTestId('customer-deactivate')).toBeTruthy();
  });

  it('Scenario: Archive asks through the reason dialog — the consequence, an optional note, then the archived page with the banner and Restore only', async () => {
    const toastSpy = vi.spyOn(toast, 'success');
    const archived = customerOf({ archived_at: ARCHIVED_AT, updated_at: T2 });
    serve([MA_SU, archived], { [ARCHIVE]: json(200, archived) });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('customer-deactivate');
    expect(screen.queryByTestId('customer-archive')).toBeNull(); // behind the ⋮ menu
    openMenu();
    fireEvent.click(await screen.findByTestId('customer-archive'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive customer' });
    expect(dialog.textContent).toContain(
      'Ma Su will be hidden from the customer list and search. The history stays, the phone number stays reserved, and you can restore the customer later.',
    );
    const note = within(dialog).getByRole('textbox', { name: 'Note (optional)' });
    expect(note.getAttribute('maxlength')).toBe('500');
    expect(within(dialog).getByRole('button', { name: 'Keep customer' })).toBeTruthy();
    type(note, 'Asked to be removed');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive customer' }));
    await flush();
    await flush();
    expect(bodyOf('POST')).toStrictEqual({ note: 'Asked to be removed' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(toastSpy).toHaveBeenCalledWith('Customer archived');
    expect(badge()?.textContent).toBe('Archived');
    expect(screen.getByRole('status').textContent).toContain('This customer is archived.');
    expect(screen.getByTestId('customer-restore')).toBeTruthy();
    expect(screen.queryByTestId('customer-edit')).toBeNull();
    expect(screen.queryByTestId('customer-deactivate')).toBeNull();
    expect(screen.queryByTestId('customer-reactivate')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('archives without a note: an empty body', async () => {
    const archived = customerOf({ archived_at: ARCHIVED_AT });
    serve([MA_SU, archived], { [ARCHIVE]: json(200, archived) });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('customer-deactivate');
    openMenu();
    fireEvent.click(await screen.findByTestId('customer-archive'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive customer' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive customer' }));
    await flush();
    await flush();
    expect(bodyOf('POST')).toStrictEqual({});
  });

  it('Scenario: 409 customer_has_active_bookings — the count stays inside the dialog and the customer stays Active', async () => {
    serve([MA_SU], {
      [ARCHIVE]: json(409, problem(409, 'customer_has_active_bookings', { context: { count: 2 } })),
    });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('customer-deactivate');
    openMenu();
    fireEvent.click(await screen.findByTestId('customer-archive'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive customer' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive customer' }));
    await flush();
    await flush();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByTestId('customer-has-active-bookings').textContent).toContain(
      'This customer has 2 booked or started bookings. Cancel or finish them first.',
    );
    expect(badge()).toBeNull();
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep customer' }),
    );
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Scenario: an archived customer offers Restore only; Restore brings the customer back as Active', async () => {
    const toastSpy = vi.spyOn(toast, 'success');
    const archived = customerOf({ archived_at: ARCHIVED_AT });
    const restored = customerOf({ updated_at: T2 });
    serve([archived, restored], { [RESTORE]: json(200, restored) });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('customer-restore'));
    await flush();
    await flush();
    expect(sent('POST', `${ID}/restore`)).toBe(1);
    expect(toastSpy).toHaveBeenCalledWith('Customer restored');
    expect(badge()).toBeNull();
    expect(screen.queryByTestId('customer-restore')).toBeNull();
    expect(screen.getByTestId('customer-deactivate')).toBeTruthy();
  });

  it('shows the header actions only to the right holders: Ma Hnin sees Edit but no status action; Ko Aung sees none', async () => {
    serve([MA_SU]);
    const { unmount } = renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.hnin });
    await screen.findByTestId('customer-edit');
    expect(screen.queryByTestId('customer-deactivate')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    unmount();
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.aung });
    await screen.findByTestId('customer-overview');
    expect(screen.queryByTestId('customer-edit')).toBeNull();
    expect(screen.queryByTestId('customer-deactivate')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('a refused Deactivate shows its error at the top of the page', async () => {
    serve([MA_SU], { [STATUS]: json(500, problem(500, 'internal_error')) });
    renderPos(<CustomerScreen id={ID} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('customer-deactivate'));
    await flush();
    await flush();
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    expect(badge()).toBeNull();
  });
});
