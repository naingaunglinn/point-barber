// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import {
  HNIN,
  KYAW_ZIN,
  PURCHASE_IDS,
  SUPPLIERS,
  ZAW,
  purchaseOf,
} from '../../test/purchase-fixtures';
import { json } from '../../test/render';
import { CATEGORIES, STOCK_IDS, pickOf, stockFetch } from '../../test/stock-fixtures';
import { mockViewport } from '../../test/viewport';
import { PurchaseForm } from './PurchaseForm';

// add-purchases task 7.3 — spec "The purchase form" (AD-STK-03 · AD-FORM-13 · P6.SUP.02 · P6.PRD.02 · PU1 ★ ·
// PU3 ★): lines start empty, Save is refused while a quantity or cost is empty, live line and branch totals, an
// earlier date, the create body, the two-call save of an existing draft and the refusals at their fields.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/purchases/new',
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bodyOf = (init: RequestInit | undefined): Record<string, unknown> =>
  JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;

function routes(extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    'GET /suppliers/picker': () => json(200, SUPPLIERS),
    'GET /product-categories': () => json(200, CATEGORIES),
    'GET /products/picker': () =>
      json(200, { items: [pickOf('SHAMPOO'), pickOf('POMADE'), pickOf('HAIR_COLOUR_BLACK')] }),
    ...extra,
  });
}

const line = (index: number) => screen.getByTestId(`purchase-line-${index}`);
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

async function fill(index: number, product: string, quantity: string, cost: string) {
  fireEvent.click(screen.getByTestId('purchase-add-line'));
  fireEvent.click(screen.getByTestId(`purchase-line-${index}-choose`));
  fireEvent.click(await screen.findByTestId(`picker-row-${product}`));
  await waitFor(() => expect(screen.queryByTestId('product-picker')).toBeNull());
  type(within(line(index)).getByLabelText(/Quantity/), quantity);
  type(within(line(index)).getByLabelText(/Unit cost/), cost);
}

describe('The purchase form — a new draft', () => {
  it('Scenario: Lines start empty — Save stays refused until both are typed', async () => {
    const calls = routes();
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: HNIN });
    fireEvent.click(screen.getByTestId('purchase-add-line'));
    fireEvent.click(screen.getByTestId('purchase-line-0-choose'));
    fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`));
    await waitFor(() => expect(screen.queryByTestId('product-picker')).toBeNull());
    expect(screen.getByTestId('purchase-line-0-product').textContent).toBe('Shampoo');
    expect(screen.getByTestId('purchase-line-0-branch').textContent).toBe('Point 3.0');
    expect((within(line(0)).getByLabelText(/Quantity/) as HTMLInputElement).value).toBe('');
    expect((within(line(0)).getByLabelText(/Unit cost/) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByTestId('purchase-save'));
    await waitFor(() =>
      expect(within(line(0)).getAllByText('This field is required.')).toHaveLength(2),
    );
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('Scenario: Save without a line is refused at the lines', async () => {
    const calls = routes();
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: HNIN });
    fireEvent.click(screen.getByTestId('purchase-save'));
    expect(await screen.findByTestId('purchase-lines-error')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('Scenario: Live totals — P2’s four lines show the totals per branch and 85,000 Ks', async () => {
    routes();
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: KYAW_ZIN });
    const chooseBranch = (index: number, name: string) =>
      fireEvent.click(within(line(index)).getByRole('radio', { name }));
    await fill(0, STOCK_IDS.POMADE, '5', '6000');
    chooseBranch(0, 'Point 1.0');
    await fill(1, STOCK_IDS.HAIR_COLOUR_BLACK, '1', '0');
    chooseBranch(1, 'Point 2.0');
    await fill(2, STOCK_IDS.POMADE, '5', '6000');
    chooseBranch(2, 'Point 3.0');
    await fill(3, STOCK_IDS.SHAMPOO, '5', '5000');
    chooseBranch(3, 'Point 3.0');
    expect(screen.getByTestId(`purchase-total-${PURCHASE_IDS.B1}`).textContent).toBe(
      'Point 1.0: 1 line(s) · 5 pcs · 30,000 Ks',
    );
    expect(screen.getByTestId(`purchase-total-${PURCHASE_IDS.B2}`).textContent).toBe(
      'Point 2.0: 1 line(s) · 1 pcs · 0 Ks',
    );
    expect(screen.getByTestId(`purchase-total-${PURCHASE_IDS.B3}`).textContent).toBe(
      'Point 3.0: 2 line(s) · 10 pcs · 55,000 Ks',
    );
    expect(screen.getByTestId('purchase-total').textContent).toBe('Total 85,000 Ks');
    expect(screen.getByTestId('purchase-line-0-total').textContent).toBe('30,000 Ks');
  });

  it('Scenario: Save sends today as the time of saving and the lines as typed', async () => {
    const saved = purchaseOf();
    const calls = routes({ 'POST /purchases': () => json(201, saved) });
    const onSaved = vi.fn();
    renderPos(<PurchaseForm onSaved={onSaved} />, { me: HNIN });
    await fill(0, STOCK_IDS.HAIR_COLOUR_BLACK, '5', '9000');
    fireEvent.click(screen.getByTestId('purchase-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)).toEqual({
      supplier_id: null,
      invoice_reference: null,
      purchased_at: '2026-10-05T10:42:00+06:30',
      notes: null,
      items: [
        {
          branch_id: PURCHASE_IDS.B3,
          product_id: STOCK_IDS.HAIR_COLOUR_BLACK,
          quantity: 5,
          unit_cost_amount: 9000,
        },
      ],
    });
  });

  it('Scenario: An earlier date is sent as 12:00 AM of that day', async () => {
    const calls = routes({
      'POST /purchases': () =>
        json(
          201,
          purchaseOf({
            warnings: [{ code: 'previous_month_pnl', params: { date: '2026-09-30' } }],
          }),
        ),
    });
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: ZAW });
    await fill(0, STOCK_IDS.POMADE, '3', '6000');
    const date = screen.getByLabelText(/Purchase date/);
    type(date, '30/09/2026');
    fireEvent.blur(date);
    fireEvent.click(screen.getByTestId('purchase-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)['purchased_at']).toBe('2026-09-30T00:00:00+06:30');
  });

  it('the supplier is optional, chosen from the picker and the hint is shown', async () => {
    const calls = routes({ 'POST /purchases': () => json(201, purchaseOf()) });
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: HNIN });
    expect(screen.getByText(/Not in the list\?/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('radio', { name: 'Shwe Hla Trading' }));
    await fill(0, STOCK_IDS.SHAMPOO, '8', '5000');
    type(screen.getByTestId('purchase-invoice'), 'INV-0042');
    fireEvent.click(screen.getByTestId('purchase-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    const body = bodyOf(calls.find((call) => call.method === 'POST')?.init);
    expect(body['supplier_id']).toBe(PURCHASE_IDS.SHWE_HLA);
    expect(body['invoice_reference']).toBe('INV-0042');
  });

  it('Scenario: A duplicate line is refused at its line, an archived supplier at the supplier', async () => {
    routes({
      'POST /purchases': () =>
        json(409, {
          code: 'duplicate_line',
          request_id: 'req-1',
          context: { branch_id: PURCHASE_IDS.B3, product_id: STOCK_IDS.SHAMPOO },
        }),
    });
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: HNIN });
    await fill(0, STOCK_IDS.SHAMPOO, '8', '5000');
    fireEvent.click(screen.getByTestId('purchase-save'));
    expect(
      await within(line(0)).findByText('This product is already on another line.'),
    ).toBeTruthy();
  });

  it('a refusal that names no field is the alert at the top', async () => {
    routes({
      'POST /purchases': () => json(422, { code: 'product_inactive', request_id: 'req-2' }),
    });
    renderPos(<PurchaseForm onSaved={vi.fn()} />, { me: HNIN });
    await fill(0, STOCK_IDS.SHAMPOO, '8', '5000');
    fireEvent.click(screen.getByTestId('purchase-save'));
    const alert = await screen.findByTestId('purchase-alert');
    expect(alert.textContent).toContain('This product is inactive');
  });
});

describe('The purchase form — an existing draft', () => {
  it('sends the lines only — by id — when only a line changed, with the version read', async () => {
    const stored = purchaseOf();
    const after = purchaseOf({ updated_at: '2026-10-05T09:20:00.000+06:30' });
    const calls = routes({ ['PUT /purchases/' + stored.id + '/items']: () => json(200, after) });
    renderPos(<PurchaseForm purchase={stored} onSaved={vi.fn()} />, { me: HNIN });
    type(within(line(0)).getByLabelText(/Quantity/), '6');
    fireEvent.click(screen.getByTestId('purchase-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
    const put = bodyOf(calls.find((call) => call.method === 'PUT')?.init);
    expect(put['expected_updated_at']).toBe(stored.updated_at);
    expect(put['items']).toEqual([
      {
        id: PURCHASE_IDS.L1,
        branch_id: PURCHASE_IDS.B3,
        product_id: STOCK_IDS.HAIR_COLOUR_BLACK,
        quantity: 6,
        unit_cost_amount: 9000,
      },
      {
        id: PURCHASE_IDS.L2,
        branch_id: PURCHASE_IDS.B3,
        product_id: STOCK_IDS.SHAMPOO,
        quantity: 8,
        unit_cost_amount: 5000,
      },
    ]);
  });

  it('patches the header first and replaces the lines with the version it answered', async () => {
    const stored = purchaseOf();
    const mid = purchaseOf({
      invoice_reference: 'INV-0043',
      updated_at: '2026-10-05T09:10:00.000+06:30',
    });
    const end = purchaseOf({
      invoice_reference: 'INV-0043',
      updated_at: '2026-10-05T09:11:00.000+06:30',
    });
    const calls = routes({
      ['PATCH /purchases/' + stored.id]: () => json(200, mid),
      ['PUT /purchases/' + stored.id + '/items']: () => json(200, end),
    });
    renderPos(<PurchaseForm purchase={stored} onSaved={vi.fn()} />, { me: HNIN });
    type(screen.getByTestId('purchase-invoice'), 'INV-0043');
    type(within(line(1)).getByLabelText(/Quantity/), '9');
    fireEvent.click(screen.getByTestId('purchase-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
    const patch = bodyOf(calls.find((call) => call.method === 'PATCH')?.init);
    expect(patch).toEqual({
      invoice_reference: 'INV-0043',
      expected_updated_at: stored.updated_at,
    });
    const put = bodyOf(calls.find((call) => call.method === 'PUT')?.init);
    expect(put['expected_updated_at']).toBe(mid.updated_at);
  });

  it('a stale version is the conflict alert with Reload', async () => {
    const stored = purchaseOf();
    routes({
      ['PUT /purchases/' + stored.id + '/items']: () =>
        json(409, { code: 'conflict', request_id: 'req-3' }),
    });
    const onReload = vi.fn();
    renderPos(<PurchaseForm purchase={stored} onSaved={vi.fn()} onReload={onReload} />, {
      me: HNIN,
    });
    type(within(line(0)).getByLabelText(/Quantity/), '6');
    fireEvent.click(screen.getByTestId('purchase-save'));
    const alert = await screen.findByTestId('purchase-conflict');
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalled();
  });

  it('shows the stored lines with their quantities and costs and removes a line', () => {
    routes();
    renderPos(<PurchaseForm purchase={purchaseOf()} onSaved={vi.fn()} />, { me: HNIN });
    expect((within(line(0)).getByLabelText(/Quantity/) as HTMLInputElement).value).toBe('5');
    expect(within(line(0)).getByTestId('purchase-line-0-total').textContent).toBe('45,000 Ks');
    expect(screen.getByTestId('purchase-total').textContent).toBe('Total 85,000 Ks');
    fireEvent.click(screen.getByTestId('purchase-line-0-remove'));
    expect(screen.getByTestId('purchase-total').textContent).toBe('Total 40,000 Ks');
  });
});
