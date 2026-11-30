// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IDS, receiptOf } from '../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';

// add-receipts-list-lookup task 4.4 — sales-checkout spec "A receipt opened from the list shows it and offers
// the PDF to any staff member": the page reads only the two receipt endpoints (never `GET /v1/sales/{id}`), shows
// the receipt with its amounts, "View / share PDF" opens the stored file, a 404 is the not-found state.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/receipts/sale/${IDS.SALE}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { ReceiptPage } = await import('./receipt-page');

const REFUND = '0199a3f2-0000-7000-800b-000000000001';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const pdfFile = () =>
  new Response(new Blob(['%PDF']), { headers: { 'Content-Type': 'application/pdf' } });
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('/receipts/sale/[id]', () => {
  const SALE = `/api/v1/sales/${IDS.SALE}/receipt`;

  it("Scenario: A colleague opens Ko Aung's receipt — the receipt with its amounts, no sale read", async () => {
    routeFetch(fetchMock, {
      [`GET ${SALE}?format=json`]: json(
        200,
        receiptOf({
          payments: [{ method: 'KBZPay', amount: 12_000, reference: 'KBZ0001234591' }],
          change_returned: { amount: 2_000, refund_receipt_number: 'B3-RF-2026-OCT-00001' },
        }),
      ),
      [`GET ${SALE}?format=pdf`]: pdfFile(),
    });
    renderPos(<ReceiptPage kind="sale" id={IDS.SALE} />);
    expect(await screen.findByText('B3-2026-OCT-00001')).toBeTruthy();
    const page = screen.getByTestId('receipt-page');
    expect(page.textContent).toContain('Ko Aung');
    expect(page.textContent).toContain('Haircut');
    expect(page.textContent).toContain('10,000 Ks');
    expect(page.textContent).toContain('12,000 Ks');
    expect(page.textContent).toContain('B3-RF-2026-OCT-00001');
    expect(document.title).toBe('B3-2026-OCT-00001');
    // Never the sale itself — a colleague has no `sale.view`.
    expect(urls().some((url) => url === `/api/v1/sales/${IDS.SALE}`)).toBe(false);
  });

  it('Scenario: The PDF is the stored one — loaded with the page, opened in the tap itself', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    URL.createObjectURL = vi.fn(() => 'blob:receipt');
    URL.revokeObjectURL = vi.fn();
    routeFetch(fetchMock, {
      [`GET ${SALE}?format=json`]: json(200, receiptOf()),
      [`GET ${SALE}?format=pdf`]: pdfFile(),
    });
    renderPos(<ReceiptPage kind="sale" id={IDS.SALE} />);
    const share = (await screen.findByRole('button', {
      name: 'View / share PDF',
    })) as HTMLButtonElement;
    await waitFor(() => expect(share.disabled).toBe(false));
    fireEvent.click(share);
    expect(open).toHaveBeenCalledWith('blob:receipt', '_blank', 'noopener');
    expect(urls().filter((url) => url.endsWith('format=pdf'))).toHaveLength(1);
  });

  it('Scenario: A link of another branch — the not-found state', async () => {
    routeFetch(fetchMock, { [`GET ${SALE}?format=json`]: json(404, problem(404, 'not_found')) });
    renderPos(<ReceiptPage kind="sale" id={IDS.SALE} />);
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(screen.queryByTestId('receipt-page')).toBeNull();
  });

  it('a server error is the error state with Retry, not the not-found state', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      [`GET ${SALE}?format=json`]: () => {
        calls += 1;
        return calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, receiptOf());
      },
      [`GET ${SALE}?format=pdf`]: pdfFile(),
    });
    renderPos(<ReceiptPage kind="sale" id={IDS.SALE} />);
    expect(await screen.findByText(/0199a3f2/)).toBeTruthy();
    expect(screen.queryByTestId('refused-page')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('receipt-page')).toBeTruthy();
  });
});

describe('/receipts/refund/[id]', () => {
  const RF = `/api/v1/refunds/${REFUND}/receipt`;

  it('Scenario: A refund receipt — "Refund", its number, the original number and 2,000 Ks', async () => {
    routeFetch(fetchMock, {
      [`GET ${RF}?format=json`]: json(
        200,
        receiptOf({
          kind: 'refund',
          number: 'B3-RF-2026-OCT-00001',
          original_number: 'B3-2026-OCT-00001',
          lines: [],
          subtotal_amount: 2_000,
          total_amount: 2_000,
          payments: [],
        }),
      ),
      [`GET ${RF}?format=pdf`]: pdfFile(),
    });
    renderPos(<ReceiptPage kind="refund" id={REFUND} />);
    expect(await screen.findByText('B3-RF-2026-OCT-00001')).toBeTruthy();
    const page = screen.getByTestId('receipt-page');
    expect(page.textContent).toContain('Refund');
    expect(page.textContent).toContain('B3-2026-OCT-00001');
    expect(page.textContent).toContain('2,000 Ks');
    expect(urls().some((url) => url.startsWith('/api/v1/sales/'))).toBe(false);
  });

  it('a refund of another branch is the not-found state', async () => {
    routeFetch(fetchMock, { [`GET ${RF}?format=json`]: json(404, problem(404, 'not_found')) });
    renderPos(<ReceiptPage kind="refund" id={REFUND} />);
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });
});
