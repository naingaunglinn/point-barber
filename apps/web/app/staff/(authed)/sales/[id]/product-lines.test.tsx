// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SaleItemLineType, VisitStatus } from '@point/shared';

import { IDS, lineOf, methodOf, saleOf, visitOf } from '../../../../../test/pos-fixtures';
import { type Route, renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { CATEGORIES, STOCK_IDS, pickOf } from '../../../../../test/stock-fixtures';

// add-product-lines tasks 7.1 / 7.2 — sales-checkout spec "The visit and checkout screens add products with
// the stock at the branch" (AD-POS-04 · AD-POS-07 · AD-CMP-06 · AD-NET-01 · PL5 ★ · PL6 ★): "＋ Add product"
// on the in-progress and checkout screens, the picker with the price and the stock at the branch, a pick of a
// product already on the sale raising its quantity by 1, the product line row with its stepper and Remove,
// and the negative-stock warning toast that never blocks.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/sales/x`,
  useSearchParams: () => new URLSearchParams(),
}));
const toastWarning = vi.hoisted(() => vi.fn());
vi.mock('@point/ui', async (load) => {
  const ui = await load<typeof import('@point/ui')>();
  return { ...ui, toast: { ...ui.toast, warning: toastWarning } };
});
const { SaleScreen } = await import('./sale-screen');

const SALE = `GET /api/v1/sales/${IDS.SALE}`;
const VISIT = `GET /api/v1/visits/${IDS.VISIT}`;
const PICKER = `GET /api/v1/products/picker?branch_id=${IDS.B3}&purpose=sale`;
const ITEMS = `POST /api/v1/sales/${IDS.SALE}/items`;
const POMADE_LINE_ID = '0199a3f2-0000-7000-8008-000000000002';
const pomadeLine = (quantity = 1, overrides = {}) =>
  lineOf({
    id: POMADE_LINE_ID,
    sort_order: 2,
    line_type: SaleItemLineType.PRODUCT,
    service_id: null,
    product_id: STOCK_IDS.POMADE,
    performed_by: null,
    effective_performed_by: null,
    description_mm: 'ပိုမိတ်',
    description_en: 'Pomade',
    quantity,
    list_price_amount: 12_000,
    unit_price_amount: 12_000,
    line_total_amount: 12_000 * quantity,
    ...overrides,
  });
/** The haircut sale with Pomade × `quantity` (22,000 for one). */
const withPomade = (quantity = 1, overrides = {}) =>
  saleOf({
    items: [lineOf(), pomadeLine(quantity)],
    subtotal_amount: 10_000 + 12_000 * quantity,
    total_amount: 10_000 + 12_000 * quantity,
    remaining_amount: 10_000 + 12_000 * quantity,
    ...overrides,
  });
const BASE: Record<string, Route> = {
  'GET /api/v1/payment-methods': json(200, { items: [methodOf('CASH'), methodOf('KBZPAY')] }),
  'GET /api/v1/product-categories': json(200, CATEGORIES),
  [PICKER]: json(200, { items: [pickOf('POMADE', { sell_price_amount: 12_000 })] }),
};

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  toastWarning.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const calls = (method: string, path: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === method && String(url) === `/api/v1${path}`,
  );
const bodyOf = (call: Parameters<typeof fetch> | undefined) =>
  JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;

async function openInProgress(sale = saleOf(), extra: Record<string, Route> = {}) {
  routeFetch(fetchMock, {
    ...BASE,
    [SALE]: json(200, sale),
    [VISIT]: json(200, visitOf()),
    ...extra,
  });
  renderPos(<SaleScreen id={IDS.SALE} />);
  await screen.findByTestId('visit-in-progress');
}

describe('＋ Add product (task 7.1)', () => {
  it('Scenario: Add Pomade from the picker — "12,000 Ks · 5 in stock", one POST of line type 2, the line and the total', async () => {
    const after = withPomade(1);
    await openInProgress(saleOf(), { [ITEMS]: json(200, after) });
    fireEvent.click(screen.getByTestId('add-product'));
    const row = await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    expect(row.textContent).toContain('12,000 Ks');
    expect(row.textContent).toContain('5 in stock');
    expect(screen.queryByText('Shampoo')).toBeNull();
    expect(
      fetchMock.mock.calls.some(
        ([url]) => String(url) === `/api/v1/products/picker?branch_id=${IDS.B3}&purpose=sale`,
      ),
    ).toBe(true);
    fireEvent.click(row);
    await waitFor(() => expect(calls('POST', `/sales/${IDS.SALE}/items`)).toHaveLength(1));
    expect(bodyOf(calls('POST', `/sales/${IDS.SALE}/items`)[0])).toEqual({
      line_type: SaleItemLineType.PRODUCT,
      product_id: STOCK_IDS.POMADE,
    });
  });

  it('the Negative stock flag marks a picker row below zero (AD-CMP-06)', async () => {
    await openInProgress(saleOf(), {
      [PICKER]: json(200, {
        items: [
          pickOf('POMADE', { sell_price_amount: 12_000, quantity_on_hand: -1, state: 'negative' }),
        ],
      }),
    });
    fireEvent.click(screen.getByTestId('add-product'));
    const row = await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    expect(row.textContent).toContain('Negative stock');
    expect(row.textContent).toContain('−1 in stock');
  });

  it('Scenario: Pick the same product again — a PATCH of quantity 2 on the line, no second POST', async () => {
    const sale = withPomade(1);
    await openInProgress(sale, {
      [`PATCH /api/v1/sales/${IDS.SALE}/items/${POMADE_LINE_ID}`]: json(200, withPomade(2)),
    });
    expect(screen.getByTestId('line-quantity-times').textContent).toBe('1 × 12,000 Ks');
    fireEvent.click(screen.getByTestId('add-product'));
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`));
    await waitFor(() =>
      expect(calls('PATCH', `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}`)).toHaveLength(1),
    );
    expect(bodyOf(calls('PATCH', `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}`)[0])).toEqual({
      quantity: 2,
    });
    expect(calls('POST', `/sales/${IDS.SALE}/items`)).toHaveLength(0);
    await waitFor(() =>
      expect(screen.getByTestId('line-quantity-times').textContent).toBe('2 × 12,000 Ks'),
    );
    expect(screen.getAllByTestId('line-quantity-times')).toHaveLength(1);
  });

  it('Scenario: the add button waits while the request runs, and a second tap on the row sends nothing', async () => {
    let release: (value: Response) => void = () => undefined;
    await openInProgress(saleOf(), {
      [ITEMS]: () => new Promise<Response>((resolve) => (release = resolve)),
    });
    fireEvent.click(screen.getByTestId('add-product'));
    const row = await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    fireEvent.click(row);
    fireEvent.click(row);
    await waitFor(() => expect(calls('POST', `/sales/${IDS.SALE}/items`)).toHaveLength(1));
    expect((screen.getByTestId('add-product') as HTMLButtonElement).disabled).toBe(true);
    release(json(200, withPomade(1)));
    await waitFor(() =>
      expect((screen.getByTestId('add-product') as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it('Scenario: Controls follow the actions of the sale — no edit_lines → no "＋ Add product"', async () => {
    await openInProgress(saleOf({ actions: { ...saleOf().actions, edit_lines: false } }));
    expect(screen.queryByTestId('add-product')).toBeNull();
  });

  it('the checkout offers it too, beside the lines (AD-POS-07)', async () => {
    const sale = withPomade(1);
    routeFetch(fetchMock, {
      ...BASE,
      [SALE]: json(200, sale),
      [VISIT]: json(
        200,
        visitOf({ status: VisitStatus.COMPLETED, completed_at: '2026-10-05T10:40:00+06:30', sale }),
      ),
    });
    renderPos(<SaleScreen id={IDS.SALE} />);
    await screen.findByTestId('checkout');
    expect(screen.getByTestId('add-product')).toBeTruthy();
  });

  it('a refusal (422 product_not_sellable) is shown above the lines and the sheet closes', async () => {
    await openInProgress(saleOf(), {
      [ITEMS]: json(422, problem(422, 'product_not_sellable')),
    });
    fireEvent.click(screen.getByTestId('add-product'));
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`));
    expect(await screen.findByText("This product can't be sold to customers.")).toBeTruthy();
    expect(screen.queryByTestId('product-picker')).toBeNull();
  });
});

describe('the product line row (task 7.2)', () => {
  it('Scenario: "Pomade · 1 × 12,000 Ks · 12,000 Ks" with a stepper and Remove named with the product', async () => {
    await openInProgress(withPomade(1));
    const row = screen
      .getAllByRole('listitem')
      .find((item) => item.textContent?.includes('Pomade'));
    expect(row?.textContent).toContain('Pomade');
    expect(row?.textContent).toContain('1 × 12,000 Ks');
    expect(row?.textContent).toContain('12,000 Ks');
    expect(screen.getByRole('button', { name: 'Remove Pomade' })).toBeTruthy();
    // A product line has no duration and no performer chip.
    expect(within(row as HTMLElement).queryByText(/min/)).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'One fewer Pomade' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('Scenario: One Pomade becomes three — each step is one PATCH, − is disabled at 1', async () => {
    const path = `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}`;
    await openInProgress(withPomade(1), {
      [`PATCH /api/v1${path}`]: (init) =>
        json(
          200,
          withPomade(Number((JSON.parse(String(init?.body)) as { quantity: number }).quantity)),
        ),
    });
    fireEvent.click(screen.getByRole('button', { name: 'One more Pomade' }));
    await waitFor(() => expect(screen.getByTestId('line-quantity').textContent).toBe('2'));
    fireEvent.click(screen.getByRole('button', { name: 'One more Pomade' }));
    await waitFor(() => expect(screen.getByTestId('line-quantity').textContent).toBe('3'));
    expect(calls('PATCH', path).map((call) => bodyOf(call))).toEqual([
      { quantity: 2 },
      { quantity: 3 },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'One fewer Pomade' }));
    await waitFor(() => expect(screen.getByTestId('line-quantity').textContent).toBe('2'));
  });

  it('Scenario: The shelf would go below zero — a warning toast "Only 5 in stock at Point 3.0", the line is saved with 6', async () => {
    const path = `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}`;
    // The server's projected level: 5 on the shelf − 6 on the sale = −1.
    const answer = withPomade(6, {
      warnings: [
        {
          code: 'negative_stock',
          params: { branch_id: IDS.B3, product_id: STOCK_IDS.POMADE, quantity_on_hand: -1 },
        },
      ],
    });
    await openInProgress(withPomade(5), { [`PATCH /api/v1${path}`]: json(200, answer) });
    fireEvent.click(screen.getByRole('button', { name: 'One more Pomade' }));
    await waitFor(() => expect(toastWarning).toHaveBeenCalledWith('Only 5 in stock at Point 3.0'));
    await waitFor(() => expect(screen.getByTestId('line-quantity').textContent).toBe('6'));
  });

  it('no warning toast when the answer has none', async () => {
    const path = `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}`;
    await openInProgress(withPomade(1), { [`PATCH /api/v1${path}`]: json(200, withPomade(2)) });
    fireEvent.click(screen.getByRole('button', { name: 'One more Pomade' }));
    await waitFor(() => expect(screen.getByTestId('line-quantity').textContent).toBe('2'));
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it('Remove asks for a reason in the product wording and sends it; the removed line stays, struck through', async () => {
    const removed = withPomade(1);
    const struck = saleOf({
      items: [lineOf(), pomadeLine(1, { removed_at: '2026-10-05T10:20:00+06:30' })],
    });
    await openInProgress(removed, {
      [`POST /api/v1/sales/${IDS.SALE}/items/${POMADE_LINE_ID}/remove`]: json(200, struck),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Pomade' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Remove product')).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Wrong item' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(calls('POST', `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}/remove`)).toHaveLength(1),
    );
    expect(bodyOf(calls('POST', `/sales/${IDS.SALE}/items/${POMADE_LINE_ID}/remove`)[0])).toEqual({
      reason: 'Wrong item',
    });
    await waitFor(() =>
      expect(
        screen.getAllByTestId('line-quantity-times').length > 0 &&
          screen.queryByRole('button', { name: 'One more Pomade' }) === null,
      ).toBe(true),
    );
  });

  it('Myanmar labels for the stepper and the picker row', async () => {
    routeFetch(fetchMock, {
      ...BASE,
      [SALE]: json(200, withPomade(1)),
      [VISIT]: json(200, visitOf()),
    });
    renderPos(<SaleScreen id={IDS.SALE} />, { locale: 'my' });
    await screen.findByTestId('visit-in-progress');
    expect(screen.getByRole('button', { name: 'ပိုမိတ် တစ်ခု တိုးမယ်' })).toBeTruthy();
    fireEvent.click(screen.getByTestId('add-product'));
    expect((await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`)).textContent).toContain(
      'စတော့ 5 ခု ရှိ',
    );
  });
});
