// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { json, problem } from '../../test/render';
import { SEARCH_DEBOUNCE_MS, useGlobalSearch } from './use-global-search';

// add-global-search task 3.1 — "The search box waits for two characters …" (AD-NAV-05 · AD-L10N-07 · owner GS5): no
// request under two trimmed characters, one 300 ms after the last change, Enter at once, only the latest
// answer kept, and Myanmar text typed in Zawgyi sent as Unicode.
const ZAWGYI = 'ျမန္မာ'; // "Myanmar" typed in Zawgyi
const UNICODE = 'မြန်မာ';
const EMPTY = { customers: [], bookings: [], sales: [], employees: [] };

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fetchMock.mockReset();
  fetchMock.mockImplementation(() => Promise.resolve(json(200, EMPTY)));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useGlobalSearch', () => {
  it('Scenario: One character sends nothing — and no result is shown', async () => {
    const { result } = renderHook(() => useGlobalSearch('s'), { wrapper });
    await advance(SEARCH_DEBOUNCE_MS * 3);
    expect(urls()).toStrictEqual([]);
    expect([
      result.current.searchable,
      result.current.loading,
      result.current.result,
    ]).toStrictEqual([false, false, undefined]);
  });

  it('spaces do not count: two characters are two trimmed characters', async () => {
    const { rerender } = renderHook(({ text }) => useGlobalSearch(text), {
      wrapper,
      initialProps: { text: ' s ' },
    });
    await advance(SEARCH_DEBOUNCE_MS * 2);
    expect(urls()).toStrictEqual([]);
    rerender({ text: ' su ' });
    await advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() => expect(urls()).toStrictEqual(['/api/v1/search?q=su']));
  });

  it('one request 300 ms after the last key — not before, and once for a burst of typing', async () => {
    const { rerender, result } = renderHook(({ text }) => useGlobalSearch(text), {
      wrapper,
      initialProps: { text: 'su' },
    });
    await advance(SEARCH_DEBOUNCE_MS - 50);
    rerender({ text: 'sur' });
    await advance(SEARCH_DEBOUNCE_MS - 50);
    expect(urls()).toStrictEqual([]);
    expect(result.current.loading).toBe(true);
    await advance(100);
    await waitFor(() => expect(urls()).toStrictEqual(['/api/v1/search?q=sur']));
    await waitFor(() => expect(result.current.result).toStrictEqual(EMPTY));
  });

  it('Enter sends at once', async () => {
    const { result } = renderHook(() => useGlobalSearch('B3-2026-SEP-00006'), { wrapper });
    act(() => result.current.submit());
    await waitFor(() => expect(urls()).toStrictEqual(['/api/v1/search?q=B3-2026-SEP-00006']));
  });

  it('Enter under two characters sends nothing', async () => {
    const { result } = renderHook(() => useGlobalSearch('s'), { wrapper });
    act(() => result.current.submit());
    await advance(SEARCH_DEBOUNCE_MS);
    expect(urls()).toStrictEqual([]);
  });

  it('Scenario: A name typed in Zawgyi — the request’s q is the Unicode text', async () => {
    renderHook(() => useGlobalSearch(ZAWGYI), { wrapper });
    await advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() =>
      expect(urls()).toStrictEqual([`/api/v1/search?q=${encodeURIComponent(UNICODE)}`]),
    );
  });

  it('only the latest answer is kept — a slow answer to the old text never shows for the new one', async () => {
    let releaseOld: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation((input) =>
      String(input).endsWith('q=su')
        ? new Promise<Response>((resolve) => {
            releaseOld = resolve;
          })
        : Promise.resolve(json(200, { ...EMPTY, employees: [{ id: 'new' }] })),
    );
    const { rerender, result } = renderHook(({ text }) => useGlobalSearch(text), {
      wrapper,
      initialProps: { text: 'su' },
    });
    await advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() => expect(urls()).toStrictEqual(['/api/v1/search?q=su']));
    rerender({ text: 'sue' });
    // The text changed: the old text's answer is no longer this text's, even before the new request is sent.
    expect(result.current.result).toBeUndefined();
    await advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() =>
      expect(result.current.result).toStrictEqual({ ...EMPTY, employees: [{ id: 'new' }] }),
    );
    await act(async () => {
      releaseOld(json(200, { ...EMPTY, sales: [{ id: 'old' }] }));
      await Promise.resolve();
    });
    expect(result.current.result).toStrictEqual({ ...EMPTY, employees: [{ id: 'new' }] });
  });

  it('Scenario: The server fails — the error is kept and Retry sends the same request again', async () => {
    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(json(500, problem(500, 'internal_error'))),
    );
    const { result } = renderHook(() => useGlobalSearch('zzz'), { wrapper });
    await advance(SEARCH_DEBOUNCE_MS);
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.result).toBeUndefined();
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.result).toStrictEqual(EMPTY));
    expect(urls()).toStrictEqual(['/api/v1/search?q=zzz', '/api/v1/search?q=zzz']);
  });
});
