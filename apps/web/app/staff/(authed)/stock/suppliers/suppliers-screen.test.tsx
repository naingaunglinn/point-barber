// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SupplierStatus } from '@point/shared';
import { toast } from '@point/ui';

import { CATALOGUE_IDS, PEOPLE, supplierOf } from '../../../../../test/catalogue-fixtures';
import { renderPos } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';
import { stockFetch } from '../../../../../test/stock-fixtures';

// add-product-catalogue task 8.1 — spec "The suppliers screen" (AD-NAV-02 · AD-NAV-06 · AD-LIST-01 / 02 / 05 ·
// AD-FORM-01 / 02 / 04 / 08 · AD-CONF-02 · AD-PERM-02 · design D11): the list with its search and filters, the
// supplier drawer at `?drawer=supplier:<id>`, Add, `already_exists` under the name, Archive and Restore, and
// the read-only list of Ma Hnin.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/suppliers',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const { SuppliersScreen } = await import('./suppliers-screen');

const SHWE = supplierOf('SHWE_HLA');
const GOLDEN = supplierOf('GOLDEN_COMB');
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/stock/suppliers');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = (...items: (typeof SHWE)[]) => ({ items, next_cursor: null, total: items.length });
const route = (items = [SHWE], extra: Parameters<typeof stockFetch>[1] = {}) =>
  stockFetch(fetchMock, {
    'GET /suppliers': () => json(200, page(...items)),
    [`GET /suppliers/${CATALOGUE_IDS.SHWE_HLA}`]: () => json(200, SHWE),
    ...extra,
  });
const lastList = () =>
  new URL(
    fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.startsWith('/api/v1/suppliers?'))
      .at(-1) ?? 'http://x/none',
    'http://x',
  );
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === `/api/v1${path}` && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body ?? 'null')) as unknown);
};
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const ready = () => screen.findByTestId(`supplier-row-${CATALOGUE_IDS.SHWE_HLA}`);
const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });

describe('Stock › Suppliers — the list', () => {
  it('lists name, phone and no badge for an ACTIVE supplier; an INACTIVE and an archived one have the muted badge', async () => {
    route([
      SHWE,
      supplierOf('GOLDEN_COMB', { status: SupplierStatus.INACTIVE }),
      {
        ...SHWE,
        id: '0199a3f2-0000-7000-8013-000000000003',
        name: 'Old Trader',
        archived_at: '2026-10-02T09:00:00.000+06:30',
      },
    ]);
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    const row = screen
      .getByTestId(`supplier-row-${CATALOGUE_IDS.SHWE_HLA}`)
      .closest('tr') as HTMLElement;
    expect(within(row).getByText('09 450 000 222')).toBeTruthy();
    expect(row.querySelector('[data-slot="status-badge"]')).toBeNull();
    expect(
      within(
        screen
          .getByTestId(`supplier-row-${CATALOGUE_IDS.GOLDEN_COMB}`)
          .closest('tr') as HTMLElement,
      ).getByText('Inactive'),
    ).toBeTruthy();
    expect(screen.getByText('Archived')).toBeTruthy();
    expect(screen.getByTestId('supplier-new').textContent).toBe('Add supplier');
  });

  it('the search "Name or phone", the status chips and Show archived go to the request and the address', async () => {
    route();
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    expect(lastList().searchParams.getAll('status')).toStrictEqual(['1', '0']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Name or phone' }), {
      target: { value: 'shwe' },
    });
    fireEvent.click(screen.getByTestId('suppliers-archived'));
    await waitFor(() => {
      expect(lastList().searchParams.get('q')).toBe('shwe');
      expect(lastList().searchParams.get('include_archived')).toBe('true');
    });
    expect(window.location.search).toContain('q=shwe');
    expect(window.location.search).toContain('include_archived=true');
  });

  it('Scenario: the Manager’s read-only list — no Add supplier; the drawer shows the values without Save, Archive or Restore', async () => {
    route();
    renderPos(<SuppliersScreen />, { me: PEOPLE.hnin });
    await ready();
    expect(screen.queryByTestId('supplier-new')).toBeNull();
    fireEvent.click(screen.getByTestId(`supplier-row-${CATALOGUE_IDS.SHWE_HLA}`));
    await screen.findByTestId('supplier-form');
    expect((screen.getByTestId('supplier-name') as HTMLInputElement).value).toBe(
      'Shwe Hla Trading',
    );
    expect((screen.getByTestId('supplier-name') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByTestId('supplier-save')).toBeNull();
    expect(screen.queryByTestId('supplier-archive')).toBeNull();
    expect(screen.queryByTestId('supplier-field-status')).toBeNull();
  });

  it('the barber gets the forbidden page and no request', () => {
    renderPos(<SuppliersScreen />, { me: PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed load shows the error with Retry; an empty list says so', async () => {
    route([], { 'GET /suppliers': () => json(500, problem(500, 'internal_error')) });
    const { unmount } = renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    unmount();
    route([]);
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    expect(await screen.findByText('No suppliers yet.')).toBeTruthy();
  });
});

describe('Stock › Suppliers — the drawer', () => {
  it('Scenario: Add a supplier — the body, the toast, the drawer closes and the list is loaded again', async () => {
    const saved = vi.spyOn(toast, 'success');
    route([SHWE], { 'POST /suppliers': () => json(201, GOLDEN) });
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('supplier-new'));
    await screen.findByTestId('supplier-form');
    expect(window.location.search).toContain('drawer=supplier:new');
    type('supplier-name', 'Golden Comb Supplies');
    type('supplier-phone', '09 450 000 333');
    expect(screen.queryByTestId('supplier-field-status')).toBeNull();
    fireEvent.click(screen.getByTestId('supplier-save'));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Supplier saved'));
    expect(sent('POST', '/suppliers')).toStrictEqual({
      name: 'Golden Comb Supplies',
      phone: '09 450 000 333',
    });
    await waitFor(() => expect(screen.queryByTestId('supplier-form')).toBeNull());
  });

  it('Scenario: the name is taken — the form stays open with the message under the name', async () => {
    route([SHWE], { 'POST /suppliers': () => json(409, problem(409, 'already_exists')) });
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('supplier-new'));
    await screen.findByTestId('supplier-form');
    type('supplier-name', 'Shwe Hla Trading');
    fireEvent.click(screen.getByTestId('supplier-save'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('supplier-field-name')).getByText(
          'A supplier with this name already exists.',
        ),
      ).toBeTruthy(),
    );
    expect(screen.getByTestId('supplier-form')).toBeTruthy();
  });

  it('asks for the name before sending', async () => {
    route();
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('supplier-new'));
    await screen.findByTestId('supplier-form');
    fireEvent.click(screen.getByTestId('supplier-save'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('supplier-field-name')).getByText('This field is required.'),
      ).toBeTruthy(),
    );
    expect(sent('POST', '/suppliers')).toBeUndefined();
  });

  it('the address opens the drawer on load; Save sends the changed members and the loaded updated_at', async () => {
    window.history.replaceState(
      null,
      '',
      `/stock/suppliers?drawer=supplier:${CATALOGUE_IDS.SHWE_HLA}`,
    );
    route([SHWE], { [`PATCH /suppliers/${CATALOGUE_IDS.SHWE_HLA}`]: () => json(200, SHWE) });
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('supplier-form');
    expect((screen.getByTestId('supplier-name') as HTMLInputElement).value).toBe(
      'Shwe Hla Trading',
    );
    expect((screen.getByTestId('supplier-address') as HTMLTextAreaElement).value).toBe(
      'No. 5, Supply Road, Yangon',
    );
    type('supplier-phone', '');
    fireEvent.click(screen.getByTestId('supplier-save'));
    await waitFor(() =>
      expect(sent('PATCH', `/suppliers/${CATALOGUE_IDS.SHWE_HLA}`)).toStrictEqual({
        phone: null,
        expected_updated_at: SHWE.updated_at,
      }),
    );
  });

  it('a stale save shows the conflict banner and keeps the typed values; Reload loads the supplier again', async () => {
    let stored = SHWE;
    route([SHWE], {
      [`GET /suppliers/${CATALOGUE_IDS.SHWE_HLA}`]: () => json(200, stored),
      [`PATCH /suppliers/${CATALOGUE_IDS.SHWE_HLA}`]: () => {
        stored = supplierOf('SHWE_HLA', {
          phone: '09 111',
          updated_at: '2026-10-02T09:00:00.000+06:30',
        });
        return json(409, problem(409, 'conflict'));
      },
    });
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId(`supplier-row-${CATALOGUE_IDS.SHWE_HLA}`));
    await screen.findByTestId('supplier-form');
    type('supplier-notes', 'Pays in cash');
    fireEvent.click(screen.getByTestId('supplier-save'));
    const banner = await screen.findByTestId('supplier-conflict-banner');
    expect((screen.getByTestId('supplier-notes') as HTMLTextAreaElement).value).toBe(
      'Pays in cash',
    );
    fireEvent.click(within(banner).getByTestId('supplier-reload'));
    await waitFor(() =>
      expect((screen.getByTestId('supplier-phone') as HTMLInputElement).value).toBe('09 111'),
    );
    expect(screen.queryByTestId('supplier-conflict-banner')).toBeNull();
  });

  it('closing the drawer with edits asks "Discard changes?"', async () => {
    route();
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('supplier-new'));
    await screen.findByTestId('supplier-form');
    type('supplier-name', 'x');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByTestId('supplier-form')).toBeTruthy();
  });

  it('Archive asks in a confirm dialog, then toasts and closes; an archived supplier offers Restore', async () => {
    const toasts = vi.spyOn(toast, 'success');
    const archived = supplierOf('SHWE_HLA', {
      archived_at: '2026-10-03T09:00:00.000+06:30',
      updated_at: '2026-10-03T09:00:00.000+06:30',
    });
    route([SHWE], {
      [`POST /suppliers/${CATALOGUE_IDS.SHWE_HLA}/archive`]: () => json(200, archived),
      [`POST /suppliers/${CATALOGUE_IDS.SHWE_HLA}/restore`]: () => json(200, SHWE),
    });
    renderPos(<SuppliersScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId(`supplier-row-${CATALOGUE_IDS.SHWE_HLA}`));
    await screen.findByTestId('supplier-form');
    fireEvent.click(screen.getByTestId('supplier-archive'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive supplier' });
    expect(dialog.textContent).toContain('Archive “Shwe Hla Trading”?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(toasts).toHaveBeenCalledWith('Supplier archived'));
    await waitFor(() => expect(screen.queryByTestId('supplier-form')).toBeNull());
    // An archived supplier: values as text and Restore.
    route([archived], {
      [`GET /suppliers/${CATALOGUE_IDS.SHWE_HLA}`]: () => json(200, archived),
      [`POST /suppliers/${CATALOGUE_IDS.SHWE_HLA}/restore`]: () => json(200, SHWE),
    });
    fireEvent.click(screen.getByTestId('suppliers-archived'));
    fireEvent.click(await screen.findByTestId(`supplier-row-${CATALOGUE_IDS.SHWE_HLA}`));
    await screen.findByTestId('supplier-form');
    expect(screen.queryByTestId('supplier-save')).toBeNull();
    fireEvent.click(screen.getByTestId('supplier-restore'));
    await waitFor(() => expect(toasts).toHaveBeenCalledWith('Supplier restored'));
    await flush();
  });
});
