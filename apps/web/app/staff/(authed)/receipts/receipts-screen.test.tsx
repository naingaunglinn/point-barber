// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type ReceiptListItemDto, receiptListItemSchema } from '@point/shared';

import { IDS } from '../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';

// add-receipts-list-lookup tasks 4.2 / 4.3 — sales-checkout spec "Sales › Receipts shows the day's receipts and
// finds one by number": the day's list from `GET /v1/receipts` (Today by default, the chips, the date field
// today − 7 … today), the rows without an amount, "Load more", the states, and the "Receipt number" search.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/receipts',
  useSearchParams: () => new URLSearchParams(),
}));
const { ReceiptsScreen } = await import('./receipts-screen');

const TODAY = `GET /api/v1/receipts?branch_id=${IDS.B3}&date=2026-10-05&limit=25`;
const YESTERDAY = `GET /api/v1/receipts?branch_id=${IDS.B3}&date=2026-10-04&limit=25`;
const SALE_1 = '0199a3f2-0000-7000-8006-000000000001';
const SALE_2 = '0199a3f2-0000-7000-8006-000000000002';
const REFUND = '0199a3f2-0000-7000-800b-000000000001';

const row = (overrides: Partial<ReceiptListItemDto>): ReceiptListItemDto =>
  receiptListItemSchema.parse({
    kind: 'sale',
    number: 'B3-2026-OCT-00001',
    sale_id: SALE_1,
    refund_id: null,
    issued_at: '2026-10-05T10:42:00+06:30',
    barbers: ['Ko Aung'],
    ...overrides,
  });
const MORNING = [
  row({
    number: 'B3-2026-OCT-00002',
    sale_id: SALE_2,
    issued_at: '2026-10-05T11:20:00+06:30',
    barbers: ['Ko Min'],
  }),
  row({}),
  row({ kind: 'refund', number: 'B3-RF-2026-OCT-00001', refund_id: REFUND }),
];
const page = (items: readonly ReceiptListItemDto[], next_cursor: string | null = null) =>
  json(200, { items, next_cursor, total: null });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('Sales › Receipts — the list', () => {
  it('Scenario: Ko Min opens Receipts — three rows, Today selected, no amount on screen', async () => {
    routeFetch(fetchMock, { [TODAY]: page(MORNING) });
    renderPos(<ReceiptsScreen />);
    const rows = await screen.findAllByRole('link');
    expect(rows.map((link) => link.textContent)).toStrictEqual([
      'B3-2026-OCT-0000211:20 AMKo Min',
      'B3-2026-OCT-0000110:42 AMKo Aung',
      'B3-RF-2026-OCT-00001Refund10:42 AMKo Aung',
    ]);
    expect(screen.getByRole('button', { name: 'Today' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Yesterday' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByTestId('receipts').textContent).not.toMatch(/\d,\d{3}|Ks/);
    expect(document.title).toBe('Receipts');
  });

  it('Scenario: Yesterday — the list is read with date=2026-10-04', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING),
      [YESTERDAY]: page([row({ number: 'B3-2026-OCT-00000', sale_id: SALE_2 })]),
    });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    await waitFor(() => expect(urls()).toContain(YESTERDAY.replace('GET ', '')));
    expect((await screen.findAllByRole('link')).map((link) => link.textContent)).toStrictEqual([
      'B3-2026-OCT-0000010:42 AMKo Aung',
    ]);
    expect(screen.getByRole('button', { name: 'Yesterday' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    // Today again.
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(await screen.findAllByRole('link')).toHaveLength(3);
  });

  it('the date field refuses 27/Sep/2026 and 06/Oct/2026 (outside today − 7 … today) and takes 28/Sep/2026', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING),
      [`GET /api/v1/receipts?branch_id=${IDS.B3}&date=2026-09-28&limit=25`]: page([]),
    });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    const date = screen.getByRole('textbox', { name: 'Date' });
    for (const text of ['27/Sep/2026', '06/Oct/2026']) {
      fireEvent.change(date, { target: { value: text } });
      fireEvent.blur(date);
      expect(await screen.findByText(/valid date|not a valid|outside/i)).toBeTruthy();
    }
    expect(urls().some((url) => url.includes('2026-09-27') || url.includes('2026-10-06'))).toBe(
      false,
    );
    fireEvent.change(date, { target: { value: '28/Sep/2026' } });
    fireEvent.blur(date);
    await waitFor(() => expect(urls().some((url) => url.includes('date=2026-09-28'))).toBe(true));
  });

  it('"Load more" reads the next 25 with the cursor and adds them below', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING.slice(0, 2), 'cursor-1'),
      [`${TODAY}&cursor=cursor-1`]: page(MORNING.slice(2)),
    });
    renderPos(<ReceiptsScreen />);
    expect(await screen.findAllByRole('link')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(3));
    // The last page has no next cursor: no button.
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('Scenario: No receipt yet — the empty state', async () => {
    routeFetch(fetchMock, { [TODAY]: page([]) });
    renderPos(<ReceiptsScreen />);
    expect(await screen.findByText('No receipts on this day')).toBeTruthy();
    expect(screen.getByText('Finished sales of the branch appear here.')).toBeTruthy();
  });

  it('the list fails — the error state with the error ID; Retry loads again', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      [TODAY]: () => {
        calls += 1;
        return calls === 1 ? json(500, problem(500, 'internal_error')) : page(MORNING);
      },
    });
    renderPos(<ReceiptsScreen />);
    expect(await screen.findByText(/0199a3f2/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findAllByRole('link')).toHaveLength(3);
  });

  it('loading shows the skeleton, not the empty state', () => {
    routeFetch(fetchMock, { [TODAY]: new Promise<Response>(() => undefined) as never });
    renderPos(<ReceiptsScreen />);
    expect(screen.getByTestId('receipts-loading')).toBeTruthy();
    expect(screen.queryByText('No receipts on this day')).toBeNull();
  });

  it('in Myanmar the labels are the Myanmar ones', async () => {
    routeFetch(fetchMock, { [TODAY]: page(MORNING) });
    renderPos(<ReceiptsScreen />, { locale: 'my' });
    await screen.findAllByRole('link');
    expect(screen.getByRole('button', { name: 'ယနေ့' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'မနေ့က' })).toBeTruthy();
    expect(document.title).toBe('ဘောက်ချာများ');
  });
});

describe('Sales › Receipts — the number search (P4.RCP.03)', () => {
  const LOOKUP = '/api/v1/receipts/lookup?number=';
  const found = (over: object) =>
    json(200, {
      kind: 'sale',
      sale_id: SALE_1,
      refund_id: null,
      number: 'B3-2026-OCT-00001',
      branch_id: IDS.B3,
      ...over,
    });

  it('Scenario: Find by number — small letters, normalised, the sale receipt opens', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING),
      [`GET ${LOOKUP}B3-2026-OCT-00001`]: found({}),
    });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    const box = screen.getByPlaceholderText('Receipt number');
    fireEvent.change(box, { target: { value: ' b3-၂၀၂၆-oct-၀၀၀၀၁ ' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/receipts/sale/${SALE_1}`));
  });

  it('a refund number opens the refund receipt', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING),
      [`GET ${LOOKUP}B3-RF-2026-OCT-00001`]: found({
        kind: 'refund',
        refund_id: REFUND,
        number: 'B3-RF-2026-OCT-00001',
      }),
    });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    const box = screen.getByPlaceholderText('Receipt number');
    fireEvent.change(box, { target: { value: 'B3-RF-2026-OCT-00001' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/receipts/refund/${REFUND}`));
  });

  it('Scenario: A number that is not found — the message under the field, the list stays', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING),
      [`GET ${LOOKUP}B3-2026-OCT-00009`]: json(404, problem(404, 'not_found')),
    });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    const box = screen.getByPlaceholderText('Receipt number');
    fireEvent.change(box, { target: { value: 'B3-2026-OCT-00009' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByTestId('receipt-not-found')).toBeTruthy();
    expect(screen.getByText('No receipt with this number at your branches.')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getAllByRole('link')).toHaveLength(3);
    // Typing again clears the message.
    fireEvent.change(box, { target: { value: 'B3-2026-OCT-0000' } });
    expect(screen.queryByTestId('receipt-not-found')).toBeNull();
  });

  it('nothing typed makes no request', async () => {
    routeFetch(fetchMock, { [TODAY]: page(MORNING) });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    fireEvent.keyDown(screen.getByPlaceholderText('Receipt number'), { key: 'Enter' });
    expect(urls().filter((url) => url.includes('lookup'))).toStrictEqual([]);
  });

  it('a failed lookup shows the error alert, not "not found"', async () => {
    routeFetch(fetchMock, {
      [TODAY]: page(MORNING),
      [`GET ${LOOKUP}B3-2026-OCT-00001`]: json(500, problem(500, 'internal_error')),
    });
    renderPos(<ReceiptsScreen />);
    await screen.findAllByRole('link');
    const box = screen.getByPlaceholderText('Receipt number');
    fireEvent.change(box, { target: { value: 'B3-2026-OCT-00001' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/Something went wrong/)).toBeTruthy();
    expect(screen.queryByTestId('receipt-not-found')).toBeNull();
  });
});
