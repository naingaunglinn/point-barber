// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MeResponse, SETTINGS, type SettingKey, type SettingView } from '@point/shared';

import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { kyawZinMe, listOf } from '../../../../../test/settings-fixtures';
import { kyawZin } from '../../../../../test/website-fixtures';

// add-website-management task 7.6 · change-home-page-design task 1.2 — spec "The thirteen `site.*` keys are settings written only through the
// website" · scenario "The Website group is read-only on Additional settings" (AD-SET-01 · AD-PERM-02 ·
// D-PLT-16): thirteen rows without an edit control, and the link *Edit in Website › Site content* to
// `/website/content` for a user who may open it.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/settings/additional',
  useSearchParams: () => new URLSearchParams(),
}));
const { AdditionalSettingsScreen } = await import('./additional-settings-screen');

const SITE_KEYS = SETTINGS.map((entry) => entry.key).filter((key) => key.startsWith('site.'));
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function open(me: MeResponse, items: Partial<Record<SettingKey, Partial<SettingView>>> = {}) {
  routeFetch(fetchMock, {
    'GET /api/v1/settings': json(200, listOf({ only: SITE_KEYS as SettingKey[], items })),
  });
  return renderPos(<AdditionalSettingsScreen />, { me });
}

describe('the Website group of Additional settings', () => {
  it('Scenario: thirteen keys, none with an edit control, and the link to Site content', async () => {
    open({ ...kyawZinMe(), grants: [...kyawZinMe().grants, ...kyawZin().grants] });
    const group = await screen.findByTestId('settings-group-website');
    expect(SITE_KEYS).toHaveLength(13);
    for (const key of SITE_KEYS) {
      const row = within(group).getByTestId(`setting-${key}-row`);
      expect(row.getAttribute('data-editable')).toBe('false');
      expect(within(row).queryByRole('textbox')).toBeNull();
      expect(within(row).queryByRole('switch')).toBeNull();
    }
    const link = within(group).getByTestId('settings-site-edit-link');
    expect(link.getAttribute('href')).toBe('/website/content');
    expect(link.textContent).toBe('Edit in Website › Site content');
  });

  it('Scenario: without a website code the link is not shown', async () => {
    open(kyawZinMe());
    const group = await screen.findByTestId('settings-group-website');
    expect(within(group).queryByTestId('settings-site-edit-link')).toBeNull();
    expect(within(group).getByTestId('setting-site.show_prices-row')).toBeTruthy();
  });

  it('the announcement and the switches read as their values, not as an object or an id', async () => {
    open(
      { ...kyawZinMe(), grants: [...kyawZinMe().grants, ...kyawZin().grants] },
      {
        'site.announcement': {
          effective: {
            text_mm: 'ဒီနေ့ ပိတ်မယ်',
            text_en: 'Closing today',
            start_date: '2026-10-05',
            end_date: '2026-10-05',
          },
        },
        'site.show_prices': { effective: true },
      },
    );
    await screen.findByTestId('settings-group-website');
    expect(screen.getByTestId('setting-site.announcement-value').textContent).toBe('Closing today');
    expect(screen.getByTestId('setting-site.show_prices-value').textContent).toBe('On');
    expect(screen.getByTestId('setting-site.show_barbers-value').textContent).toBe('Off');
  });
});
