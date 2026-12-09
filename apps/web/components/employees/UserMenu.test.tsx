// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PEOPLE, employeeOf } from '../../test/employee-fixtures';
import { PICKED, assignmentOf } from '../../test/fixtures/role-assignments';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-employee-management task 9.1 — "The top-bar name opens the signed-in user's own profile page" (AD-NAV-07
// v1.8 · AD-LAY-01 · owner EM5): the name links to /profile, the ▾ opens a menu with the feature links (My schedule, My leave, Clock in/out, My attendance), My devices and Sign out,
// the test ids `user-menu-name` and `user-menu-sign-out` are kept, and *More* links the name to /profile too.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { UserMenu } = await import('./UserMenu');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const openMenu = () =>
  fireEvent.pointerDown(screen.getByTestId('user-menu-toggle'), {
    button: 0,
    pointerType: 'mouse',
  });

describe('The user menu of the top bar', () => {
  it('Scenario: Ko Aung taps his name — a link to /profile, in his language', () => {
    renderPos(<UserMenu me={PEOPLE.aung} onSignOut={vi.fn()} />, { me: PEOPLE.aung });
    const name = screen.getByTestId('user-menu-name');
    expect([name.textContent, name.getAttribute('href')]).toStrictEqual(['Ko Aung', '/profile']);
    cleanup();
    renderPos(<UserMenu me={PEOPLE.aung} onSignOut={vi.fn()} />, { me: PEOPLE.aung, locale: 'my' });
    expect(screen.getByTestId('user-menu-name').textContent).toBe('ကိုအောင်');
  });

  it('Scenario: The user menu — ▾ opens a menu that lists My devices and Sign out', () => {
    renderPos(<UserMenu me={PEOPLE.aung} onSignOut={vi.fn()} />, { me: PEOPLE.aung });
    expect(screen.queryByTestId('user-menu-sign-out')).toBeNull();
    openMenu();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toStrictEqual([
      'My devices',
      'Sign out',
    ]);
  });

  it('My devices opens /me/devices and Sign out signs out', () => {
    const signOut = vi.fn();
    renderPos(<UserMenu me={PEOPLE.aung} onSignOut={signOut} />, { me: PEOPLE.aung });
    openMenu();
    fireEvent.click(screen.getByTestId('user-menu-my-devices'));
    expect(push).toHaveBeenCalledWith('/me/devices');
    openMenu();
    fireEvent.click(screen.getByTestId('user-menu-sign-out'));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('Scenario: The user menu lists My schedule, My leave, Clock in/out and My attendance before My devices', () => {
    renderPos(
      <UserMenu
        me={PEOPLE.aung}
        onSignOut={vi.fn()}
        links={[
          { label: 'My schedule', href: '/me/schedule', testId: 'user-menu-my-schedule' },
          { label: 'My leave', href: '/me/leave', testId: 'user-menu-my-leave' },
          { label: 'Clock in/out', href: '/me/clock', testId: 'user-menu-clock' },
          { label: 'My attendance', href: '/me/attendance', testId: 'user-menu-my-attendance' },
        ]}
      />,
      { me: PEOPLE.aung },
    );
    expect(screen.queryByTestId('user-menu-my-leave')).toBeNull();
    openMenu();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toStrictEqual([
      'My schedule',
      'My leave',
      'Clock in/out',
      'My attendance',
      'My devices',
      'Sign out',
    ]);
    fireEvent.click(screen.getByTestId('user-menu-my-leave'));
    expect(push).toHaveBeenCalledWith('/me/leave');
  });

  it('Scenario: A phone — More links the name to /profile', () => {
    renderPos(<MoreScreen />, { me: PEOPLE.aung });
    const name = screen.getByTestId('more-name');
    expect([name.textContent, name.getAttribute('href')]).toStrictEqual(['Ko Aung', '/profile']);
  });
});

describe('add-role-permission-matrix · the primary role under the name (task 9.3 / 9.5 · owner RM7)', () => {
  const own = `GET /api/v1/employees/${PEOPLE.aung.employee.id}`;

  it('Scenario: Primary role of two — Barber (01/Sep) and Manager (05/Oct): the label is Barber', async () => {
    routeFetch(fetchMock, {
      [own]: json(
        200,
        employeeOf({
          id: PEOPLE.aung.employee.id,
          roles: [
            assignmentOf(PICKED.manager, { assigned_at: '2026-10-05T09:00:00.000+06:30' }),
            assignmentOf(PICKED.barber, { assigned_at: '2026-09-01T09:00:00.000+06:30' }),
          ],
        }),
      ),
    });
    renderPos(<UserMenu me={PEOPLE.aung} onSignOut={vi.fn()} />, { me: PEOPLE.aung });
    await waitFor(() => expect(screen.getByTestId('user-menu-role').textContent).toBe('Barber'));
  });

  it('Scenario: No role — no label', async () => {
    routeFetch(fetchMock, {
      [own]: json(200, employeeOf({ id: PEOPLE.aung.employee.id, roles: [] })),
    });
    renderPos(<UserMenu me={PEOPLE.aung} onSignOut={vi.fn()} />, { me: PEOPLE.aung });
    await waitFor(() =>
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
        `/api/v1/employees/${PEOPLE.aung.employee.id}`,
      ),
    );
    expect(screen.queryByTestId('user-menu-role')).toBeNull();
  });
});
