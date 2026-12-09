// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadMessages } from '@point/i18n';

import { PEOPLE } from '../../test/branch-fixtures';
import { renderPos } from '../../test/pos-render';
import { json, renderStaff } from '../../test/render';

// add-pwa-install task 4.5 — spec "The install guide is reachable from the user menu and the More screen"
// (AD-NAV-07 · AD-NAV-02 · PW7): the entry `nav.me.install` sits in the top-bar user menu (which AppShell shows
// from 768 px) and on the More screen above Sign out; it needs no permission code.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');
const { SessionLayer } = await import('../../lib/session/session-layer');

/** Page content in the tests (a value, not JSX text — CG-I18N-01 lints JSX text). */
const PAGE = 'page';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the install guide entry', () => {
  it.each(['en', 'my'] as const)(
    'Scenario: From the More screen on a phone — %s: a link to /install above Sign out',
    (locale) => {
      renderPos(<MoreScreen />, { me: PEOPLE.aung, locale });
      const link = screen.getByTestId('more-install');
      expect(link.getAttribute('href')).toBe('/install');
      expect(link.textContent).toBe(loadMessages(locale).nav.me.install);
      const signOut = screen.getByTestId('more-sign-out');
      expect(link.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );

  it('the More entry needs no permission code — a user with no grants sees it', () => {
    renderPos(<MoreScreen />, { me: { ...PEOPLE.aung, grants: [] } });
    expect(screen.getByTestId('more-install')).toBeTruthy();
  });

  it('Scenario: From the user menu on a laptop — Install app opens /install, in the top-bar user slot', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(url === '/api/v1/me' ? json(200, PEOPLE.kyawZin) : json(200, { items: [] })),
    );
    renderStaff(
      <SessionLayer locale="en">
        <p data-testid="page">{PAGE}</p>
      </SessionLayer>,
    );
    const toggle = await screen.findByTestId('user-menu-toggle');
    // The user slot is hidden below 768 px (`hidden md:block`), where More holds the entry instead.
    const slot = toggle.closest('[data-slot="top-user"]');
    expect(slot?.className).toContain('md:block');
    fireEvent.pointerDown(toggle, { button: 0, pointerType: 'mouse' });
    const item = await screen.findByTestId('user-menu-install');
    expect(item.textContent).toBe(loadMessages('en').nav.me.install);
    const items = screen.getAllByRole('menuitem');
    expect(items.at(-1)?.textContent).toBe('Sign out');
    fireEvent.click(item);
    expect(push).toHaveBeenCalledWith('/install');
  });

  it('the user menu entry is in Myanmar when the page is', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(url === '/api/v1/me' ? json(200, PEOPLE.kyawZin) : json(200, { items: [] })),
    );
    renderStaff(
      <SessionLayer locale="my">
        <p data-testid="page">{PAGE}</p>
      </SessionLayer>,
      { locale: 'my' },
    );
    fireEvent.pointerDown(await screen.findByTestId('user-menu-toggle'), {
      button: 0,
      pointerType: 'mouse',
    });
    expect((await screen.findByTestId('user-menu-install')).textContent).toBe(
      loadMessages('my').nav.me.install,
    );
  });
});
