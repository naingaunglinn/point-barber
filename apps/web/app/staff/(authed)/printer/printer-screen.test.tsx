// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type ShellBridge, ShellPrintError } from '@point/shared';

import { IDS } from '../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';

// add-android-shell task 4.4 (spec "The Receipt printer page lists the paired printers and remembers the
// choice" · owner AS5 / AS6 / AS7): the paired devices by name with Choose, "Printer: <name>" kept on the phone,
// the refused permission with Open settings, Chrome's unavailable page, and the waiting receipt printed after
// the choice.
const nav = vi.hoisted(() => ({ back: vi.fn(), query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: nav.back }),
  usePathname: () => '/printer',
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const shellRef = vi.hoisted(() => ({ current: null as ShellBridge | null }));
vi.mock('../../../../lib/shell/get-shell', () => ({ getShell: () => shellRef.current }));
const { PrinterScreen } = await import('./printer-screen');
const { readPrinter } = await import('../../../../lib/shell/printer');

const BT58 = { name: 'BT-58', address: '00:11:22:33:44:55' };
const HEADSET = { name: 'Headset', address: 'AA:BB:CC:DD:EE:FF' };
const listPrinters = vi.fn<NonNullable<ShellBridge['listPrinters']>>();
const openSettings = vi.fn<NonNullable<ShellBridge['openSettings']>>();
const print = vi.fn<ShellBridge['print']>();
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  nav.back.mockReset();
  nav.query = '';
  listPrinters.mockReset();
  listPrinters.mockResolvedValue([BT58, HEADSET]);
  openSettings.mockReset();
  openSettings.mockResolvedValue(undefined);
  print.mockReset();
  print.mockResolvedValue(undefined);
  shellRef.current = {
    capabilities: () => ({ print: { bluetooth: true }, client: 'android-shell' }),
    print,
    openExternal: () => Promise.resolve(),
    onDeepLink: () => () => undefined,
    listPrinters,
    openSettings,
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-android-shell · Receipt printer', () => {
  it('Scenario: Choosing the shop printer — both names listed, "Printer: BT-58" shown and kept', async () => {
    routeFetch(fetchMock, {});
    renderPos(<PrinterScreen />);
    const list = await screen.findByTestId('printer-list');
    expect(list.textContent).toContain('BT-58');
    expect(list.textContent).toContain('Headset');
    fireEvent.click(screen.getByTestId(`printer-choose-${BT58.address}`));
    expect((await screen.findByTestId('printer-current')).textContent).toBe('Printer: BT-58');
    expect(readPrinter()).toStrictEqual(BT58);
  });

  it('Scenario: A printer chosen earlier is shown on opening', async () => {
    localStorage.setItem('point.printer', JSON.stringify(BT58));
    routeFetch(fetchMock, {});
    renderPos(<PrinterScreen />);
    expect((await screen.findByTestId('printer-current')).textContent).toBe('Printer: BT-58');
  });

  it('Scenario: The permission is refused — the message with Open settings and no list', async () => {
    listPrinters.mockRejectedValue(new ShellPrintError('permission'));
    routeFetch(fetchMock, {});
    renderPos(<PrinterScreen />);
    const box = await screen.findByTestId('printer-permission');
    expect(box.textContent).toContain('Allow Nearby devices');
    expect(screen.queryByTestId('printer-list')).toBeNull();
    fireEvent.click(screen.getByTestId('printer-open-settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('Scenario: In Chrome the page says printing is unavailable and asks nothing', () => {
    shellRef.current = null;
    routeFetch(fetchMock, {});
    renderPos(<PrinterScreen />);
    expect(screen.getByText('Receipt printing is only available in the Android app.')).toBeTruthy();
    expect(listPrinters).not.toHaveBeenCalled();
  });

  it('Scenario: A receipt is waiting — choosing the printer prints it and goes back', async () => {
    nav.query = `then=print:${IDS.SALE}`;
    routeFetch(fetchMock, {
      [`GET /api/v1/sales/${IDS.SALE}/receipt?format=png`]: new Response(
        new Blob([new Uint8Array([1, 2, 3])]),
      ),
    });
    renderPos(<PrinterScreen />);
    await screen.findByTestId('printer-list');
    fireEvent.click(screen.getByTestId(`printer-choose-${BT58.address}`));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(print.mock.calls[0]?.[0].printer).toStrictEqual({ address: BT58.address });
    await waitFor(() => expect(nav.back).toHaveBeenCalledTimes(1));
  });
});
