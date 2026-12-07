// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AdjustmentReason, REFUND_DAMAGED_REASON_ID } from '@point/shared';

import {
  ADJUSTMENT_REASON_PEOPLE,
  ADJUSTMENT_REASONS,
} from '../../../../../test/adjustment-reason-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';

// add-product-lines task 7.6 — spec "The adjustment reasons screen" (AD-SET-04 · AD-PERM-02 · design D14): the reason
// whose `used_by_setting` is set shows a lock icon whose accessible name and tooltip say it is used for damaged
// refunds, and offers Rename but no Disable; the lock follows the setting (another reason chosen → the lock moves).
// A read-only user sees the lock and no control.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/stock-adjustment-reasons',
  useSearchParams: () => new URLSearchParams(),
}));
const { AdjustmentReasonsScreen } = await import('./adjustment-reasons-screen');

const LIST = '/api/v1/stock-adjustment-reasons?status=0&status=1';
const KEY = 'stock.refund_damaged_reason_id';
const NOTE_EN = "Used for damaged refunds — it can't be disabled while chosen in Settings.";
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const { lost, entryError } = ADJUSTMENT_REASONS;
// The base-seed reason of the write-off setting, chosen by default (P6-RULE-07).
const returned: AdjustmentReason = {
  ...ADJUSTMENT_REASONS.damaged,
  id: REFUND_DAMAGED_REASON_ID,
  name_mm: 'ပျက်စီး — customer ပြန်ပေး',
  name_en: 'Damaged — customer return',
  sort_order: 1,
  used_by_setting: KEY,
};
const FOUR = [returned, { ...lost, sort_order: 2 }, ADJUSTMENT_REASONS.damaged, entryError];

const open = (
  items: readonly AdjustmentReason[],
  me = ADJUSTMENT_REASON_PEOPLE.kyawZin,
  locale: 'en' | 'my' = 'en',
) => {
  routeFetch(fetchMock, { [`GET ${LIST}`]: json(200, { items }) });
  return renderPos(<AdjustmentReasonsScreen />, { me, locale });
};
const itemOf = (reason: AdjustmentReason) =>
  screen.getByTestId(`adjustment-reason-row-${reason.id}`).closest('li') as HTMLElement;
const ready = () => screen.findByTestId(`adjustment-reason-row-${returned.id}`);

describe('The locked reason (task 7.6)', () => {
  it('Scenario: The locked reason — the lock icon with its name and tooltip, Rename and no Disable', async () => {
    open(FOUR);
    await ready();
    const row = within(itemOf(returned));
    const lock = row.getByTestId(`adjustment-reason-lock-${returned.id}`);
    expect(lock.getAttribute('role')).toBe('img');
    expect(lock.getAttribute('aria-label')).toBe(NOTE_EN);
    expect(lock.getAttribute('title')).toBe(NOTE_EN);
    expect(row.getByRole('button', { name: 'Rename' })).toBeTruthy();
    expect(row.queryByRole('button', { name: 'Disable' })).toBeNull();
    expect(row.queryByTestId(`adjustment-reason-toggle-${returned.id}`)).toBeNull();
  });

  it('every other reason keeps Rename and Disable and has no lock; the lock appears once', async () => {
    open(FOUR);
    await ready();
    for (const reason of FOUR.filter((one) => one.id !== returned.id)) {
      const row = within(itemOf(reason));
      expect(row.getByRole('button', { name: 'Rename' })).toBeTruthy();
      expect(row.getByRole('button', { name: 'Disable' })).toBeTruthy();
      expect(row.queryByRole('img')).toBeNull();
    }
    expect(screen.getAllByTestId(/^adjustment-reason-lock-/)).toHaveLength(1);
  });

  it('Scenario: the lock follows the setting — Entry error chosen, Entry error is locked and the old one is free', async () => {
    open([
      { ...returned, used_by_setting: null },
      { ...lost, sort_order: 2 },
      { ...entryError, used_by_setting: KEY },
    ]);
    await ready();
    expect(
      within(itemOf(entryError)).getByTestId(`adjustment-reason-lock-${entryError.id}`),
    ).toBeTruthy();
    expect(within(itemOf(entryError)).queryByRole('button', { name: 'Disable' })).toBeNull();
    expect(within(itemOf(returned)).queryByRole('img')).toBeNull();
    expect(within(itemOf(returned)).getByRole('button', { name: 'Disable' })).toBeTruthy();
  });

  it('says it in Myanmar, with the same note as the tooltip', async () => {
    open(FOUR, ADJUSTMENT_REASON_PEOPLE.kyawZin, 'my');
    await ready();
    const lock = screen.getByTestId(`adjustment-reason-lock-${returned.id}`);
    expect(lock.getAttribute('aria-label')).toBe(lock.getAttribute('title'));
    expect(lock.getAttribute('aria-label')).toContain('Settings');
    expect(lock.getAttribute('aria-label')).not.toBe(NOTE_EN);
  });

  it('a read-only user sees the lock and no control at all', async () => {
    open(FOUR, ADJUSTMENT_REASON_PEOPLE.viewer);
    await ready();
    expect(screen.getByTestId(`adjustment-reason-lock-${returned.id}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
  });
});
