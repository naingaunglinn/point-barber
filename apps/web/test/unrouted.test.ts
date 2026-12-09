// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { json } from './render';
import { routeFetch } from './pos-render';
import { stockFetch } from './stock-fixtures';
import { isLenient, takeUnrouted } from './unrouted';

// The fetch mocks of the web tests answer by route; an unrouted URL throws, naming it, and is remembered so that
// `afterEach` of test/setup.ts fails the test even when the page swallowed the rejection (#368: the bell).
describe('routeFetch and stockFetch on an unrouted URL', () => {
  it('this file is strict: it is not on the list of files that still get 404', () => {
    expect(isLenient()).toBe(false);
  });

  it('routeFetch answers a routed URL and throws on another, naming method and URL', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    routeFetch(fetchMock, { 'GET /api/v1/ping': json(200, { ok: true }) });
    expect((await fetchMock('/api/v1/ping')).status).toBe(200);
    await expect(fetchMock('/api/v1/me')).rejects.toThrow('Unrouted fetch: GET /api/v1/me');
    await expect(fetchMock('/api/v1/visits', { method: 'POST' })).rejects.toThrow(
      'Unrouted fetch: POST /api/v1/visits',
    );
    expect(takeUnrouted()).toStrictEqual(['GET /api/v1/me', 'POST /api/v1/visits']);
  });

  it('stockFetch does the same, with the query in the name', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    stockFetch(fetchMock, { 'GET /ping': () => json(200, { ok: true }) });
    expect((await fetchMock('/api/v1/ping')).status).toBe(200);
    await expect(fetchMock('/api/v1/stock?page=2')).rejects.toThrow(
      'Unrouted fetch: GET /api/v1/stock?page=2',
    );
    expect(takeUnrouted()).toStrictEqual(['GET /api/v1/stock?page=2']);
  });

  it('a request nobody takes out of the list is what afterEach fails the test for', () => {
    const fetchMock = vi.fn<typeof fetch>();
    routeFetch(fetchMock, {});
    void fetchMock('/api/v1/me').catch(() => undefined);
    expect(takeUnrouted()).toStrictEqual(['GET /api/v1/me']);
  });
});
