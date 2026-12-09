// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ADMIN_ROWS,
  AUDIT_IDS,
  AUNG_ME,
  HNIN_ME,
  HNIN_ROWS,
  KYAW_ZIN_ME,
  R1,
  R1_EVENT,
  R2,
  R3,
  R5,
  R6,
  R6T,
  auditFetch,
  page,
  rowOf,
} from '../../../../../test/audit-fixtures';
import { renderPos } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-audit-log-screen task 4.2 — spec "Settings › Audit log lists the rows with the filters of AD-AUD-01"
// (AD-AUD-01 · AD-NAV-02 · AD-PERM-02 · AD-LIST-05 · AD-LAY-03 · design D8): the rows with time, actor, action,
// entity, branch and device; the filters entity, actor, branch, dates (opening on the last 7 days) and source,
// in the request and in the address; 25 at a time with *Load more*; cards below 768 px with the filters behind
// a *Filters* button; the empty state; the 403 page without the code.
let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/audit-log',
  useSearchParams: () => search,
}));
const { AuditLogScreen } = await import('./audit-log-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  window.history.replaceState(null, '', '/settings/audit-log');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const listCalls = (calls: ReturnType<typeof auditFetch>) =>
  calls.filter((call) => call.url.pathname.endsWith('/audit-events'));
const lastList = (calls: ReturnType<typeof auditFetch>) => listCalls(calls).at(-1)?.url;

function routes(items: readonly (typeof R1)[] = HNIN_ROWS, cursor: string | null = null) {
  return auditFetch(fetchMock, {
    'GET /audit-events': () => page(items, cursor),
    [`GET /audit-events/${AUDIT_IDS.R1}`]: () => json(200, R1_EVENT),
  });
}

describe('Audit log — the rows', () => {
  it('Scenario: Ma Hnin opens the log — her five rows with their times, the last 7 days asked for', async () => {
    const calls = routes();
    renderPos(<AuditLogScreen />, { me: HNIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6T}`);
    const table = screen.getByRole('table');
    for (const row of HNIN_ROWS)
      expect(within(table).getByTestId(`audit-row-${row.id}`)).toBeTruthy();
    expect(screen.getByTestId(`audit-row-${AUDIT_IDS.R6}`).textContent).toContain('10:42 AM');
    expect(screen.getByTestId(`audit-row-${AUDIT_IDS.R1}`).textContent).toContain('9:10 AM');
    expect(screen.queryByTestId(`audit-row-${AUDIT_IDS.R2}`)).toBeNull();
    // Today is 05/Oct/2026 (the fixture clock): today − 6 … today, 25 a page, no other filter.
    const url = lastList(calls);
    expect(url?.searchParams.get('from')).toBe('2026-09-29');
    expect(url?.searchParams.get('to')).toBe('2026-10-05');
    expect(url?.searchParams.get('limit')).toBe('25');
    expect(url?.searchParams.has('branch_id')).toBe(false);
    expect(document.title).toBe('Audit log');
  });

  it('a row names the actor, the action as its code, the entity, the branch and the device', async () => {
    routes();
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R1}`);
    const row = screen.getByTestId(`audit-row-${AUDIT_IDS.R1}`).closest('tr');
    expect(row).not.toBeNull();
    const cells = within(row as HTMLElement);
    expect(cells.getByText('U Kyaw Zin')).toBeTruthy();
    const action = cells.getByText('branch.update');
    expect(action.tagName).toBe('CODE');
    expect(cells.getByText('Branch')).toBeTruthy();
    expect(cells.getByText('Point 3.0')).toBeTruthy();
    expect(cells.getByText('Windows · Chrome')).toBeTruthy();
    // A trigger row has no actor and no device: the System, and a dash.
    const trigger = within(
      screen.getByTestId(`audit-row-${AUDIT_IDS.R6T}`).closest('tr') as HTMLElement,
    );
    expect(trigger.getByText('System')).toBeTruthy();
    expect(trigger.getByText('UPDATE')).toBeTruthy();
  });

  it('a table the files do not name shows its name', async () => {
    routes([rowOf({ id: AUDIT_IDS.R2, entity_type: 'legacy_things', link_path: null })]);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    expect(screen.getByText('legacy_things')).toBeTruthy();
  });

  it('there is no control that edits or deletes', async () => {
    routes();
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R1}`);
    expect(screen.queryByRole('button', { name: /delete|edit|archive/i })).toBeNull();
  });

  it('Scenario: nothing matches — the empty state audit.empty', async () => {
    routes([]);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    expect(await screen.findByText('Nothing was recorded for these filters.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('audit-load-more')).toBeNull();
  });

  it('a refusal of the list shows the problem with a retry', async () => {
    auditFetch(fetchMock, {
      'GET /audit-events': () => json(500, problem(500, 'internal_error')),
    });
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('a range of more than 366 days says so', async () => {
    auditFetch(fetchMock, {
      'GET /audit-events': () =>
        json(422, problem(422, 'range_too_long', { context: { max_days: 366 } })),
    });
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    expect(await screen.findByText('Choose at most 366 days.')).toBeTruthy();
  });
});

describe('Audit log — Load more', () => {
  it('25 rows a page: Load more reads the next page with its cursor and keeps the first', async () => {
    const calls = auditFetch(fetchMock, {
      'GET /audit-events': (url) =>
        url.searchParams.get('cursor') === 'next-1' ? page([R1], null) : page([R6T, R6], 'next-1'),
    });
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    expect(screen.queryByTestId(`audit-row-${AUDIT_IDS.R1}`)).toBeNull();
    fireEvent.click(screen.getByTestId('audit-load-more'));
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R1}`);
    expect(screen.getByTestId(`audit-row-${AUDIT_IDS.R6}`)).toBeTruthy();
    expect(lastList(calls)?.searchParams.get('cursor')).toBe('next-1');
    expect(screen.queryByTestId('audit-load-more')).toBeNull();
  });

  it('the last page has no Load more', async () => {
    routes(HNIN_ROWS, null);
    renderPos(<AuditLogScreen />, { me: HNIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    expect(screen.queryByTestId('audit-load-more')).toBeNull();
  });
});

describe('Audit log — the filters', () => {
  it('Scenario: Ma Hnin — the branch filter offers Point 3.0 only and no All branches', async () => {
    routes();
    renderPos(<AuditLogScreen />, { me: HNIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    const group = screen.getByRole('group', { name: 'Branch' });
    expect(within(group).getByTestId(`audit-filter-branch-${AUDIT_IDS.B3}`)).toBeTruthy();
    expect(within(group).queryByTestId(`audit-filter-branch-${AUDIT_IDS.B1}`)).toBeNull();
    expect(within(group).queryByText('All branches')).toBeNull();
  });

  it('a branch-scope holder is offered only the branches audit.view reaches', async () => {
    routes();
    renderPos(<AuditLogScreen />, {
      me: { ...HNIN_ME, branches_in_scope: KYAW_ZIN_ME.branches_in_scope },
    });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    expect(screen.getByTestId(`audit-filter-branch-${AUDIT_IDS.B3}`)).toBeTruthy();
    expect(screen.queryByTestId(`audit-filter-branch-${AUDIT_IDS.B1}`)).toBeNull();
  });

  it('a company-scope holder has every branch and All branches, pressed while none is chosen', async () => {
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    const all = screen.getByTestId('audit-filter-branch-all');
    expect(all.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId(`audit-filter-branch-${AUDIT_IDS.B1}`));
    await waitFor(() =>
      expect(lastList(calls)?.searchParams.getAll('branch_id')).toEqual([AUDIT_IDS.B1]),
    );
    expect(screen.getByTestId('audit-filter-branch-all').getAttribute('aria-pressed')).toBe(
      'false',
    );
    fireEvent.click(screen.getByTestId('audit-filter-branch-all'));
    await waitFor(() => expect(lastList(calls)?.searchParams.has('branch_id')).toBe(false));
  });

  it('the entity picker offers the tables by name and asks for one', async () => {
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    const picker = screen.getByRole('combobox', { name: 'Record type' });
    expect(picker.textContent).toContain('Every type');
    fireEvent.click(picker);
    const list = await screen.findByRole('dialog');
    expect(within(list).getByRole('option', { name: 'Sale' })).toBeTruthy();
    fireEvent.click(within(list).getByRole('option', { name: 'Branch' }));
    await waitFor(() => expect(lastList(calls)?.searchParams.get('entity_type')).toBe('branches'));
  });

  it('the actor chips are the people on the rows read so far; one asks for that person', async () => {
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    const group = screen.getByRole('group', { name: 'Done by' });
    expect(within(group).getByTestId('audit-filter-actor-all').getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(within(group).getByTestId(`audit-filter-actor-${AUDIT_IDS.HNIN}`)).toBeTruthy();
    expect(within(group).getByTestId(`audit-filter-actor-${AUDIT_IDS.KYAW_ZIN}`)).toBeTruthy();
    fireEvent.click(within(group).getByTestId(`audit-filter-actor-${AUDIT_IDS.HNIN}`));
    await waitFor(() =>
      expect(lastList(calls)?.searchParams.get('actor_user_id')).toBe(AUDIT_IDS.HNIN),
    );
  });

  it('the source chips ask for the sources chosen', async () => {
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    fireEvent.click(screen.getByTestId('audit-filter-source-2'));
    fireEvent.click(screen.getByTestId('audit-filter-source-3'));
    await waitFor(() => expect(lastList(calls)?.searchParams.getAll('source')).toEqual(['2', '3']));
    expect(screen.getByTestId('audit-filter-source-2').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('audit-filter-source-2'));
    await waitFor(() => expect(lastList(calls)?.searchParams.getAll('source')).toEqual(['3']));
  });

  it('the date presets change the range: Today is today to today', async () => {
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    const group = screen.getByRole('group', { name: 'Dates' });
    expect(
      within(group).getByRole('button', { name: 'Last 7 days' }).getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(within(group).getByRole('button', { name: 'Today' }));
    await waitFor(() => {
      expect(lastList(calls)?.searchParams.get('from')).toBe('2026-10-05');
      expect(lastList(calls)?.searchParams.get('to')).toBe('2026-10-05');
    });
  });

  it('a filter change starts again from the first page', async () => {
    const calls = auditFetch(fetchMock, {
      'GET /audit-events': (url) =>
        url.searchParams.get('cursor') === 'next-1' ? page([R1]) : page([R6T, R6], 'next-1'),
    });
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    fireEvent.click(screen.getByTestId('audit-load-more'));
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R1}`);
    fireEvent.click(screen.getByTestId('audit-filter-source-1'));
    await waitFor(() => expect(lastList(calls)?.searchParams.has('cursor')).toBe(false));
    await waitFor(() => expect(screen.queryByTestId(`audit-row-${AUDIT_IDS.R1}`)).toBeNull());
  });

  it('the filters are in the address and come back from it', async () => {
    search = new URLSearchParams(
      `entity=branches&by=${AUDIT_IDS.KYAW_ZIN}&branch=${AUDIT_IDS.B3}&source=1&from=2026-10-01&to=2026-10-05`,
    );
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R2}`);
    const url = lastList(calls);
    expect(url?.searchParams.get('entity_type')).toBe('branches');
    expect(url?.searchParams.get('actor_user_id')).toBe(AUDIT_IDS.KYAW_ZIN);
    expect(url?.searchParams.getAll('branch_id')).toEqual([AUDIT_IDS.B3]);
    expect(url?.searchParams.getAll('source')).toEqual(['1']);
    expect(url?.searchParams.get('from')).toBe('2026-10-01');
    fireEvent.click(screen.getByTestId('audit-filter-source-3'));
    await waitFor(() => expect(window.location.search).toContain('source=3'));
    expect(window.location.search).toContain('entity=branches');
    expect(window.location.search).toContain('from=2026-10-01');
  });
});

describe('Audit log — the drawer', () => {
  it('a row opens its detail in a drawer addressed as ?drawer=audit:<id>', async () => {
    routes();
    renderPos(<AuditLogScreen />, { me: HNIN_ME });
    const cell = await screen.findByTestId(`audit-row-${AUDIT_IDS.R1}`);
    fireEvent.click(cell);
    await screen.findByTestId('audit-drawer');
    expect(window.location.search).toContain(`drawer=audit:${AUDIT_IDS.R1}`);
  });

  it('the address opens the drawer on load, also for a row not on the page', async () => {
    search = new URLSearchParams(`drawer=audit:${AUDIT_IDS.R1}`);
    routes([R6]);
    renderPos(<AuditLogScreen />, { me: HNIN_ME });
    await screen.findByTestId('audit-drawer');
    expect(await screen.findByTestId('audit-change-phone')).toBeTruthy();
  });

  it('Enter on a focused row opens it (the keyboard)', async () => {
    routes();
    renderPos(<AuditLogScreen />, { me: HNIN_ME });
    const row = (await screen.findByTestId(`audit-row-${AUDIT_IDS.R1}`)).closest(
      'tr',
    ) as HTMLElement;
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });
    await screen.findByTestId('audit-drawer');
  });
});

describe('Audit log — below 768 px', () => {
  beforeEach(() => mockViewport(360));

  it('Scenario: Phone cards — each row is a card; the filters open from a Filters button', async () => {
    routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    expect(screen.queryByRole('table')).toBeNull();
    const card = screen.getByTestId(`audit-row-${AUDIT_IDS.R6}`).closest('li') as HTMLElement;
    expect(card.textContent).toContain('Ko Aung');
    expect(card.textContent).toContain('sale.finish');
    expect(card.textContent).toContain('Sale');
    expect(card.textContent).toContain('Point 3.0');
    // The filters are behind the button until it is pressed.
    expect(screen.queryByTestId('audit-filter-source-1')).toBeNull();
    fireEvent.click(screen.getByTestId('audit-filters-open'));
    await screen.findByTestId('audit-filter-source-1');
    expect(screen.getByRole('combobox', { name: 'Record type' })).toBeTruthy();
  });

  it('a filter chosen in the sheet asks for it', async () => {
    const calls = routes(ADMIN_ROWS);
    renderPos(<AuditLogScreen />, { me: KYAW_ZIN_ME });
    await screen.findByTestId(`audit-row-${AUDIT_IDS.R6}`);
    fireEvent.click(screen.getByTestId('audit-filters-open'));
    fireEvent.click(await screen.findByTestId('audit-filter-source-2'));
    await waitFor(() => expect(lastList(calls)?.searchParams.getAll('source')).toEqual(['2']));
  });
});

describe('Audit log — without the code', () => {
  it('Scenario: Ko Aung types the address — the 403 page, no request', async () => {
    const calls = routes();
    renderPos(<AuditLogScreen />, { me: AUNG_ME });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(screen.queryByText('audit.view')).toBeNull();
    expect(listCalls(calls)).toHaveLength(0);
  });
});

// Keep the fixtures the file does not use today named, so a later test of this file reaches them.
void [R2, R3, R5];
