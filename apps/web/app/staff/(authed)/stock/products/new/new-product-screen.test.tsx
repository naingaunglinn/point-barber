// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@point/ui';

import {
  CATALOGUE_IDS,
  CATEGORIES,
  PEOPLE,
  productOf,
} from '../../../../../../test/catalogue-fixtures';
import { renderPos } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import { stockFetch } from '../../../../../../test/stock-fixtures';

// add-product-catalogue task 7.5 — spec "The product page creates and edits a product with the messages at the
// fields" (P6.PRD.03 · AD-STK-01 · AD-FORM-01 / 02 / 04 / 08 / 09 / 11 / 14 · AD-PERM-02 · design D11b) for
// /stock/products/new: the category choice of ACTIVE categories, Sold to customers / Shop use with the price
// shown and required only when sold, the errors at the fields, the toast and the page of the new product.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/stock/products/new',
  useSearchParams: () => new URLSearchParams(),
}));
const { NewProductScreen } = await import('./new-product-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const WAX = productOf('POMADE', { id: '0199a3f2-0000-7000-8012-000000000009' });
const route = (extra: Parameters<typeof stockFetch>[1] = {}) =>
  stockFetch(fetchMock, {
    'GET /product-categories': () => json(200, { items: CATEGORIES }),
    'POST /products': () => json(201, WAX),
    ...extra,
  });
const field = (member: string) => screen.getByTestId(`product-field-${member}`);
const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
const sent = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
async function save() {
  const button = screen.getByTestId('product-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}
/** Fills the fields every save needs, as a person would: the category, the Myanmar name. */
async function fillMinimum(price = '10000') {
  fireEvent.click(await screen.findByTestId(`product-category-${CATALOGUE_IDS.STYLING}`));
  type('product-name-mm', 'ဆံပင်ဖယောင်း');
  if (price !== '')
    fireEvent.change(within(field('sell_price_amount')).getByRole('textbox'), {
      target: { value: price },
    });
}
const messageOf = (member: string) =>
  field(member).querySelector('[data-slot="field-message"]')?.textContent;

describe('Add product — the form', () => {
  it('Scenario: the price field follows the choice — Shop use hides it and Save sends no price', async () => {
    route();
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('');
    expect(screen.getByTestId('product-field-sell_price_amount')).toBeTruthy();
    fireEvent.click(screen.getByTestId('product-shop-use'));
    expect(screen.queryByTestId('product-field-sell_price_amount')).toBeNull();
    await save();
    expect(sent()).toStrictEqual({
      category_id: CATALOGUE_IDS.STYLING,
      name_mm: 'ဆံပင်ဖယောင်း',
      is_sellable: false,
    });
  });

  it('offers the ACTIVE categories and no Status', async () => {
    route();
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId(`product-category-${CATALOGUE_IDS.HAIR_CARE}`);
    expect(screen.getAllByTestId(/^product-category-/)).toHaveLength(3);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
      '/api/v1/product-categories',
    );
    expect(screen.queryByTestId('product-field-status')).toBeNull();
  });

  it('Scenario: a sold product — Save sends the price, the toast shows and the product page opens', async () => {
    const saved = vi.spyOn(toast, 'success');
    route();
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('10000');
    type('product-sku', 'WAX-001');
    type('product-threshold', '2');
    await save();
    expect(sent()).toStrictEqual({
      category_id: CATALOGUE_IDS.STYLING,
      name_mm: 'ဆံပင်ဖယောင်း',
      sku: 'WAX-001',
      is_sellable: true,
      sell_price_amount: 10_000,
      default_low_stock_threshold: 2,
    });
    expect(saved).toHaveBeenCalledWith('Product added');
    expect(replace).toHaveBeenCalledWith(`/stock/products/${WAX.id}`);
  });

  it('asks at the fields: no category, no name, no price, a negative threshold — and sends nothing', async () => {
    route();
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId(`product-category-${CATALOGUE_IDS.STYLING}`);
    type('product-threshold', '-1');
    await save();
    expect(messageOf('category_id')).toBe('This field is required.');
    expect(messageOf('sell_price_amount')).toBe('This field is required.');
    expect(messageOf('name_mm')).toBeTruthy();
    expect(messageOf('default_low_stock_threshold')).toBeTruthy();
    expect(sent()).toBeUndefined();
  });

  it('a 400 of the server lands under its field', async () => {
    route({
      'POST /products': () =>
        json(
          400,
          problem(400, 'validation', {
            errors: [{ field: 'sell_price_amount', code: 'too_small', params: { minimum: 0 } }],
          }),
        ),
    });
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('10000');
    await save();
    expect(messageOf('sell_price_amount')).toBeTruthy();
  });

  it('409 already_exists without a named field: under the name when only a name was sent', async () => {
    route({ 'POST /products': () => json(409, problem(409, 'already_exists')) });
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('10000');
    await save();
    expect(messageOf('name_mm')).toBe('A product with this name already exists.');
    expect(messageOf('sku')).toBeUndefined();
    expect((screen.getByTestId('product-name-mm') as HTMLInputElement).value).toBe('ဆံပင်ဖယောင်း');
  });

  it('…under both the name and the SKU when both were sent and the API names none', async () => {
    route({ 'POST /products': () => json(409, problem(409, 'already_exists')) });
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('10000');
    type('product-sku', 'PMD-001');
    await save();
    expect(messageOf('name_mm')).toBe('This already exists. Check the value and try again.');
    expect(messageOf('sku')).toBe('This already exists. Check the value and try again.');
  });

  it('…under the SKU alone when the API names it', async () => {
    route({
      'POST /products': () =>
        json(
          409,
          problem(409, 'already_exists', { errors: [{ field: 'sku', code: 'already_exists' }] }),
        ),
    });
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('10000');
    type('product-sku', 'PMD-001');
    await save();
    expect(messageOf('sku')).toBe('A product with this SKU already exists.');
    expect(messageOf('name_mm')).toBeUndefined();
  });

  it('422 category_inactive is shown under the category', async () => {
    route({ 'POST /products': () => json(422, problem(422, 'category_inactive')) });
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await fillMinimum('10000');
    await save();
    expect(
      screen.getByText('This category is switched off or archived. Choose another.'),
    ).toBeTruthy();
  });

  it('Scenario: Unsaved edits — Cancel with typing asks "Discard changes?"; without it goes back', async () => {
    route();
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId(`product-category-${CATALOGUE_IDS.STYLING}`);
    fireEvent.click(screen.getByTestId('product-cancel'));
    expect(push).toHaveBeenCalledWith('/stock/products');
    push.mockReset();
    type('product-name-mm', 'x');
    fireEvent.click(screen.getByTestId('product-cancel'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(replace).toHaveBeenCalledWith('/stock/products');
  });

  it('Scenario: without product.create at company scope the page is the forbidden page', () => {
    for (const me of [PEOPLE.hnin, PEOPLE.editor, PEOPLE.aung]) {
      const { unmount } = renderPos(<NewProductScreen />, { me });
      expect(screen.getByTestId('refused-page')).toBeTruthy();
      unmount();
    }
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/products'),
      expect.anything(),
    );
  });

  it('shows the form in Myanmar', async () => {
    route();
    renderPos(<NewProductScreen />, { me: PEOPLE.kyawZin, locale: 'my' });
    await screen.findByTestId(`product-category-${CATALOGUE_IDS.STYLING}`);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ပစ္စည်း ထည့်မယ်');
    expect(
      screen.getByTestId('product-sold').closest('[data-testid="product-field-is_sellable"]')
        ?.textContent,
    ).toContain('ဧည့်သည်ကို ရောင်းတယ်');
    await waitFor(() => expect(screen.getByTestId('product-shop-use')).toBeTruthy());
  });
});
