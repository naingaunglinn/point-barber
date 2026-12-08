// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { T1, T2, TYPES, TYPE_PEOPLE, typeOf } from '../../../../../test/notification-type-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-notifications-inbox tasks 9.1 / 9.2 — Settings › Notification types (spec "Settings › Notification types
// lets an admin switch types on and off" · AD-NTF-02 · D-NTF-03 · AD-PERM-02 · AD-STATE-04 · AD-RT-02 · NT-9 ·
// design D12): the list in two groups, the lock and the disabled switch of the mandatory types, the request
// with `expected_updated_at` and the toast, the 409 `conflict` banner that keeps the switch, a mandatory 409,
// a read-only holder and a stranger.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/notification-types',
  useSearchParams: () => new URLSearchParams(),
}));
const success = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock('@point/ui', async (original) => ({
  ...(await original<typeof import('@point/ui')>()),
  toast: { success, warning: vi.fn() },
}));
const { NotificationTypesScreen } = await import('./notification-types-screen');

const LIST = 'GET /api/v1/notification-types';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  success.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const sent = (path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === path && init?.method === 'PATCH',
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const open = async (me = TYPE_PEOPLE.kyawZin) => {
  renderPos(<NotificationTypesScreen />, { me });
  return screen.findByTestId('notification-type-booking.new', {}, { timeout: 5000 });
};
const SWITCH = (code: string) => screen.getByTestId(`notification-type-switch-${code}`);

describe('add-notifications-inbox · Settings › Notification types', () => {
  it("Scenario: The admin's screen — three rows in two groups, the two mandatory ones locked", async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: TYPES }) });
    await open();
    expect(screen.getByTestId('notification-type-group-1').textContent).toContain('Booking');
    expect(screen.getByTestId('notification-type-group-6').textContent).toContain('Security');
    const booking = screen.getByTestId('notification-type-booking.new');
    // The recipient text is read-only; the name falls back to the code when the type has no name key.
    expect(booking.textContent).toContain('Branch staff');
    expect(booking.textContent).toContain('booking.new');
    for (const code of ['job.failed', 'login.new_device']) {
      expect(screen.getByTestId(`notification-type-lock-${code}`)).toBeTruthy();
      expect(SWITCH(code).hasAttribute('disabled')).toBe(true);
      expect(screen.getByTestId(`notification-type-${code}`).textContent).toContain(
        'Always on — this type cannot be turned off.',
      );
    }
    expect(SWITCH('booking.new').hasAttribute('disabled')).toBe(false);
    const job = screen.getByTestId('notification-type-job.failed');
    expect(job.textContent).toContain('Background job failed');
    expect(job.textContent).toContain('Administrators');
    expect(job.textContent).toContain('settings.update');
    expect(screen.getByTestId('notification-type-login.new_device').textContent).toContain(
      'New sign-in on a device',
    );
  });

  it('Scenario: Switching one off — the request carries updated_at as expected_updated_at, the toast shows', async () => {
    let items = [...TYPES];
    routeFetch(fetchMock, {
      [LIST]: () => json(200, { items }),
      'PATCH /api/v1/notification-types/booking.new': () => {
        const off = typeOf('booking.new', 1, {
          enabled: false,
          updated_at: T2,
          default_recipient_rule: 4,
        });
        items = [off, ...TYPES.slice(1)];
        return json(200, off);
      },
    });
    await open();
    fireEvent.click(SWITCH('booking.new'));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Notification type saved'));
    expect(sent('/api/v1/notification-types/booking.new')).toStrictEqual({
      enabled: false,
      expected_updated_at: T1,
    });
    await waitFor(() => expect(SWITCH('booking.new').getAttribute('aria-checked')).toBe('false'));
  });

  it('Scenario: Stale page — the 409 conflict banner with Reload; the switch keeps its state', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, { items: TYPES }),
      'PATCH /api/v1/notification-types/booking.new': json(409, problem(409, 'conflict')),
    });
    await open();
    fireEvent.click(SWITCH('booking.new'));
    const banner = await screen.findByTestId('notification-types-conflict');
    expect(banner.textContent).toContain(
      'This type was changed by someone else. Reload to see the changes.',
    );
    expect(SWITCH('booking.new').getAttribute('aria-checked')).toBe('true');
    expect(success).not.toHaveBeenCalled();
    fireEvent.click(within(banner).getByTestId('notification-types-reload'));
    await waitFor(() => expect(screen.queryByTestId('notification-types-conflict')).toBeNull());
  });

  it('a 409 notification_mandatory shows error.notification_mandatory', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, { items: TYPES }),
      'PATCH /api/v1/notification-types/booking.new': json(
        409,
        problem(409, 'notification_mandatory'),
      ),
    });
    await open();
    fireEvent.click(SWITCH('booking.new'));
    expect((await screen.findByTestId('notification-types-alert')).textContent).toContain(
      'This type is required and cannot be turned off.',
    );
  });

  it('Scenario: A read-only holder — Ma Hnin (Types viewer at B3) sees the list with every switch disabled', async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: TYPES }) });
    await open(TYPE_PEOPLE.viewer);
    for (const type of TYPES) expect(SWITCH(type.code).hasAttribute('disabled')).toBe(true);
  });

  it('notification.update at a branch only is read-only too (company master)', async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: TYPES }) });
    await open(TYPE_PEOPLE.editorAtB3);
    expect(SWITCH('booking.new').hasAttribute('disabled')).toBe(true);
  });

  it('Scenario: A stranger — Ko Aung gets the 403 page and no request', () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: TYPES }) });
    renderPos(<NotificationTypesScreen />, { me: TYPE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a list the API refuses shows the error state with Retry', async () => {
    routeFetch(fetchMock, { [LIST]: json(500, problem(500, 'internal_error')) });
    renderPos(<NotificationTypesScreen />, { me: TYPE_PEOPLE.kyawZin });
    expect(await screen.findByRole('button', { name: 'Retry' }, { timeout: 5000 })).toBeTruthy();
  });
});
