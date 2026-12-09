// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpStatus } from '@point/shared';

import { useSignedUrl } from './use-signed-url';

// add-attachments-upload task 7.2 — `useSignedUrl(id, variant)` (design D13): a link for an `<img>`, kept for the
// link's own life less 30 seconds, and none while there is no id.
const fetchMock = vi.fn<typeof fetch>();
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});
const A1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useSignedUrl', () => {
  it('fetches the link of the variant', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: 'http://bucket/w400' }), { status: HttpStatus.OK }),
    );
    const { result } = renderHook(() => useSignedUrl(A1, 'w400'), { wrapper });
    await waitFor(() => expect(result.current.data).toBe('http://bucket/w400'));
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`/api/v1/attachments/${A1}/url?variant=w400`);
  });

  it('asks for nothing without an id', () => {
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useSignedUrl(null), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
