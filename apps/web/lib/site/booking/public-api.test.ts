import { HttpStatus } from '@point/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiProblem } from '../../api/client';
import { NetworkFailure, isUnavailable, publicApi } from './public-api';

// add-public-booking-modal task 8.5 — the publicApi client: problem parsing, aborting, the unavailable cases.
afterEach(() => vi.unstubAllGlobals());

const answer = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('publicApi', () => {
  it('reads the answer, sends the query as repeated members and never uses the cache', async () => {
    const fetchMock = answer(200, { ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      publicApi('/public/booking/options', {
        query: { branch: 'B3', item: ['a', 'b'], skip: undefined },
      }),
    ).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/v1/public/booking/options?branch=B3&item=a&item=b');
    expect(init).toMatchObject({ method: 'GET', cache: 'no-store', credentials: 'omit' });
  });

  it('turns a problem body into ApiProblem', async () => {
    vi.stubGlobal(
      'fetch',
      answer(HttpStatus.CONFLICT, {
        code: 'slot_taken',
        status: HttpStatus.CONFLICT,
        request_id: 'r1',
      }),
    );
    const failure = await publicApi('/public/bookings', { method: 'POST', body: {} }).catch(
      (e: unknown) => e,
    );
    expect(failure).toBeInstanceOf(ApiProblem);
    expect(failure).toMatchObject({ status: HttpStatus.CONFLICT, problem: { code: 'slot_taken' } });
  });

  it('a body without a problem is an internal error; a lost connection is a NetworkFailure', async () => {
    vi.stubGlobal('fetch', answer(HttpStatus.BAD_GATEWAY, 'bad gateway'));
    await expect(publicApi('/x')).rejects.toMatchObject({
      status: HttpStatus.BAD_GATEWAY,
      problem: { code: 'internal_error' },
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(publicApi('/x')).rejects.toBeInstanceOf(NetworkFailure);
  });

  it('lets an abort through untouched', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('stop', 'AbortError')));
    await expect(publicApi('/x')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('503 maintenance, 503 captcha_unavailable and a lost connection show the FE-BK-16 panel; others do not', async () => {
    const problem = (status: number, code: string) =>
      new ApiProblem(
        status,
        { type: 'about:blank', title: '', status, code, request_id: '' },
        undefined,
      );
    expect(isUnavailable(problem(503, 'maintenance'))).toBe(true);
    expect(isUnavailable(problem(503, 'captcha_unavailable'))).toBe(true);
    expect(isUnavailable(new NetworkFailure())).toBe(true);
    expect(isUnavailable(problem(503, 'internal_error'))).toBe(false);
    expect(isUnavailable(problem(429, 'rate_limited'))).toBe(false);
  });
});
