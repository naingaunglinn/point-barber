// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProductCategoryStatus } from '@point/shared';
import { toast } from '@point/ui';

import { CATALOGUE_IDS, CATEGORIES, PEOPLE, categoryOf } from '../../test/catalogue-fixtures';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { stockFetch } from '../../test/stock-fixtures';
import { useProductAccess } from '../../lib/products/access';
import { CategoryPanel } from './CategoryPanel';

// add-product-catalogue task 7.4 — spec "The products screen and its category panel" (AD-SET-04 · PC2 ★ · P6.CAT.02
// – 06 · AD-FORM-01 / 02 / 04 / 08 / 09 · AD-CONF-02 · AD-TOAST-01 · AD-PERM-02 · design D11a): the categories
// with `product_count`, the Add / Rename dialog with the bilingual input and Status, Archive with
// `category_in_use`, Restore, "Show archived", and the order sent whole by "Save order".
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/products',
  useSearchParams: () => new URLSearchParams(),
}));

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
  return <CategoryPanel access={useProductAccess()} />;
}

const body = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url).startsWith(`/api/v1${path}`) && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const route = (
  items: readonly ReturnType<typeof categoryOf>[] = CATEGORIES,
  extra: Parameters<typeof stockFetch>[1] = {},
) =>
  stockFetch(fetchMock, {
    'GET /product-categories': (url) =>
      json(200, {
        items:
          url.searchParams.get('include_archived') === 'true'
            ? [
                ...items,
                categoryOf('HAIR_COLOUR', {
                  id: '0199a3f2-0000-7000-8011-000000000009',
                  name_en: 'Shaving',
                  archived_at: '2026-10-03T09:00:00.000+06:30',
                  product_count: 0,
                }),
              ]
            : items,
      }),
    ...extra,
  });
const rowOf = (id: string) => screen.getByTestId(`category-row-${id}`).closest('li') as HTMLElement;
const ready = () => screen.findByTestId(`category-row-${CATALOGUE_IDS.STYLING}`);
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

describe('the category panel', () => {
  it('lists the categories in order with their product count, and every control for the Admin', async () => {
    route();
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    expect(screen.getAllByTestId(/^category-row-/).map((row) => row.textContent)).toStrictEqual([
      'Styling',
      'Hair colour',
      'Hair care',
    ]);
    expect(screen.getByTestId(`category-count-${CATALOGUE_IDS.STYLING}`).textContent).toBe(
      '1 product',
    );
    expect(screen.getByTestId('category-new').textContent).toBe('Add category');
    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(3);
    expect(
      within(rowOf(CATALOGUE_IDS.STYLING)).getByRole('button', { name: 'Rename' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save order' })).toBeNull();
    // The management list asks for both statuses (so an INACTIVE category is in the order set).
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
      '/api/v1/product-categories?status=0&status=1',
    );
  });

  it('an INACTIVE category shows the muted badge, an ACTIVE one none', async () => {
    route([
      categoryOf('STYLING', { status: ProductCategoryStatus.INACTIVE }),
      categoryOf('HAIR_CARE'),
    ]);
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    expect(within(rowOf(CATALOGUE_IDS.STYLING)).getByText('Inactive')).toBeTruthy();
    expect(rowOf(CATALOGUE_IDS.HAIR_CARE).querySelector('[data-slot="status-badge"]')).toBeNull();
  });

  it('is read-only for Ma Hnin and for a branch-scope editor: rows and counts, no control', async () => {
    for (const me of [PEOPLE.hnin, PEOPLE.editor]) {
      route();
      const { unmount } = renderPos(<Panel />, { me });
      await ready();
      expect(screen.queryByTestId('category-new')).toBeNull();
      expect(screen.queryByTestId('reorder-handle')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
      expect(screen.getByTestId(`category-count-${CATALOGUE_IDS.STYLING}`)).toBeTruthy();
      unmount();
    }
  });

  it('Scenario: Reorder the categories — Save order sends every non-archived id', async () => {
    const saved = vi.spyOn(toast, 'success');
    route(CATEGORIES, { 'PUT /product-categories/order': () => json(200, { items: CATEGORIES }) });
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(
      within(rowOf(CATALOGUE_IDS.HAIR_CARE)).getByRole('button', { name: 'Move up' }),
    );
    fireEvent.click(
      within(rowOf(CATALOGUE_IDS.HAIR_CARE)).getByRole('button', { name: 'Move up' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(body('PUT', '/product-categories/order')).toBeDefined());
    expect(body('PUT', '/product-categories/order')).toStrictEqual({
      ids: [CATALOGUE_IDS.HAIR_CARE, CATALOGUE_IDS.STYLING, CATALOGUE_IDS.HAIR_COLOUR],
    });
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Order saved'));
  });

  it('Add category: the names go in the body, the toast shows and the list is loaded again', async () => {
    const saved = vi.spyOn(toast, 'success');
    route(CATEGORIES, {
      'POST /product-categories': () => json(201, categoryOf('STYLING', { name_en: 'Shaving' })),
    });
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    const before = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByTestId('category-new'));
    fireEvent.change(await screen.findByTestId('category-name-mm'), {
      target: { value: 'မုတ်ဆိတ်ရိတ်' },
    });
    fireEvent.change(screen.getByTestId('category-name-en'), { target: { value: 'Shaving' } });
    expect(screen.queryByTestId('category-field-status')).toBeNull();
    fireEvent.click(screen.getByTestId('category-save'));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Category saved'));
    expect(body('POST', '/product-categories')).toStrictEqual({
      name_mm: 'မုတ်ဆိတ်ရိတ်',
      name_en: 'Shaving',
    });
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before + 1));
  });

  it('Rename sends the changed members and expected_updated_at; Status is a choice; a taken name stays at the name', async () => {
    route(CATEGORIES, {
      [`PATCH /product-categories/${CATALOGUE_IDS.STYLING}`]: () =>
        json(409, problem(409, 'already_exists')),
    });
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId(`category-edit-${CATALOGUE_IDS.STYLING}`));
    fireEvent.change(await screen.findByTestId('category-name-en'), {
      target: { value: 'Hair styling' },
    });
    fireEvent.click(screen.getByTestId('category-inactive'));
    fireEvent.click(screen.getByTestId('category-save'));
    await waitFor(() =>
      expect(body('PATCH', `/product-categories/${CATALOGUE_IDS.STYLING}`)).toStrictEqual({
        name_en: 'Hair styling',
        status: 0,
        expected_updated_at: CATEGORIES[0]?.updated_at,
      }),
    );
    const field = await screen.findByTestId('category-field-name_mm');
    await waitFor(() => expect(within(field).getByText(/already exists/)).toBeTruthy());
    expect(screen.getByTestId('category-form')).toBeTruthy();
  });

  it('a stale rename shows the conflict banner; Reload loads the stored category and keeps the dialog', async () => {
    let stored = CATEGORIES[0];
    route(CATEGORIES, {
      'GET /product-categories': () =>
        json(200, {
          items: [
            categoryOf('STYLING', {
              name_en: 'Styled',
              updated_at: '2026-10-02T09:00:00.000+06:30',
            }),
            ...CATEGORIES.slice(1),
          ],
        }),
      [`PATCH /product-categories/${CATALOGUE_IDS.STYLING}`]: () =>
        json(409, problem(409, 'conflict')),
    });
    stored = stored ?? CATEGORIES[0];
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId(`category-edit-${CATALOGUE_IDS.STYLING}`));
    fireEvent.change(await screen.findByTestId('category-name-en'), { target: { value: 'Mine' } });
    fireEvent.click(screen.getByTestId('category-save'));
    const banner = await screen.findByTestId('category-conflict');
    fireEvent.click(within(banner).getByTestId('category-reload'));
    await waitFor(() =>
      expect((screen.getByTestId('category-name-en') as HTMLInputElement).value).toBe('Styled'),
    );
    expect(screen.queryByTestId('category-conflict')).toBeNull();
  });

  it('closing the dialog with edits asks "Discard changes?"', async () => {
    route();
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('category-new'));
    fireEvent.change(await screen.findByTestId('category-name-mm'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('category-cancel'));
    const asking = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(asking).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByTestId('category-form')).toBeTruthy();
  });

  it('Archive asks first; 409 category_in_use shows how many products remain', async () => {
    route(CATEGORIES, {
      [`POST /product-categories/${CATALOGUE_IDS.STYLING}/archive`]: () =>
        json(409, problem(409, 'category_in_use', { context: { count: 2 } })),
    });
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId(`category-archive-${CATALOGUE_IDS.STYLING}`));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive category' });
    expect(dialog.textContent).toContain('Archive “Styling”?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    const alert = await screen.findByTestId('category-alert');
    expect(alert.textContent).toBe('2 products still in this category.');
    await flush();
  });

  it('a successful Archive toasts; Show archived lists the archived ones apart, with Restore', async () => {
    const toasts = vi.spyOn(toast, 'success');
    route(CATEGORIES, {
      [`POST /product-categories/${CATALOGUE_IDS.STYLING}/archive`]: () =>
        json(200, categoryOf('STYLING', { archived_at: '2026-10-03T09:00:00.000+06:30' })),
      'POST /product-categories/0199a3f2-0000-7000-8011-000000000009/restore': () =>
        json(200, categoryOf('HAIR_COLOUR')),
    });
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId(`category-archive-${CATALOGUE_IDS.STYLING}`));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Archive' }),
    );
    await waitFor(() => expect(toasts).toHaveBeenCalledWith('Category archived'));
    fireEvent.click(screen.getByTestId('categories-archived'));
    const section = await screen.findByTestId('categories-archived-list');
    expect(within(section).getByText('Shaving')).toBeTruthy();
    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(3);
    fireEvent.click(within(section).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(toasts).toHaveBeenCalledWith('Category restored'));
  });

  it('a failed load shows the error with Retry', async () => {
    route(CATEGORIES, {
      'GET /product-categories': () => json(500, problem(500, 'internal_error')),
    });
    renderPos(<Panel />, { me: PEOPLE.kyawZin });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
