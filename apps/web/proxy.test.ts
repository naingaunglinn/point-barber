import { NextRequest } from 'next/server';
import { getRewrittenUrl, unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { HttpStatus } from '@point/shared';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { config, proxy } from './proxy';

beforeAll(() => {
  vi.stubEnv('SITE_ORIGIN', 'https://point.test');
  vi.stubEnv('APP_ORIGIN', 'https://app.point.test');
  vi.stubEnv('NEXT_PUBLIC_API_BASE', '/api/v1');
  vi.stubEnv('API_INTERNAL_BASE', 'http://api:3001/api/v1');
  vi.stubEnv('INTERNAL_SSR_KEY', 's'.repeat(16));
  vi.stubEnv('TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  vi.stubEnv('INTERNAL_REVALIDATE_KEY', 'r'.repeat(16));
  vi.stubEnv('APP_ENV', 'test');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function requestTo(host: string, path: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: { host, ...(cookie === undefined ? {} : { cookie }) },
  });
}

// Technical guarantee of task 5.3 (design D11): proxy.ts applies resolveRoute without losing the
// query string, and its matcher skips only Next.js's own assets and the self-hosted fonts.
describe('apps/web/proxy.ts (ADR-001 host rewrite · design D11)', () => {
  it('keeps the query string when it rewrites into a tree', async () => {
    const response = await proxy(requestTo('point.test', '/en/book?branch=B3&book=1'));
    expect(getRewrittenUrl(response)).toBe('http://localhost:3000/site/en/book?branch=B3&book=1');
  });

  it('redirects a staff path without the session cookie to the login screen (task 7.2)', async () => {
    const response = await proxy(requestTo('app.point.test', '/?branch=B3'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://app.point.test/login?return_to=%2F%3Fbranch%3DB3',
    );
  });

  it('rewrites a staff path with the session cookie into the staff tree', async () => {
    const response = await proxy(requestTo('app.point.test', '/?branch=B3', 'point_session=abc'));
    expect(getRewrittenUrl(response)).toBe('http://localhost:3000/staff?branch=B3');
  });

  it('an empty session cookie counts as none', async () => {
    expect((await proxy(requestTo('app.point.test', '/', 'point_session='))).status).toBe(307);
  });

  it('serves the manifest to a staff browser without the session cookie (add-pwa-install task 1.4)', async () => {
    const response = await proxy(requestTo('app.point.test', '/manifest.webmanifest'));
    expect(getRewrittenUrl(response)).toBe('http://localhost:3000/staff/manifest.webmanifest');
  });

  it("rewrites a refused path to the app's not-found page", async () => {
    const response = await proxy(requestTo('point.test', '/staff'));
    expect(getRewrittenUrl(response)).toBe('http://localhost:3000/_not-routed');
  });

  it('lets /internal/revalidate through without a rewrite', async () => {
    const response = await proxy(requestTo('web:3000', '/internal/revalidate'));
    expect(getRewrittenUrl(response)).toBeNull();
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it.each(['/', '/book', '/site', '/staff/today', '/staff/report.pdf', '/internal/revalidate'])(
    'runs for %s',
    (path) => {
      expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true);
    },
  );

  it.each([
    '/_next/static/chunks/main.js',
    '/_next/image',
    '/fonts/pyidaungsu-regular.woff2',
    '/vendor/zxing-wasm@3.1.3/zxing_reader.wasm',
    '/icons/icon-192.png',
    '/icons/apple-touch-icon.png',
  ])('skips %s', (path) => {
    expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(false);
  });

  it.each([
    '/staff/fonts/x.woff2',
    '/fontsx',
    '/staff/vendor/x.wasm',
    '/vendorx',
    '/staff/icons/x.png',
    '/iconsx',
  ])('still runs for %s', (path) => {
    expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true);
  });
});

// add-public-website-pages task 4.3 — spec "Every page has a language in its address …" (FE-IA-02 · PS4 ★):
// the default language is read per request, only for a redirect without a valid cookie, and `my` when it fails.
describe('apps/web/proxy.ts · the language of a bare site address', () => {
  const answer = (language: string) =>
    vi.fn(async () => Response.json({ default_language: language, branches: [] }));

  it('Scenario: A printed QR link — 307 to /my/book?branch=b3 with the default language', async () => {
    const fetchSite = answer('my');
    vi.stubGlobal('fetch', fetchSite);
    const response = await proxy(requestTo('point.test', '/book?branch=b3'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://point.test/my/book?branch=b3');
    expect(fetchSite).toHaveBeenCalledOnce();
    const [url, init] = fetchSite.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api:3001/api/v1/public/site');
    expect(init.headers).toEqual({ 'X-Internal-Key': 's'.repeat(16) });
    expect(init.cache).toBe('no-store');
  });

  it('the default language English gives /en', async () => {
    vi.stubGlobal('fetch', answer('en'));
    const response = await proxy(requestTo('point.test', '/'));
    expect(response.headers.get('location')).toBe('https://point.test/en');
  });

  it('Scenario: A booking link keeps its path', async () => {
    vi.stubGlobal('fetch', answer('my'));
    const response = await proxy(requestTo('point.test', '/booking/0199a3f2-token'));
    expect(response.headers.get('location')).toBe('https://point.test/my/booking/0199a3f2-token');
  });

  it('Scenario: A returning English visitor — the cookie answers and the API is not read', async () => {
    const fetchSite = answer('my');
    vi.stubGlobal('fetch', fetchSite);
    const response = await proxy(requestTo('point.test', '/', 'NEXT_LOCALE=en'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://point.test/en');
    expect(fetchSite).not.toHaveBeenCalled();
  });

  it('a cookie that is not a language is ignored and the default is read', async () => {
    const fetchSite = answer('en');
    vi.stubGlobal('fetch', fetchSite);
    const response = await proxy(requestTo('point.test', '/', 'NEXT_LOCALE=fr'));
    expect(response.headers.get('location')).toBe('https://point.test/en');
    expect(fetchSite).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'a refused answer',
      vi.fn(async () => new Response('x', { status: HttpStatus.SERVICE_UNAVAILABLE })),
    ],
    ['a network failure', vi.fn(async () => Promise.reject(new Error('down')))],
    ['an answer without the member', vi.fn(async () => Response.json({}))],
    ['an unknown language', vi.fn(async () => Response.json({ default_language: 'fr' }))],
  ])('%s gives my', async (_name, failing) => {
    vi.stubGlobal('fetch', failing);
    const response = await proxy(requestTo('point.test', '/book?branch=B3'));
    expect(response.headers.get('location')).toBe('https://point.test/my/book?branch=B3');
  });

  it('a language path is rewritten into the site tree and reads nothing', async () => {
    const fetchSite = answer('my');
    vi.stubGlobal('fetch', fetchSite);
    const response = await proxy(requestTo('point.test', '/en/branches/B3'));
    expect(getRewrittenUrl(response)).toBe('http://localhost:3000/site/en/branches/B3');
    expect(fetchSite).not.toHaveBeenCalled();
  });

  it('/fr answers the not-found page', async () => {
    const response = await proxy(requestTo('point.test', '/fr'));
    expect(getRewrittenUrl(response)).toBe('http://localhost:3000/_not-routed');
  });

  it('Scenario: a lower-case branch code answers 308 to the upper-case code, query kept', async () => {
    const response = await proxy(requestTo('point.test', '/en/branches/b3?x=1'));
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://point.test/en/branches/B3?x=1');
  });

  it.each(['/sitemap.xml', '/robots.txt'])('%s is served without a language', async (path) => {
    const response = await proxy(requestTo('point.test', path));
    expect(getRewrittenUrl(response)).toBe(`http://localhost:3000/site${path}`);
  });
});
