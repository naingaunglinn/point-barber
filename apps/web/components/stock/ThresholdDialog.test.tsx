// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mockViewport } from '../../test/viewport';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { HNIN, STOCK_IDS, levelOf, stockFetch } from '../../test/stock-fixtures';

// add-stock-levels-usage task 6.4 — `ThresholdDialog` (spec "A branch's manager overrides the low-stock
// threshold" · design D14): `expected_updated_at` from the row, "Use product default" sends null, a 409
// `conflict` shows the alert with Reload.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => new URLSearchParams(),
}));
const { ThresholdDialog } = await import('./ThresholdDialog');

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

const PATH = `/stock-levels/${STOCK_IDS.B3}/${STOCK_IDS.POMADE}`;
const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));

describe('ThresholdDialog', () => {
  it('Scenario: Pomade at B3 to 6 — sends the number with the row’s updated_at', async () => {
    const level = levelOf('POMADE');
    const calls = stockFetch(fetchMock, { [`PATCH ${PATH}`]: () => json(200, level) });
    const onClose = vi.fn();
    renderPos(<ThresholdDialog level={level} onClose={onClose} />, { me: HNIN });
    fireEvent.click(screen.getByTestId('threshold-default'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '6' } });
    fireEvent.click(screen.getByTestId('threshold-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodyOf(calls[0]?.init)).toStrictEqual({
      low_stock_threshold: 6,
      expected_updated_at: level.updated_at,
    });
  });

  it('Scenario: Back to the product default — sends null', async () => {
    const level = levelOf('POMADE', { low_stock_threshold: 6, effective_threshold: 6 });
    const calls = stockFetch(fetchMock, { [`PATCH ${PATH}`]: () => json(200, level) });
    const onClose = vi.fn();
    renderPos(<ThresholdDialog level={level} onClose={onClose} />, { me: HNIN });
    fireEvent.click(screen.getByTestId('threshold-default'));
    fireEvent.click(screen.getByTestId('threshold-save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodyOf(calls[0]?.init)).toMatchObject({ low_stock_threshold: null });
  });

  it('a threshold that is not a whole number sends nothing', () => {
    const level = levelOf('POMADE');
    const calls = stockFetch(fetchMock, {});
    renderPos(<ThresholdDialog level={level} onClose={vi.fn()} />, { me: HNIN });
    fireEvent.click(screen.getByTestId('threshold-default'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '-1' } });
    fireEvent.click(screen.getByTestId('threshold-save'));
    expect(calls).toHaveLength(0);
  });

  it('Scenario: A stale edit — 409 conflict shows the alert and Reload closes the dialog', async () => {
    const level = levelOf('POMADE');
    stockFetch(fetchMock, { [`PATCH ${PATH}`]: () => json(409, problem(409, 'conflict')) });
    const onClose = vi.fn();
    renderPos(<ThresholdDialog level={level} onClose={onClose} />, { me: HNIN });
    fireEvent.click(screen.getByTestId('threshold-default'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('threshold-save'));
    expect(await screen.findByTestId('threshold-alert')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('threshold-reload'));
    expect(onClose).toHaveBeenCalled();
  });
});
