// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProductStatus } from '@point/shared';
import { toast } from '@point/ui';

import {
  CATALOGUE_IDS,
  CATEGORIES,
  PEOPLE,
  productOf,
  stockOf,
} from '../../../../../../test/catalogue-fixtures';
import { renderPos } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import { mockViewport } from '../../../../../../test/viewport';
import { stockFetch } from '../../../../../../test/stock-fixtures';

// add-product-catalogue tasks 7.5 / 7.6 — spec "The product page creates and edits a product with the messages
// at the fields" (P6.PRD.04 – 07 · AD-STK-01 · AD-FORM-01 / 02 / 04 / 08 · AD-RT-02 · AD-CONF-02 · AD-TOAST-01 ·
// AD-STATE-01 … 04 · design D6 · D11b) for /stock/products/[id]: the form of the loaded product, "Stock by
// branch", Save of the changed members with `expected_updated_at`, the conflict banner, Archive with its two
// refusals, Restore and the read-only page.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/stock/products/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { ProductScreen } = await import('./product-screen');

const ID = CATALOGUE_IDS.POMADE;
const POMADE = productOf('POMADE', {
  branches: [stockOf(3), stockOf(-1, { branch_id: CATALOGUE_IDS.B1 })],
});
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` in every passive effect, and a render still pending here
  // must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const route = (extra: Parameters<typeof stockFetch>[1] = {}, product = POMADE) =>
  stockFetch(fetchMock, {
    'GET /product-categories': () => json(200, { items: CATEGORIES }),
    [`GET /products/${ID}`]: () => json(200, product),
    ...extra,
  });
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.findLast(
    ([url, init]) => String(url) === `/api/v1${path}` && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body ?? 'null')) as unknown);
};
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const ready = () => screen.findByTestId('product-form');
const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
async function save() {
  const button = screen.getByTestId('product-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}
const openMenu = async () =>
  fireEvent.pointerDown(await screen.findByRole('button', { name: 'More' }), {
    button: 0,
    pointerType: 'mouse',
  });

describe('the product page — the form and the stock', () => {
  it('Scenario: the Admin’s page — the stored values, "Stock by branch" with the flags', async () => {
    route();
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Pomade');
    expect((screen.getByTestId('product-name-mm') as HTMLInputElement).value).toBe('ပိုမိတ်');
    expect((screen.getByTestId('product-sku') as HTMLInputElement).value).toBe('PMD-001');
    expect((screen.getByTestId('product-threshold') as HTMLInputElement).value).toBe('3');
    expect(screen.getByTestId('product-field-status')).toBeTruthy();
    const stock = screen.getByTestId('product-stock');
    expect(within(stock).getByText('Point 3.0')).toBeTruthy();
    expect(within(stock).getByText('Point 1.0')).toBeTruthy();
    expect(screen.getByTestId(`stock-quantity-${CATALOGUE_IDS.B3}`).textContent).toBe('3');
    expect(screen.getByTestId(`stock-quantity-${CATALOGUE_IDS.B1}`).textContent).toBe('−1');
    expect(within(stock).getByText('Low stock')).toBeTruthy();
    expect(within(stock).getByText('Negative stock')).toBeTruthy();
  });

  it('Save sends only the changed members and the updated_at the form loaded, then toasts', async () => {
    const saved = vi.spyOn(toast, 'success');
    route({
      [`PATCH /products/${ID}`]: () => json(200, { ...POMADE, default_low_stock_threshold: 4 }),
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    type('product-threshold', '4');
    await save();
    expect(sent('PATCH', `/products/${ID}`)).toStrictEqual({
      default_low_stock_threshold: 4,
      expected_updated_at: POMADE.updated_at,
    });
    expect(saved).toHaveBeenCalledWith('Product saved');
  });

  it('Save with nothing changed sends no request', async () => {
    route();
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    await save();
    expect(sent('PATCH', `/products/${ID}`)).toBeUndefined();
  });

  it('Scenario: Unsaved edits — changing the threshold and pressing Cancel asks "Discard changes?"', async () => {
    route();
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    type('product-threshold', '5');
    fireEvent.click(screen.getByTestId('product-cancel'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Discard' })).toBeTruthy();
  });

  it('a conflict shows the banner; Reload loads the product again and keeps the typed values', async () => {
    let stored = POMADE;
    route({
      [`GET /products/${ID}`]: () => json(200, stored),
      [`PATCH /products/${ID}`]: () => {
        stored = productOf('POMADE', {
          name_en: 'Pomade X',
          updated_at: '2026-10-02T09:00:00.000+06:30',
        });
        return json(409, problem(409, 'conflict'));
      },
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    type('product-threshold', '6');
    await save();
    const banner = await screen.findByTestId('product-conflict-banner');
    expect((screen.getByTestId('product-threshold') as HTMLInputElement).value).toBe('6');
    fireEvent.click(within(banner).getByTestId('product-reload'));
    await waitFor(() => expect(screen.queryByTestId('product-conflict-banner')).toBeNull());
    expect((screen.getByTestId('product-name-en') as HTMLInputElement).value).toBe('Pomade X');
    expect((screen.getByTestId('product-threshold') as HTMLInputElement).value).toBe('6');
    // The next Save carries the fresh updated_at and only the typed change.
    route({
      [`GET /products/${ID}`]: () => json(200, stored),
      [`PATCH /products/${ID}`]: () => json(200, stored),
    });
    await save();
    expect(sent('PATCH', `/products/${ID}`)).toStrictEqual({
      default_low_stock_threshold: 6,
      expected_updated_at: '2026-10-02T09:00:00.000+06:30',
    });
  });

  it('Ma Hnin sees the values as text and the stock, with no form and no action', async () => {
    route();
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.hnin });
    await screen.findByTestId('product-values');
    expect(screen.queryByTestId('product-form')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.getByTestId('product-stock')).toBeTruthy();
    expect(screen.getByText('12,000 Ks')).toBeTruthy();
  });

  it('the barber gets the forbidden page and no request; an unknown id gets the not-found page', async () => {
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    route({ [`GET /products/${ID}`]: () => json(404, problem(404, 'not_found')) });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await waitFor(() => expect(screen.getAllByTestId('refused-page')).toHaveLength(2));
  });
});

describe('the product page — Archive and Restore', () => {
  const archive = async () => {
    await ready();
    await openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive product' });
    expect(dialog.textContent).toContain('Archive “Pomade”?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
  };

  it('Scenario: Archive refused while stock remains — the message with the rows and the transit quantity', async () => {
    route({
      [`POST /products/${ID}/archive`]: () =>
        json(
          409,
          problem(409, 'product_has_stock', {
            context: {
              branches: [{ branch_id: CATALOGUE_IDS.B3, quantity: 3 }],
              in_transit_quantity: 0,
            },
          }),
        ),
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await archive();
    const alert = await screen.findByTestId('product-archive-stock');
    expect(within(alert).getByText('Move or adjust the remaining 3 pcs first.')).toBeTruthy();
    expect(within(alert).getByText('Point 3.0 · 3 pcs')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('several branches: the remaining pieces are the sum, and the transit quantity has its row', async () => {
    route({
      [`POST /products/${ID}/archive`]: () =>
        json(
          409,
          problem(409, 'product_has_stock', {
            context: {
              branches: [
                { branch_id: CATALOGUE_IDS.B1, quantity: -1 },
                { branch_id: CATALOGUE_IDS.B3, quantity: 3 },
              ],
              in_transit_quantity: 2,
            },
          }),
        ),
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await archive();
    const alert = await screen.findByTestId('product-archive-stock');
    expect(within(alert).getByText('Move or adjust the remaining 4 pcs first.')).toBeTruthy();
    expect(within(alert).getByText('Point 1.0 · −1 pcs')).toBeTruthy();
    expect(within(alert).getByText('2 pcs in transit')).toBeTruthy();
  });

  it('with negative stock only, the generic stock message stands and the rows list the branches', async () => {
    route({
      [`POST /products/${ID}/archive`]: () =>
        json(
          409,
          problem(409, 'product_has_stock', {
            context: {
              branches: [{ branch_id: CATALOGUE_IDS.B1, quantity: -1 }],
              in_transit_quantity: 0,
            },
          }),
        ),
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await archive();
    const alert = await screen.findByTestId('product-archive-stock');
    expect(
      within(alert).getByText('This product still has stock. Move or adjust it first.'),
    ).toBeTruthy();
    expect(within(alert).getByText('Point 1.0 · −1 pcs')).toBeTruthy();
  });

  it('409 product_in_open_documents names the open documents by kind with their counts', async () => {
    route({
      [`POST /products/${ID}/archive`]: () =>
        json(
          409,
          problem(409, 'product_in_open_documents', {
            context: { purchases: 1, transfers: 0, counts: 2, sales: 3 },
          }),
        ),
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await archive();
    const alert = await screen.findByTestId('product-archive-documents');
    expect(alert.textContent).toBe(
      'Still on 1 draft purchase(s), 0 draft transfer(s), 2 count(s) in progress and 3 open sale(s).',
    );
  });

  it('a successful Archive toasts, and an archived product shows its values as text with Restore', async () => {
    const toasts = vi.spyOn(toast, 'success');
    const archivedAt = '2026-10-03T09:00:00.000+06:30';
    let current = POMADE;
    route({
      [`GET /products/${ID}`]: () => json(200, current),
      [`POST /products/${ID}/archive`]: () => {
        current = productOf('POMADE', { archived_at: archivedAt, updated_at: archivedAt });
        return json(200, current);
      },
      [`POST /products/${ID}/restore`]: () => {
        current = POMADE;
        return json(200, current);
      },
    });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await archive();
    await waitFor(() => expect(toasts).toHaveBeenCalledWith('Product archived'));
    await screen.findByTestId('product-values');
    expect(screen.queryByTestId('product-form')).toBeNull();
    expect(screen.getByText('Archived')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(toasts).toHaveBeenCalledWith('Product restored'));
    await ready();
  });

  it('a Restore refused because the category is switched off says so; one with a taken name shows already_exists', async () => {
    const archived = productOf('POMADE', { archived_at: '2026-10-03T09:00:00.000+06:30' });
    route(
      { [`POST /products/${ID}/restore`]: () => json(422, problem(422, 'category_inactive')) },
      archived,
    );
    const { unmount } = renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expect((await screen.findByTestId('product-restore-alert')).textContent).toBe(
      'This category is switched off or archived. Choose another.',
    );
    unmount();
    route(
      { [`POST /products/${ID}/restore`]: () => json(409, problem(409, 'already_exists')) },
      archived,
    );
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    expect((await screen.findByTestId('product-action-alert')).textContent).toContain(
      'already exists',
    );
  });

  it('an INACTIVE product shows the muted badge in the header', async () => {
    route({}, productOf('POMADE', { status: ProductStatus.INACTIVE }));
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    expect(screen.getByRole('heading', { level: 1 }).parentElement?.textContent).toContain(
      'Inactive',
    );
  });
});

// add-purchases task 7.5 — spec "The product page and the count review show the cost when it is given" (P6.PRD.04 ·
// PU8 ★): "Last purchase cost" with the amount when `last_unit_cost_amount` is not null, nothing when it is null.
describe('the product page — Last purchase cost (add-purchases 7.5)', () => {
  it('Scenario: Ma Hnin sees the last cost — "Last purchase cost 9,000 Ks"', async () => {
    route({}, { ...POMADE, last_unit_cost_amount: 9000 });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.hnin });
    const row = await screen.findByTestId('last-purchase-cost');
    expect(row.textContent).toBe('Last purchase cost9,000 Ks');
  });

  it('the Admin sees it under the form too', async () => {
    route({}, { ...POMADE, last_unit_cost_amount: 9000 });
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    expect(within(screen.getByTestId('product-last-cost')).getByText('9,000 Ks')).toBeTruthy();
  });

  it('Scenario: Ko Zaw sees none — no row when the cost is null (viewer-independent)', async () => {
    route();
    renderPos(<ProductScreen id={ID} />, { me: PEOPLE.kyawZin });
    await ready();
    expect(screen.queryByTestId('last-purchase-cost')).toBeNull();
    expect(screen.queryByText('Last purchase cost')).toBeNull();
  });
});
