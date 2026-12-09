// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AUNG_ME, HNIN_ME, KYAW_ZIN_ME } from '../../test/audit-fixtures';
import { renderPos } from '../../test/pos-render';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings',
  useSearchParams: () => new URLSearchParams(),
}));
const { useSettingsScreens } = await import('./settings-nav');

// add-audit-log-screen task 4.2 — the Settings menu shows *Audit log* to a holder of `audit.view` and to no
// one else (spec "Ko Aung has no entry" · AD-NAV-02 · AD-PERM-02).
function Menu() {
  return (
    <ul>
      {useSettingsScreens().map((screen) => (
        <li key={screen.key}>
          <a href={screen.href}>{screen.label}</a>
        </li>
      ))}
    </ul>
  );
}

afterEach(cleanup);

describe('the Settings menu', () => {
  it.each([
    ['company admin', KYAW_ZIN_ME],
    ['branch manager', HNIN_ME],
  ])('shows Audit log to a %s', (_who, me) => {
    renderPos(<Menu />, { me });
    expect(screen.getByRole('link', { name: 'Audit log' }).getAttribute('href')).toBe(
      '/settings/audit-log',
    );
  });

  it('Scenario: Ko Aung has no entry', () => {
    renderPos(<Menu />, { me: AUNG_ME });
    expect(screen.queryByRole('link', { name: 'Audit log' })).toBeNull();
  });

  it('shows Audit log in Myanmar', () => {
    renderPos(<Menu />, { me: KYAW_ZIN_ME, locale: 'my' });
    expect(screen.getByRole('link', { name: 'စာရင်းစစ် မှတ်တမ်း' })).toBeTruthy();
  });
});
