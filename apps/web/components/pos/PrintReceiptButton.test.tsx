// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpStatus, type ShellBridge, ShellPrintError } from '@point/shared';

import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';

// add-android-shell task 4.3 and 4.5 (spec "Print sends the stored receipt image to the chosen printer" · "A
// printer error never blocks the sale" · "Auto-print prints once after FINISH …" · owner AS7 / AS8): the
// button only where the shell can print, the hint elsewhere, the stored PNG as base64 to the chosen printer,
// the picker first when none is chosen, the warning with Retry / Print later, and one auto-print.
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/sales/x',
  useSearchParams: () => new URLSearchParams(),
}));
const shellRef = vi.hoisted(() => ({ current: null as ShellBridge | null }));
vi.mock('../../lib/shell/get-shell', () => ({ getShell: () => shellRef.current }));
const { PrintReceiptButton } = await import('./PrintReceiptButton');
const { PrintHint } = await import('./PrintHint');
const { PRINTER_KEY } = await import('../../lib/shell/printer');

const SALE = IDS.SALE;
const PNG = `GET /api/v1/sales/${SALE}/receipt?format=png`;
const fetchMock = vi.fn<typeof fetch>();
const print = vi.fn<ShellBridge['print']>();
const png = () => new Response(new Uint8Array([137, 80, 78, 71]), { status: HttpStatus.OK });
const BT58 = { name: 'BT-58', address: '00:11:22:33:44:55' };

const shellOf = (bluetooth: boolean): ShellBridge => ({
  capabilities: () => ({ print: { bluetooth }, client: 'android-shell' }),
  print,
  openExternal: () => Promise.resolve(),
  onDeepLink: () => () => undefined,
});

beforeEach(() => {
  fetchMock.mockReset();
  print.mockReset();
  print.mockResolvedValue(undefined);
  nav.push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  shellRef.current = shellOf(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const choose = () => localStorage.setItem(PRINTER_KEY, JSON.stringify(BT58));

describe('add-android-shell · Print receipt', () => {
  it('Scenario: In Chrome there is no button and the hint shows', () => {
    shellRef.current = null;
    routeFetch(fetchMock, {});
    renderPos(
      <>
        <PrintReceiptButton target={{ saleId: SALE }} />
        <PrintHint />
      </>,
    );
    expect(screen.queryByTestId('print-receipt')).toBeNull();
    expect(screen.getByTestId('print-hint').textContent).toBe(
      'To print, open this sale on an Android phone',
    );
  });

  it('Scenario: In the Android app the button shows and the hint does not', () => {
    routeFetch(fetchMock, {});
    renderPos(
      <>
        <PrintReceiptButton target={{ saleId: SALE }} />
        <PrintHint />
      </>,
    );
    expect(screen.getByTestId('print-receipt').textContent).toBe('Print receipt');
    expect(screen.queryByTestId('print-hint')).toBeNull();
  });

  it('Scenario: The stored PNG goes to the chosen printer as base64', async () => {
    choose();
    routeFetch(fetchMock, { [PNG]: png() });
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} />);
    fireEvent.click(screen.getByTestId('print-receipt'));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(print).toHaveBeenCalledWith({
      image: btoa(String.fromCodePoint(137, 80, 78, 71)),
      printer: { address: BT58.address },
    });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('Scenario: A refund receipt prints the stored PNG of the refund', async () => {
    choose();
    routeFetch(fetchMock, { 'GET /api/v1/refunds/r-1/receipt?format=png': png() });
    renderPos(<PrintReceiptButton target={{ refundId: 'r-1' }} />);
    fireEvent.click(screen.getByTestId('print-receipt'));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('Scenario: No printer chosen yet — Receipt printer opens first, nothing is fetched or printed', async () => {
    routeFetch(fetchMock, { [PNG]: png() });
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} />);
    fireEvent.click(screen.getByTestId('print-receipt'));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(`/printer?then=print:${SALE}`));
    expect(print).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Scenario: The printer is off — the warning offers Retry and Print later; Retry prints', async () => {
    choose();
    routeFetch(fetchMock, { [PNG]: png() });
    print.mockRejectedValueOnce(new ShellPrintError('not_connected'));
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} />);
    fireEvent.click(screen.getByTestId('print-receipt'));
    const warning = await screen.findByTestId('print-warning');
    expect(warning.textContent).toContain(
      'The receipt could not be printed. The sale is not changed.',
    );
    fireEvent.click(screen.getByTestId('print-retry'));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('print-warning')).toBeNull());
    // The sale was never written to.
    expect(
      fetchMock.mock.calls.every(([, init]) => init?.method === undefined || init.method === 'GET'),
    ).toBe(true);
  });

  it('Scenario: Print later closes the warning and the button stays', async () => {
    choose();
    routeFetch(fetchMock, { [PNG]: png() });
    print.mockRejectedValueOnce(new ShellPrintError('failed'));
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} />);
    fireEvent.click(screen.getByTestId('print-receipt'));
    await screen.findByTestId('print-warning');
    fireEvent.click(screen.getByTestId('print-later'));
    expect(screen.queryByTestId('print-warning')).toBeNull();
    expect(screen.getByTestId('print-receipt')).toBeTruthy();
  });
});

describe('add-android-shell · Auto-print', () => {
  it('Scenario: Auto-print on with a chosen printer prints once', async () => {
    choose();
    routeFetch(fetchMock, { [PNG]: png() });
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} auto />);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('Scenario: Auto-print without a chosen printer prints nothing and does not open the picker', async () => {
    routeFetch(fetchMock, { [PNG]: png() });
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} auto />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(print).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('Scenario: The default prints nothing without a tap', async () => {
    choose();
    routeFetch(fetchMock, { [PNG]: png() });
    renderPos(<PrintReceiptButton target={{ saleId: SALE }} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(print).not.toHaveBeenCalled();
  });
});
