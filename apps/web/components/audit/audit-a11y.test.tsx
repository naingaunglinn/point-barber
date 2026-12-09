// @vitest-environment jsdom
import axe from 'axe-core';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ADMIN_ROWS,
  AUDIT_IDS,
  KYAW_ZIN_ME,
  R6_EVENT,
  auditFetch,
  page,
} from '../../test/audit-fixtures';
import { renderPos } from '../../test/pos-render';
import { json } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-audit-log-screen task 4.4 — axe on the screen and on the drawer at 360 × 800 and 1280 × 800, and the
// keyboard (AD-A11Y-01 · AD-A11Y-04): every filter is a native button or select in reading order, a row opens
// with Enter, the focus moves into the drawer, Escape closes it and the focus goes back to the row.
// jsdom has no layout, so axe runs here without the rules that need one (colour contrast, target size, region);
// the real-browser run of the same two views belongs to the e2e of part B2 (task 7.1).
let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/audit-log',
  useSearchParams: () => search,
}));
const { AuditLogScreen } =
  await import('../../app/staff/(authed)/settings/audit-log/audit-log-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  window.history.replaceState(null, '', '/settings/audit-log');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  auditFetch(fetchMock, {
    'GET /audit-events': () => page(ADMIN_ROWS, 'next-1'),
    [`GET /audit-events/${AUDIT_IDS.R6}`]: () => json(200, R6_EVENT),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function violations(): Promise<string[]> {
  const result = await axe.run(document.body, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    rules: {
      'color-contrast': { enabled: false },
      'target-size': { enabled: false },
      region: { enabled: false },
    },
  });
  return result.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`,
  );
}

it('the check sees a violation when there is one (a role=img without a name)', async () => {
  const { render } = await import('@testing-library/react');
  render(<div role="img" />);
  expect((await violations()).join()).toContain('role-img-alt');
});

describe.each([360, 1280])('at %i × 800', (width) => {
  beforeEach(() => mockViewport(width));

  it('the screen has no axe violation', async () => {
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    if (width < 768) fireEvent.click(screen.getByTestId('audit-filters-open'));
    expect(await violations()).toStrictEqual([]);
  });

  it('the drawer has no axe violation', async () => {
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    fireEvent.click(await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`));
    await screen.findByTestId(`audit-related-${AUDIT_IDS.R6T}`);
    expect(await violations()).toStrictEqual([]);
  });
});

describe('the keyboard', () => {
  beforeEach(() => mockViewport(1280));

  it('the filters are native controls in reading order: dates, record type, branch, source', async () => {
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    const filters = screen.getByTestId('audit-filters');
    const controls = [...filters.querySelectorAll<HTMLElement>('button, select, input')];
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls) expect(control.tabIndex).toBeGreaterThanOrEqual(0);
    const order = (testId: string) => controls.indexOf(screen.getByTestId(testId));
    expect(order('audit-filter-entity')).toBeGreaterThan(
      controls.findIndex((control) => control.textContent === 'Today'),
    );
    expect(order('audit-filter-branch-all')).toBeGreaterThan(order('audit-filter-entity'));
    expect(order('audit-filter-source-1')).toBeGreaterThan(order('audit-filter-branch-all'));
  });

  it('a chip is pressed with Space or Enter like any button, and says so', async () => {
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    const chip = screen.getByTestId('audit-filter-source-2');
    expect(chip.tagName).toBe('BUTTON');
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    await waitFor(() =>
      expect(screen.getByTestId('audit-filter-source-2').getAttribute('aria-pressed')).toBe('true'),
    );
  });

  it('rows are reachable, Enter opens the drawer, the focus goes in; Escape closes it and the focus comes back', async () => {
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    const row = (await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`)).closest(
      'tr',
    ) as HTMLElement;
    expect(row.tabIndex).toBe(0);
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(within(dialog).getByTestId('audit-drawer')).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('Load more is a button the keyboard reaches', async () => {
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    const more = await screen.findByTestId('audit-load-more');
    expect(more.tagName).toBe('BUTTON');
    expect(more.tabIndex).toBe(0);
  });
});
