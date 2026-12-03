// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UserStatus } from '@point/shared';
import { toast } from '@point/ui';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS, PEOPLE, assignmentOf, employeeOf } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-employee-management task 11.1 — "The Access tab shows the login state, the invite buttons and the devices"
// (AD-EMP-02 · AD-LOGIN-04 · AD-CONF-01 / 02 · AD-PERM-02 · AD-CMP-05 · P1.EMP.13 – 16): Ma Thida's invited login with
// Resend and Cancel invite, the 60-second wait after a 429, Ko Aung's two devices, Log out all devices with its
// question, and no invite button for an ACTIVE user.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { AccessTab } = await import('./AccessTab');
const { useEmployee } = await import('../../lib/employees/queries');

/** The page's own read of the employee: the tab is given what the page holds. */
function Page({ id }: Readonly<{ id: string }>) {
  const employee = useEmployee(id).data;
  return employee === undefined ? null : <AccessTab employee={employee} />;
}

const THIDA = employeeOf({
  id: EMPLOYEE_IDS.E008,
  employee_code: 'E008',
  name_mm: 'မသီတာ',
  name_en: 'Ma Thida',
  user: {
    ...employeeOf().user,
    id: '0199a3f2-0000-7000-8002-00000000e008',
    email: 'thida@point.test',
    status: UserStatus.INVITED,
    invited_at: '2026-09-01T09:00:00+06:30',
    invite_last_sent_at: null,
    activated_at: null,
    last_login_at: null,
  },
  branches: [assignmentOf(SUMMARIES.B3)],
});
const AUNG = employeeOf();
const ANDROID = {
  id: '0199a3f2-0000-7000-800f-000000000001',
  device_label: 'Android · Chrome',
  login_method: 2,
  ip_address: '203.0.113.10',
  created_at: '2026-10-05T09:01:00+06:30',
  last_seen_at: '2026-10-05T09:20:00+06:30',
  is_current: false,
};
const WINDOWS = {
  id: '0199a3f2-0000-7000-800f-000000000002',
  device_label: 'Windows · Chrome',
  login_method: 1,
  ip_address: '198.51.100.7',
  created_at: '2026-10-04T17:30:00+06:30',
  last_seen_at: '2026-10-04T18:10:00+06:30',
  is_current: false,
};

const detail = (e: { id: string }) => `GET /api/v1/employees/${e.id}`;
const sessionsOf = (e: { id: string }) => `GET /api/v1/employees/${e.id}/sessions`;

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const posts = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => String(url));
const openInviteMenu = () =>
  fireEvent.pointerDown(screen.getByTestId('invite-menu'), { button: 0, pointerType: 'mouse' });

describe('The Access tab — the login', () => {
  it('Scenario: Ma Thida is invited — e-mail, the badge Invited, "Invited 01/Sep/2026 9:00 AM", "Activated –", Resend invite, Cancel invite in ⋮ and "No devices"', async () => {
    routeFetch(fetchMock, {
      [detail(THIDA)]: json(200, THIDA),
      [sessionsOf(THIDA)]: json(200, { items: [] }),
    });
    renderPos(<Page id={THIDA.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-access');
    const access = within(screen.getByTestId('employee-access'));
    expect(access.getByText('thida@point.test')).toBeTruthy();
    const badge = screen.getByTestId('employee-access').querySelector('[data-slot="status-badge"]');
    expect(badge?.textContent).toBe('Invited');
    expect(badge?.getAttribute('data-tone')).toBe('info');
    const fields = screen
      .getByTestId('employee-access')
      .querySelector('[data-slot="read-only-fields"]') as HTMLElement;
    const field = (label: string) =>
      within(fields).getByText(label, { selector: 'dt' }).parentElement?.textContent;
    expect(field('Invited')).toBe('Invited01/Sep/2026 9:00 AM');
    expect(field('Activated')).toBe('Activated–');
    expect(field('Invite last sent')).toBe('Invite last sent–');
    expect(field('Language')).toBe('LanguageEnglish');
    expect(within(fields).queryByText('Locked until')).toBeNull();
    expect(access.getByTestId('invite-resend').textContent).toBe('Resend invite');
    openInviteMenu();
    expect(screen.getByRole('menuitem', { name: 'Cancel invite' })).toBeTruthy();
    expect(await access.findByTestId('employee-devices-empty')).toBeTruthy();
    expect(access.getByText('No devices')).toBeTruthy();
    expect(screen.queryByTestId('devices-logout-all')).toBeNull();
  });

  it('shows Locked until only when it is set', async () => {
    const locked = employeeOf({
      user: { ...AUNG.user, login_locked_until: '2026-10-05T10:55:00+06:30' },
    });
    routeFetch(fetchMock, {
      [detail(locked)]: json(200, locked),
      [sessionsOf(locked)]: json(200, { items: [] }),
    });
    renderPos(<Page id={locked.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-access');
    expect(screen.getByText('Locked until')).toBeTruthy();
    expect(screen.getByText('05/Oct/2026 10:55 AM')).toBeTruthy();
  });

  it('Scenario: The active user has no invite buttons', async () => {
    routeFetch(fetchMock, {
      [detail(AUNG)]: json(200, AUNG),
      [sessionsOf(AUNG)]: json(200, { items: [] }),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-access');
    expect(screen.queryByTestId('invite-resend')).toBeNull();
    expect(screen.queryByTestId('invite-menu')).toBeNull();
  });

  it('Scenario: Resend and wait — the first shows the toast "Invite sent", the second "Try again in 40 seconds" and the button waits until then', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    let call = 0;
    routeFetch(fetchMock, {
      [detail(THIDA)]: json(200, THIDA),
      [sessionsOf(THIDA)]: json(200, { items: [] }),
      [`POST /api/v1/employees/${THIDA.id}/invite/resend`]: () => {
        call += 1;
        return call === 1
          ? json(202)
          : json(429, problem(429, 'rate_limited', { retry_after: 40 }));
      },
    });
    renderPos(<Page id={THIDA.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('invite-resend');
    fireEvent.click(screen.getByTestId('invite-resend'));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Invite sent'));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId('invite-resend'));
    expect((await screen.findByTestId('invite-resend-in')).textContent).toBe(
      'Try again in 40 seconds',
    );
    expect((screen.getByTestId('invite-resend') as HTMLButtonElement).disabled).toBe(true);
    // The countdown steps once a second: each step is a render of its own.
    const wait = async (seconds: number) => {
      for (let step = 0; step < seconds; step += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
      }
    };
    await wait(10);
    expect(screen.getByTestId('invite-resend-in').textContent).toBe('Try again in 30 seconds');
    await wait(30);
    expect(screen.queryByTestId('invite-resend-in')).toBeNull();
    expect((screen.getByTestId('invite-resend') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Cancel invite asks first with its consequence, then sends and shows the toast', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    routeFetch(fetchMock, {
      [detail(THIDA)]: json(200, THIDA),
      [sessionsOf(THIDA)]: json(200, { items: [] }),
      [`POST /api/v1/employees/${THIDA.id}/invite/cancel`]: json(200, THIDA),
    });
    renderPos(<Page id={THIDA.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('invite-resend');
    openInviteMenu();
    fireEvent.click(screen.getByTestId('invite-cancel'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel invite' });
    expect(dialog.textContent).toContain(
      'Ma Thida will not be able to sign in with this invite. The record stays.',
    );
    expect(posts()).toStrictEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel invite' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Saved'));
    expect(posts()).toStrictEqual([`/api/v1/employees/${THIDA.id}/invite/cancel`]);
  });

  it('another refusal of the resend is the alert', async () => {
    routeFetch(fetchMock, {
      [detail(THIDA)]: json(200, THIDA),
      [sessionsOf(THIDA)]: json(200, { items: [] }),
      [`POST /api/v1/employees/${THIDA.id}/invite/resend`]: json(
        409,
        problem(409, 'invalid_transition'),
      ),
    });
    renderPos(<Page id={THIDA.id} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('invite-resend'));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

describe('The Access tab — the devices', () => {
  it("Scenario: Ko Aung's devices — two rows with label, method, IP, signed in and last seen", async () => {
    routeFetch(fetchMock, {
      [detail(AUNG)]: json(200, AUNG),
      [sessionsOf(AUNG)]: json(200, { items: [ANDROID, WINDOWS] }),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId(`device-row-${ANDROID.id}`);
    const row = (id: string) =>
      within(screen.getByTestId(`device-row-${id}`).closest('tr') as HTMLElement)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    // The test viewport is a laptop; the cards of a phone carry the same fields.
    expect(row(ANDROID.id)).toStrictEqual([
      'Android · Chrome',
      'Email code',
      '203.0.113.10',
      '05/Oct/2026 9:01 AM',
      '05/Oct/2026 9:20 AM',
    ]);
    expect(row(WINDOWS.id)).toStrictEqual([
      'Windows · Chrome',
      'Google',
      '198.51.100.7',
      '04/Oct/2026 5:30 PM',
      '04/Oct/2026 6:10 PM',
    ]);
  });

  it('Scenario: Log out all devices — the question "Ko Aung will be signed out of 2 devices now.", the optional reason, the toast and an empty list', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    let items = [ANDROID, WINDOWS];
    routeFetch(fetchMock, {
      [detail(AUNG)]: json(200, AUNG),
      [sessionsOf(AUNG)]: () => json(200, { items }),
      [`POST /api/v1/employees/${AUNG.id}/sessions/revoke-all`]: () => {
        items = [];
        return json(204);
      },
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('devices-logout-all'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Log out all devices' });
    expect(dialog.textContent).toContain('Ko Aung will be signed out of 2 devices now.');
    expect(within(dialog).getByRole('button', { name: 'Keep signed in' })).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Lost phone' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log out all devices' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Signed out of all devices'));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(call?.[1]?.body))).toStrictEqual({ reason: 'Lost phone' });
    expect(await screen.findByTestId('employee-devices-empty')).toBeTruthy();
    expect(screen.queryByTestId('devices-logout-all')).toBeNull();
  });

  it('Keep signed in closes the question and sends nothing', async () => {
    routeFetch(fetchMock, {
      [detail(AUNG)]: json(200, AUNG),
      [sessionsOf(AUNG)]: json(200, { items: [ANDROID] }),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('devices-logout-all'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Ko Aung will be signed out of 1 devices now.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep signed in' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(posts()).toStrictEqual([]);
  });

  it('a refusal of log out all stays inside the dialog', async () => {
    routeFetch(fetchMock, {
      [detail(AUNG)]: json(200, AUNG),
      [sessionsOf(AUNG)]: json(200, { items: [ANDROID] }),
      [`POST /api/v1/employees/${AUNG.id}/sessions/revoke-all`]: json(
        500,
        problem(500, 'internal_error'),
      ),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('devices-logout-all'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Log out all devices' }));
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
  });

  it('a failed list shows the error state with Retry', async () => {
    let answer = json(500, problem(500, 'internal_error'));
    routeFetch(fetchMock, {
      [detail(AUNG)]: json(200, AUNG),
      [sessionsOf(AUNG)]: () => answer,
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    answer = json(200, { items: [WINDOWS] });
    fireEvent.click(retry);
    await screen.findByTestId(`device-row-${WINDOWS.id}`);
  });
});
