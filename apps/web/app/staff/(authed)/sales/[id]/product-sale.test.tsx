// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SaleItemLineType, SaleStatus } from '@point/shared';

import { IDS, lineOf, methodOf, paymentOf, saleOf } from '../../../../../test/pos-fixtures';
import { type Route, renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { CATEGORIES, STOCK_IDS, pickOf } from '../../../../../test/stock-fixtures';

// add-product-lines task 7.4 — sales-checkout spec "A product-only sale starts from ＋ Start and has its own
// screen" (PL9 ★ · AD-POS-06 · AD-POS-07 · AD-POS-12 · AD-RSN-01 / 02 · owner PL1 = A): the header "Product
// sale" with the branch and the start time and no performer chip, the lines, the payment section at once, the
// progress line, Finish and the success screen of #4, *Cancel sale* with its reason dialog and the read-only
// cancelled state. No visit is ever read.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/sales/x`,
  useSearchParams: () => new URLSearchParams(),
}));
const { SaleScreen } = await import('./sale-screen');

const SALE = `GET /api/v1/sales/${IDS.SALE}`;
const PICKER = `GET /api/v1/products/picker?branch_id=${IDS.B3}&purpose=sale`;
const LINE_ID = '0199a3f2-0000-7000-8008-000000000002';
const pomade = lineOf({
  id: LINE_ID,
  line_type: SaleItemLineType.PRODUCT,
  service_id: null,
  product_id: STOCK_IDS.POMADE,
  performed_by: null,
  effective_performed_by: null,
  description_mm: 'ပိုမိတ်',
  description_en: 'Pomade',
  list_price_amount: 12_000,
  unit_price_amount: 12_000,
  line_total_amount: 12_000,
});
const creator = saleOf().actions;
const OPEN = saleOf({
  visit_id: null,
  kind: 'product_only',
  items: [pomade],
  subtotal_amount: 12_000,
  total_amount: 12_000,
  remaining_amount: 12_000,
  actions: { ...creator, mark_incomplete: true, finish: false },
});
const PAID = saleOf({
  ...OPEN,
  paid_amount: 12_000,
  remaining_amount: 0,
  payments: [paymentOf({ amount: 12_000 })],
  actions: { ...OPEN.actions, finish: true },
});
const FINISHED = saleOf({
  ...PAID,
  status: SaleStatus.FINISHED,
  receipt_number: 'B3-2026-OCT-00001',
  business_date: '2026-10-05',
  finished_at: '2026-10-05T10:42:00+06:30',
  finished_by: { user_id: IDS.AUNG_USER, display_name: 'Ko Aung' },
  actions: { ...OPEN.actions, edit_lines: false, take_payment: false, mark_incomplete: false },
});
const CANCELLED = saleOf({
  ...OPEN,
  status: SaleStatus.CANCELLED,
  cancelled_at: '2026-10-05T10:20:00+06:30',
  actions: { ...OPEN.actions, edit_lines: false, take_payment: false, mark_incomplete: false },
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
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const posts = (path: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'POST' && String(url) === `/api/v1${path}`,
  );
const bodyOf = (call: Parameters<typeof fetch> | undefined) =>
  JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
const open = (sale = OPEN, extra: Record<string, Route> = {}, openProducts = false) => {
  routeFetch(fetchMock, { ...BASE, [SALE]: json(200, sale), ...extra });
  return renderPos(<SaleScreen id={IDS.SALE} openProducts={openProducts} />);
};

describe('the screen of a product-only sale', () => {
  it('Scenario: header "Product sale", the branch and the start time — no performer chip, no visit read', async () => {
    open();
    const header = await screen.findByTestId('product-sale-header');
    expect(within(header).getByText('Product sale')).toBeTruthy();
    expect(within(header).getByText('Point 3.0')).toBeTruthy();
    expect(screen.getByTestId('product-sale-started').textContent).toBe('Started 10:05 AM');
    expect(within(header).queryByText('Ko Aung')).toBeNull();
    expect(screen.queryByTestId('visit-header')).toBeNull();
    expect(screen.queryByTestId('visit-in-progress')).toBeNull();
    expect(screen.queryByTestId('add-service')).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/visits/'))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/services'))).toBe(false);
  });

  it('the payment section at once, the progress line, the lines with "＋ Add product", Finish disabled with its reason', async () => {
    open();
    expect((await screen.findByTestId('checkout-progress')).textContent).toBe(
      'Products ✓ → Payment → Finish',
    );
    expect(screen.getByTestId('pay-CASH')).toBeTruthy();
    expect(screen.getByTestId('add-product')).toBeTruthy();
    expect(screen.getByTestId('line-quantity-times').textContent).toBe('1 × 12,000 Ks');
    expect((await screen.findByTestId('money-remaining')).textContent).toBe(
      'Remaining to pay: 12,000 Ks',
    );
    const finish = screen.getByTestId('finish-submit') as HTMLButtonElement;
    expect(finish.textContent).toBe('Finish · 12,000 Ks');
    expect(finish.disabled).toBe(true);
    expect(screen.getByText('Take the remaining 12,000 Ks before you finish.')).toBeTruthy();
  });

  it('the title and the page heading name the sale (WCAG 2.4.2)', async () => {
    open();
    await screen.findByTestId('product-sale-header');
    expect(document.querySelector('title')?.textContent).toBe('Product sale');
    expect(screen.getByRole('heading', { level: 1, hidden: true }).textContent).toBe(
      'Product sale',
    );
  });

  it('a sale with no line shows no Finish (FINISH needs a line)', async () => {
    open(saleOf({ ...OPEN, items: [], subtotal_amount: 0, total_amount: 0, remaining_amount: 0 }));
    await screen.findByTestId('product-sale-header');
    expect(screen.queryByTestId('finish-submit')).toBeNull();
  });

  it('a sale just created opens with the product picker', async () => {
    open(OPEN, {}, true);
    expect(await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`)).toBeTruthy();
  });

  it('Scenario: Sell a Pomade — Cash, then "Finish · 12,000 Ks" with the phone empty → the success screen', async () => {
    open(OPEN, {
      [`POST /api/v1/sales/${IDS.SALE}/payments`]: json(201, PAID),
      [`POST /api/v1/sales/${IDS.SALE}/finish`]: json(200, FINISHED),
    });
    fireEvent.click(await screen.findByTestId('pay-CASH'));
    await waitFor(() =>
      expect((screen.getByTestId('finish-submit') as HTMLButtonElement).disabled).toBe(false),
    );
    expect(bodyOf(posts(`/sales/${IDS.SALE}/payments`)[0])).toStrictEqual({
      payment_method_id: IDS.CASH,
      amount: 12_000,
    });
    fireEvent.click(screen.getByTestId('finish-submit'));
    expect(await screen.findByTestId('success-panel')).toBeTruthy();
    expect(screen.getByTestId('success-number').textContent).toBe('B3-2026-OCT-00001');
    expect(screen.getByTestId('success-total').textContent).toBe('12,000 Ks');
    // No late-entry time and no visit member ride on the request.
    expect(bodyOf(posts(`/sales/${IDS.SALE}/finish`)[0])).toStrictEqual({
      expected_total_amount: 12_000,
      customer: null,
    });
    // The stock the sale took out of the shelf: the picker's quantities are read again.
    fireEvent.click(screen.getByTestId('success-next'));
    expect(push).toHaveBeenCalledWith('/today');
  });

  it('a finished product sale opened again is the read-only receipt', async () => {
    open(FINISHED, {
      [`GET /api/v1/sales/${IDS.SALE}/receipt?format=json`]: json(404, problem(404, 'not_found')),
    });
    expect(await screen.findByTestId('finished-sale')).toBeTruthy();
    expect(screen.queryByTestId('add-product')).toBeNull();
  });
});

describe('Cancel sale (owner PL1 = A · AD-RSN-02)', () => {
  const kebab = async () => {
    fireEvent.pointerDown(await screen.findByTestId('sale-more'), {
      button: 0,
      pointerType: 'mouse',
    });
    fireEvent.click(await screen.findByTestId('sale-cancel'));
    return screen.findByRole('alertdialog');
  };

  it('Scenario: Cancel from the screen — the reason is sent and the sale shows as cancelled, read-only', async () => {
    open(OPEN, { [`POST /api/v1/sales/${IDS.SALE}/cancel`]: json(200, CANCELLED) });
    const dialog = await kebab();
    expect(
      within(dialog).getByText('Cancel sale', { selector: 'h2, [role=heading], *' }),
    ).toBeTruthy();
    expect(within(dialog).getByText('Why is this sale cancelled?')).toBeTruthy();
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'Customer changed his mind' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel sale' }));
    expect(await screen.findByTestId('sale-cancelled')).toBeTruthy();
    expect(bodyOf(posts(`/sales/${IDS.SALE}/cancel`)[0])).toStrictEqual({
      reason: 'Customer changed his mind',
    });
    expect(screen.getByText(/^Cancelled /)).toBeTruthy();
    expect(screen.queryByTestId('add-product')).toBeNull();
    expect(screen.queryByTestId('finish-submit')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('a blank reason is not sent (the dialog asks for it)', async () => {
    open(OPEN);
    const dialog = await kebab();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel sale' }));
    expect(
      await within(dialog).findByText(/./, { selector: '[role=alert], [id$=-error]' }),
    ).toBeTruthy();
    expect(posts(`/sales/${IDS.SALE}/cancel`)).toHaveLength(0);
  });

  it('a payment that is not voided refuses (422 payments_exist) and the sale stays open', async () => {
    open(PAID, {
      [`POST /api/v1/sales/${IDS.SALE}/cancel`]: json(422, problem(422, 'payments_exist')),
    });
    const dialog = await kebab();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Mistake' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel sale' }));
    expect(await screen.findByText('This sale has payments — void them first.')).toBeTruthy();
    expect(screen.getByTestId('product-sale-header')).toBeTruthy();
  });

  it('no mark_incomplete → no kebab', async () => {
    open(saleOf({ ...OPEN, actions: { ...OPEN.actions, mark_incomplete: false } }));
    await screen.findByTestId('product-sale-header');
    expect(screen.queryByTestId('sale-more')).toBeNull();
  });

  it('Myanmar texts', async () => {
    routeFetch(fetchMock, { ...BASE, [SALE]: json(200, OPEN) });
    renderPos(<SaleScreen id={IDS.SALE} />, { locale: 'my' });
    expect((await screen.findByTestId('checkout-progress')).textContent).toBe(
      'ပစ္စည်း ✓ → ငွေယူ → ပြီးပြီ',
    );
    expect(
      within(screen.getByTestId('product-sale-header')).getByText('ပစ္စည်း အရောင်း'),
    ).toBeTruthy();
  });
});
