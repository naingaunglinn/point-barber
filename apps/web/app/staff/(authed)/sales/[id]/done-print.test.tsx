// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type ShellBridge, SaleStatus } from '@point/shared';

import { IDS, meOf, saleOf } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';

// add-android-shell task 4.3 and 4.5 (spec "The Finish step and the success screen" · "Auto-print prints once
// after FINISH when the setting is on" · "The finished sale's page … keeps Print receipt"): the success screen
// and the reopened sale carry Print receipt in the Android app and the hint elsewhere; auto-print happens on
// the success screen only, only with the setting on and a printer chosen.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => `/sales/${IDS.SALE}`,
  useSearchParams: () => new URLSearchParams(),
}));
const shellRef = vi.hoisted(() => ({ current: null as ShellBridge | null }));
vi.mock('../../../../../lib/shell/get-shell', () => ({ getShell: () => shellRef.current }));
const { Finished } = await import('./done');

const print = vi.fn<ShellBridge['print']>();
const fetchMock = vi.fn<typeof fetch>();
const SALE = `/api/v1/sales/${IDS.SALE}/receipt`;
const routes = {
  [`GET ${SALE}?format=png`]: new Response(new Blob([new Uint8Array([1, 2, 3])])),
  [`GET ${SALE}?format=pdf`]: new Response(new Blob(['%PDF'])),
};
const finished = saleOf({ status: SaleStatus.FINISHED });
const auto = (on: boolean) => meOf({ settings: { 'receipt.auto_print': on } });

beforeEach(() => {
  fetchMock.mockReset();
  print.mockReset();
  print.mockResolvedValue(undefined);
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  localStorage.setItem('point.printer', JSON.stringify({ name: 'BT-58', address: 'AA' }));
  shellRef.current = {
    capabilities: () => ({ print: { bluetooth: true }, client: 'android-shell' }),
    print,
    openExternal: () => Promise.resolve(),
    onDeepLink: () => () => undefined,
  };
  routeFetch(fetchMock, routes);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-android-shell · the sale screens', () => {
  it('Scenario: Print in the Android app — Print receipt next to View / share PDF, no hint', async () => {
    renderPos(<Finished sale={finished} justFinished />, { me: auto(false) });
    expect(await screen.findByTestId('print-receipt')).toBeTruthy();
    expect(screen.getByTestId('success-share')).toBeTruthy();
    expect(screen.queryByTestId('print-hint')).toBeNull();
  });

  it('Scenario: On an iPhone or a laptop — the hint and no button', async () => {
    shellRef.current = null;
    renderPos(<Finished sale={finished} justFinished />);
    expect((await screen.findByTestId('print-hint')).textContent).toBe(
      'To print, open this sale on an Android phone',
    );
    expect(screen.queryByTestId('print-receipt')).toBeNull();
  });

  it('Scenario: Auto-print on — the receipt prints once after FINISH', async () => {
    renderPos(<Finished sale={finished} justFinished />, { me: auto(true) });
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('Scenario: Auto-print on, the sale reopened — nothing prints, the button stays', async () => {
    renderPos(<Finished sale={finished} justFinished={false} />, { me: auto(true) });
    expect(await screen.findByTestId('print-receipt')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(print).not.toHaveBeenCalled();
  });

  it('Scenario: The default (auto-print off) prints nothing without a tap', async () => {
    renderPos(<Finished sale={finished} justFinished />, { me: auto(false) });
    await screen.findByTestId('print-receipt');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(print).not.toHaveBeenCalled();
  });
});
