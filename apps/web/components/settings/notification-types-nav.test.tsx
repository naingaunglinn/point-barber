// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { TYPE_PEOPLE } from '../../test/notification-type-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-notifications-inbox task 9.3 — "Settings › Notification types is shown only to holders of a notification
// code" (AD-NAV-02 · AD-PERM-02 · AD-PERM-03 · AD-STATE-04 · design D12): the rail's Settings module and the More
// screen's Settings list carry it for U Kyaw Zin and for Ma Hnin with the "Types viewer" role, not for Ko Aung.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function RailProbe() {
  const settings = useStaffRail().nav.find((module) => module.key === 'settings');
  return (
    <output data-testid="rail">
      {JSON.stringify(settings?.items?.map((item) => [item.key, item.label, item.href]) ?? [])}
    </output>
  );
}
const settingsOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const items = JSON.parse(screen.getByTestId('rail').textContent) as string[][];
  unmount();
  return items;
};

describe('add-notifications-inbox · Settings › Notification types is shown only to holders of a notification code', () => {
  it('Scenario: The admin and the Types viewer see the menu entry — rail and More', () => {
    for (const me of [TYPE_PEOPLE.kyawZin, TYPE_PEOPLE.viewer]) {
      expect(settingsOf(me)).toContainEqual([
        'notificationTypes',
        'Notification types',
        '/settings/notification-types',
      ]);
      const { unmount } = renderPos(<MoreScreen />, { me });
      expect(screen.getByTestId('more-settings-notificationTypes').textContent).toBe(
        'Notification types',
      );
      unmount();
    }
  });

  it('Scenario: Ko Aung has no menu item', () => {
    renderPos(<MoreScreen />, { me: TYPE_PEOPLE.aung });
    expect(screen.queryByTestId('more-settings-notificationTypes')).toBeNull();
    expect(settingsOf(TYPE_PEOPLE.aung).map(([key]) => key)).not.toContain('notificationTypes');
  });
});
