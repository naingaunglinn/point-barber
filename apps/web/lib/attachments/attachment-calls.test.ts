import { afterEach, describe, expect, it, vi } from 'vitest';

import { removeStagingAttachment, signedUrl } from './attachment-calls';

// add-attachments-upload task 7.2 — P8.ATT.04 and P8.ATT.05 as the client calls them (design D13).
const fetchMock = vi.fn<typeof fetch>();
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});
const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
const A1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';

describe('signedUrl', () => {
  it('asks for the link of a variant, or of the download, and returns the url only', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        answer(200, { url: 'http://bucket/x', expires_at: '2026-10-05T10:10:00+06:30' }),
      ),
    );
    await expect(signedUrl(A1, { variant: 'w400' })).resolves.toBe('http://bucket/x');
    await expect(signedUrl(A1, { download: true })).resolves.toBe('http://bucket/x');
    await expect(signedUrl(A1)).resolves.toBe('http://bucket/x');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toStrictEqual([
      `/api/v1/attachments/${A1}/url?variant=w400`,
      `/api/v1/attachments/${A1}/url?download=true`,
      `/api/v1/attachments/${A1}/url`,
    ]);
  });
});

describe('removeStagingAttachment', () => {
  it('posts an empty body to the remove endpoint of the file', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(answer(200, { id: A1 }));
    await removeStagingAttachment(A1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(`/api/v1/attachments/${A1}/remove`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{}');
  });
});
