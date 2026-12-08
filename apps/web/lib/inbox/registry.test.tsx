// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { INBOX_PEOPLE, registerTestTabs } from '../../test/inbox-fixtures';
import { renderPos } from '../../test/pos-render';
import { useInboxTotal } from './counts';
import { allInboxTabs, registerInboxTab, resetInboxTabs, useInboxTabs } from './registry';

// add-notifications-inbox task 2.1 — the registry of the approvals inbox (spec "The approvals inbox is a
// shell where each change registers its tab" · AD-NTF-04 · AD-NTF-05 · NT-1 · NT-2 · NT-7 · design D12):
// tabs ordered by `order`, `visible(can)` per user, a duplicate `key` throws, the total sums the visible
// tabs' counts, a loading count is 0, and 100 reads `99+` (the shared count badge).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => resetInboxTabs());
afterEach(() => {
  cleanup();
  resetInboxTabs();
});

function Probe() {
  const keys = useInboxTabs().map((tab) => tab.key);
  const total = useInboxTotal();
  const text = `${keys.join(',')}|${total}`;
  return <output data-testid="probe">{text}</output>;
}
const probeOf = (me: MeResponse) => {
  const { unmount } = renderPos(<Probe />, { me });
  const text = screen.getByTestId('probe').textContent;
  unmount();
  return text;
};

describe('add-notifications-inbox · inbox registry', () => {
  it('no registered tab — no user sees any', () => {
    expect(allInboxTabs()).toStrictEqual([]);
    expect(probeOf(INBOX_PEOPLE.hnin)).toBe('|0');
  });

  it('Scenario: Two tabs for Ma Hnin — ordered by `order`, total 3 (2 + 1)', () => {
    registerTestTabs();
    expect(allInboxTabs().map((tab) => tab.key)).toStrictEqual(['discount', 'leave']);
    expect(probeOf(INBOX_PEOPLE.hnin)).toBe('discount,leave|3');
  });

  it('Scenario: A tab the user may not see — Ko Htet sees Leave only, total 2', () => {
    registerTestTabs();
    expect(probeOf(INBOX_PEOPLE.htet)).toBe('leave|2');
  });

  it('Ko Aung (no approval code) sees no tab and the total is 0', () => {
    registerTestTabs();
    expect(probeOf(INBOX_PEOPLE.aung)).toBe('|0');
  });

  it('a duplicate key throws and the first tab stays', () => {
    registerTestTabs();
    const [first] = allInboxTabs();
    expect(() => registerInboxTab({ ...first!, order: 99 })).toThrow(/already registered/);
    expect(allInboxTabs()).toHaveLength(2);
  });

  it('Scenario: a count that is still loading counts as 0', () => {
    registerTestTabs({ leave: () => undefined, discount: () => 1 });
    expect(probeOf(INBOX_PEOPLE.hnin)).toBe('discount,leave|1');
  });

  it('the total is the plain sum of the visible tabs (100 = 60 + 40)', () => {
    registerTestTabs({ discount: () => 60, leave: () => 40 });
    expect(probeOf(INBOX_PEOPLE.hnin)).toBe('discount,leave|100');
  });
});

// The provider is the only place a tab's hook runs: a user without the code never mounts it.
describe('InboxCountsProvider', () => {
  it('does not run the count hook of a tab the user cannot see', () => {
    let called = 0;
    registerTestTabs({
      discount: () => {
        called += 1;
        return 1;
      },
    });
    renderPos(<Probe />, { me: INBOX_PEOPLE.htet });
    expect(called).toBe(0);
  });
});
