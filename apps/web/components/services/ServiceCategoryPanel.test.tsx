// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ServiceCategoryStatus } from '@point/shared';
import { toast } from '@point/ui';

import { useServiceAccess } from '../../lib/services/access';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { CATEGORY, CATEGORY_KIDS, SERVICE_PEOPLE, categoryOf } from '../../test/service-fixtures';
import { ServiceCategoryPanel } from './ServiceCategoryPanel';

// add-service-catalogue task 7.3 — spec "The service list and the category panel" (AD-SVC-01 · AD-SET-04 · P2.CAT.01 –
// 05 · AD-FORM-01 / 02 / 04 / 08 / 09 · AD-CONF-02 · AD-PERM-02 · design D11): the categories with their service
// count and status, create / rename in a dialog, Archive through a confirm dialog with `category_in_use`, and the
// keyboard reorder with one Save order.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/services',
  useSearchParams: () => new URLSearchParams(),
}));

const LIST = 'GET /api/v1/service-categories?status=0&status=1&include_counts=true';
const SERVICES = { ...CATEGORY, service_count: 3 };
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Panel() {
  return <ServiceCategoryPanel access={useServiceAccess()} />;
}
const route = (items = [SERVICES, CATEGORY_KIDS], extra: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, { [LIST]: json(200, { items }), ...extra });
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === `/api/v1${path}` && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body ?? 'null')) as unknown);
};
const ready = () => screen.findByTestId(`category-row-${CATEGORY.id}`);
const rowOf = (id: string) => screen.getByTestId(`category-row-${id}`).closest('li') as HTMLElement;

describe('the category panel', () => {
  it("Scenario: The Admin's panel — Services 3, Kids 0, every control; the list asks for the counts", async () => {
    route();
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    expect(screen.getAllByTestId(/^category-row-/).map((row) => row.textContent)).toStrictEqual([
      'Services',
      'Kids',
    ]);
    expect(screen.getByTestId(`category-count-${CATEGORY.id}`).textContent).toBe('3');
    expect(screen.getByTestId(`category-count-${CATEGORY_KIDS.id}`).textContent).toBe('0');
    expect(screen.getByTestId('category-new').textContent).toBe('Add category');
    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(2);
    expect(within(rowOf(CATEGORY.id)).getByRole('button', { name: 'Rename' })).toBeTruthy();
    expect(within(rowOf(CATEGORY.id)).getByRole('button', { name: 'Archive' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save order' })).toBeNull();
  });

  it('an INACTIVE category shows the muted badge, an ACTIVE one none', async () => {
    route([SERVICES, categoryOf({ ...CATEGORY_KIDS, status: ServiceCategoryStatus.INACTIVE })]);
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    expect(within(rowOf(CATEGORY_KIDS.id)).getByText('Inactive')).toBeTruthy();
    expect(rowOf(CATEGORY.id).querySelector('[data-slot="status-badge"]')).toBeNull();
  });

  it('is read-only for Ma Hnin (branch scope): rows and counts, no control', async () => {
    route();
    renderPos(<Panel />, { me: SERVICE_PEOPLE.hnin });
    await ready();
    expect(screen.queryByTestId('category-new')).toBeNull();
    expect(screen.queryByTestId('reorder-handle')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
    expect(screen.getByTestId(`category-count-${CATEGORY.id}`)).toBeTruthy();
  });

  it('Scenario: Reorder by keyboard — Move up on Kids, Save order sends [Kids, Services]', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    route(undefined, {
      'PUT /api/v1/service-categories/order': json(200, { items: [CATEGORY_KIDS, SERVICES] }),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(rowOf(CATEGORY_KIDS.id)).getByRole('button', { name: 'Move up' }));
    expect(screen.getAllByTestId(/^category-row-/).map((row) => row.textContent)).toStrictEqual([
      'Kids',
      'Services',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Order saved'));
    expect(sent('PUT', '/service-categories/order')).toStrictEqual({
      ids: [CATEGORY_KIDS.id, CATEGORY.id],
    });
  });

  it('Scenario: Archive refused in the panel — the message with the count 3, Services stays', async () => {
    route(undefined, {
      [`POST /api/v1/service-categories/${CATEGORY.id}/archive`]: json(
        409,
        problem(409, 'category_in_use', { context: { count: 3 } }),
      ),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(rowOf(CATEGORY.id)).getByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/This can't be undone/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    const alert = await screen.findByTestId('category-alert');
    expect(alert.textContent).toBe('This category still has 3 services that are not archived.');
    expect(screen.getByTestId(`category-row-${CATEGORY.id}`)).toBeTruthy();
  });

  it('an archive that works shows the toast and loads the list again', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    let listed = 0;
    route(undefined, {
      [LIST]: () => json(200, { items: ++listed === 1 ? [SERVICES, CATEGORY_KIDS] : [SERVICES] }),
      [`POST /api/v1/service-categories/${CATEGORY_KIDS.id}/archive`]: json(200, {
        ...CATEGORY_KIDS,
        archived_at: '2026-10-05T10:00:00.000+06:30',
      }),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(rowOf(CATEGORY_KIDS.id)).getByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Category archived'));
    await waitFor(() =>
      expect(screen.queryByTestId(`category-row-${CATEGORY_KIDS.id}`)).toBeNull(),
    );
  });

  it('Add category — the dialog sends the Myanmar name and the English one when typed', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    route(undefined, {
      'POST /api/v1/service-categories': json(201, { ...CATEGORY_KIDS, id: 'new-1' }),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('category-new'));
    fireEvent.change(await screen.findByTestId('category-name-mm'), {
      target: { value: 'အလှပြုပြင်' },
    });
    fireEvent.change(screen.getByTestId('category-name-en'), { target: { value: 'Beauty' } });
    fireEvent.click(screen.getByTestId('category-save'));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Category saved'));
    expect(sent('POST', '/service-categories')).toStrictEqual({
      name_mm: 'အလှပြုပြင်',
      name_en: 'Beauty',
    });
  });

  it('Rename sends only the changed member and expected_updated_at; a stale save shows Reload', async () => {
    route(undefined, {
      [`PATCH /api/v1/service-categories/${CATEGORY_KIDS.id}`]: json(409, problem(409, 'conflict')),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(rowOf(CATEGORY_KIDS.id)).getByRole('button', { name: 'Rename' }));
    fireEvent.change(await screen.findByTestId('category-name-en'), {
      target: { value: 'Children' },
    });
    fireEvent.click(screen.getByTestId('category-save'));
    expect(await screen.findByTestId('category-conflict')).toBeTruthy();
    expect(screen.getByTestId('category-reload')).toBeTruthy();
    expect(sent('PATCH', `/service-categories/${CATEGORY_KIDS.id}`)).toStrictEqual({
      name_en: 'Children',
      expected_updated_at: CATEGORY_KIDS.updated_at,
    });
  });

  it('a duplicate name is 409 already_exists under the name field', async () => {
    route(undefined, {
      'POST /api/v1/service-categories': json(409, problem(409, 'already_exists')),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('category-new'));
    fireEvent.change(await screen.findByTestId('category-name-mm'), { target: { value: 'ကလေး' } });
    fireEvent.click(screen.getByTestId('category-save'));
    await waitFor(() =>
      expect(
        screen.getByTestId('category-field-name_mm').querySelector('[data-slot="field-message"]')
          ?.textContent,
      ).toBeTruthy(),
    );
  });

  it('in Myanmar the panel reads in Myanmar', async () => {
    route();
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin, locale: 'my' });
    await ready();
    expect(screen.getByTestId('category-new').textContent).toBe('Category ထည့်မယ်');
  });

  it('a failed first load — the error state with Retry; Retry loads the panel', async () => {
    let calls = 0;
    route(undefined, {
      [LIST]: () =>
        ++calls === 1
          ? json(500, problem(500, 'internal_error'))
          : json(200, { items: [SERVICES] }),
    });
    renderPos(<Panel />, { me: SERVICE_PEOPLE.kyawZin });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await ready();
  });
});
