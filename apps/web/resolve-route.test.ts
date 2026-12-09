import { describe, expect, it } from 'vitest';

import { resolveRoute, type RouteHosts } from './resolve-route';

// The hosts of the local stack: SITE_ORIGIN=https://point.test, APP_ORIGIN=https://app.point.test.
const hosts: RouteHosts = { site: 'point.test', staff: 'app.point.test' };

const signedIn = { hasSession: true } as const;

// The routing half of each scenario; the browser half (status, placeholder element) is smoke.spec.ts
// (design D18).
describe('add-repo-scaffold · platform-runtime · The Host header selects the route tree', () => {
  it('Scenario: Public host shows the site tree', () => {
    expect(resolveRoute('point.test', '/my', hosts)).toEqual({
      kind: 'rewrite',
      pathname: '/site/my',
    });
  });

  it('Scenario: Staff host shows the staff tree — signed in', () => {
    expect(resolveRoute('app.point.test', '/', hosts, signedIn)).toEqual({
      kind: 'rewrite',
      pathname: '/staff',
    });
  });

  it('Scenario: The staff tree cannot be opened through the public host', () => {
    expect(resolveRoute('point.test', '/staff', hosts)).toEqual({ kind: 'not-found' });
  });

  it('Scenario: The site tree cannot be opened through the staff host', () => {
    expect(resolveRoute('app.point.test', '/site', hosts)).toEqual({ kind: 'not-found' });
  });

  it("Scenario: A tree's own folder name is not a public path", () => {
    expect(resolveRoute('point.test', '/site', hosts)).toEqual({ kind: 'not-found' });
    expect(resolveRoute('app.point.test', '/staff/today', hosts)).toEqual({ kind: 'not-found' });
  });

  it('Scenario: An unknown host gets nothing', () => {
    expect(resolveRoute('evil.test', '/', hosts)).toEqual({ kind: 'not-found' });
  });
});

// The remaining cases of task 5.3 (design D11).
describe('resolveRoute (ADR-001 host rewrite · design D11)', () => {
  it('rewrites a path on the public host into the site tree: /en/book → /site/en/book', () => {
    expect(resolveRoute('point.test', '/en/book', hosts)).toEqual({
      kind: 'rewrite',
      pathname: '/site/en/book',
    });
  });

  it.each(['/site', '/staff', '/site/x', '/staff/today'])(
    'answers 404 for %s on both hosts',
    (path) => {
      expect(resolveRoute('point.test', path, hosts)).toEqual({ kind: 'not-found' });
      expect(resolveRoute('app.point.test', path, hosts)).toEqual({ kind: 'not-found' });
    },
  );

  it('answers 404 for an unknown host on any path', () => {
    expect(resolveRoute('evil.test', '/book', hosts)).toEqual({ kind: 'not-found' });
  });

  it('passes /internal/revalidate through unchanged on the in-network host web:3000', () => {
    expect(resolveRoute('web:3000', '/internal/revalidate', hosts)).toEqual({ kind: 'pass' });
  });

  it('matches a tree folder by whole segment: /my/staffing is an ordinary path', () => {
    expect(resolveRoute('point.test', '/my/staffing', hosts)).toEqual({
      kind: 'rewrite',
      pathname: '/site/my/staffing',
    });
  });

  it('compares the host case-insensitively', () => {
    expect(resolveRoute('App.Point.Test', '/', hosts, signedIn)).toEqual({
      kind: 'rewrite',
      pathname: '/staff',
    });
  });
});

// add-foundation-auth-access task 7.2 — the two platform-runtime requirements this change modifies:
// "The Host header selects the route tree" and "API is served under /api/v1 on the web app's own
// origin" (design D17).
describe('add-foundation-auth-access · platform-runtime · The Host header selects the route tree', () => {
  it('Scenario: Staff host shows the staff tree — 307 to the login screen without a cookie', () => {
    expect(resolveRoute('app.point.test', '/', hosts)).toEqual({
      kind: 'redirect',
      location: '/login?return_to=%2F',
    });
  });

  it('Scenario: The path and query asked for are kept', () => {
    expect(resolveRoute('app.point.test', '/', hosts, { search: '?branch=B3' })).toEqual({
      kind: 'redirect',
      location: '/login?return_to=%2F%3Fbranch%3DB3',
    });
  });

  it('Scenario: The login screen needs no session', () => {
    expect(resolveRoute('app.point.test', '/login', hosts)).toEqual({
      kind: 'rewrite',
      pathname: '/staff/login',
    });
  });

  it('the catalogue opens without a session', () => {
    expect(resolveRoute('app.point.test', '/dev/ui', hosts)).toEqual({
      kind: 'rewrite',
      pathname: '/staff/dev/ui',
    });
  });

  // add-pwa-install task 1.4 · spec "The manifest without a session" · ADR-009.
  it('Scenario: The manifest needs no session — not the 307 to /login that other staff paths answer', () => {
    expect(resolveRoute('app.point.test', '/manifest.webmanifest', hosts)).toEqual({
      kind: 'rewrite',
      pathname: '/staff/manifest.webmanifest',
    });
  });

  // add-android-shell task 2.4 · P1.AUTH.04 / 07 · the confirm page of the iPhone app's Google sign-in.
  it('Scenario: The confirm page of the Google hand-off needs no session', () => {
    expect(
      resolveRoute('app.point.test', '/auth/handoff/confirm', hosts, { search: '?device=iOS' }),
    ).toEqual({ kind: 'rewrite', pathname: '/staff/auth/handoff/confirm' });
  });

  it('Scenario: The public site has no manifest — the site tree has no such route, so it answers 404', () => {
    expect(resolveRoute('point.test', '/manifest.webmanifest', hosts)).toEqual({
      kind: 'not-found',
    });
  });

  it('a look-alike of the manifest path is not open', () => {
    expect(resolveRoute('app.point.test', '/manifest.webmanifest.json', hosts)).toEqual({
      kind: 'redirect',
      location: '/login?return_to=%2Fmanifest.webmanifest.json',
    });
  });

  it('Scenario: The login screen is not on the public host — the site tree has no /login', () => {
    expect(resolveRoute('point.test', '/login', hosts)).toEqual({ kind: 'not-found' });
  });

  it('a look-alike of an open path is not open', () => {
    expect(resolveRoute('app.point.test', '/loginx', hosts)).toEqual({
      kind: 'redirect',
      location: '/login?return_to=%2Floginx',
    });
  });

  it('/site and /staff answer 404 before the redirect', () => {
    expect(resolveRoute('app.point.test', '/staff', hosts)).toEqual({ kind: 'not-found' });
    expect(resolveRoute('app.point.test', '/site/x', hosts)).toEqual({ kind: 'not-found' });
  });

  it('an unknown host answers 404, with or without a cookie', () => {
    expect(resolveRoute('evil.test', '/', hosts)).toEqual({ kind: 'not-found' });
    expect(resolveRoute('evil.test', '/', hosts, signedIn)).toEqual({ kind: 'not-found' });
  });

  it('the public host never redirects to the login screen — a bare address asks for its language', () => {
    expect(resolveRoute('point.test', '/', hosts)).toEqual({
      kind: 'locale',
      path: '/',
      language: null,
    });
  });
});

describe("add-foundation-auth-access · platform-runtime · API is served under /api/v1 on the web app's own origin", () => {
  it('Scenario: A path without the /api prefix is not the API — signed out: the login redirect', () => {
    expect(resolveRoute('app.point.test', '/v1/health', hosts)).toEqual({
      kind: 'redirect',
      location: '/login?return_to=%2Fv1%2Fhealth',
    });
  });

  it('Scenario: A path without the /api prefix is not the API — signed in: the staff tree, which has no such page', () => {
    expect(resolveRoute('app.point.test', '/v1/health', hosts, signedIn)).toEqual({
      kind: 'rewrite',
      pathname: '/staff/v1/health',
    });
  });
});

describe('add-attendance-clock · attendance · The poster address opens the clock-in with its token', () => {
  const TOKEN = 'abababababababababababababababababababababa';

  it('Scenario: Signed out — sign-in first, with the poster address as the way back', () => {
    expect(resolveRoute('app.point.test', '/clock', hosts, { search: `?t=${TOKEN}` })).toEqual({
      kind: 'redirect',
      location: `/login?return_to=${encodeURIComponent(`/clock?t=${TOKEN}`)}`,
    });
  });

  it('Scenario: Signed in — the clock page of the staff tree', () => {
    expect(
      resolveRoute('app.point.test', '/clock', hosts, { ...signedIn, search: `?t=${TOKEN}` }),
    ).toEqual({ kind: 'rewrite', pathname: '/staff/clock' });
  });
});

// add-public-website-pages task 4.3 — spec "Every page has a language in its address …" (FE-IA-02 · D-BKG-01 ·
// owner PS4 ★ · design D7): the site rule. The proxy applies the decision; the default-language read is its.
describe('resolveRoute · the language of a site path', () => {
  const site = (path: string, localeCookie?: string) =>
    resolveRoute('point.test', path, hosts, { localeCookie });

  it('Scenario: A printed QR link — a bare path asks for the default language when there is no cookie', () => {
    expect(site('/book')).toEqual({ kind: 'locale', path: '/book', language: null });
  });

  it('a booking link keeps its path', () => {
    expect(site('/booking/abc123')).toEqual({
      kind: 'locale',
      path: '/booking/abc123',
      language: null,
    });
  });

  it('Scenario: A returning English visitor — the cookie wins and no default is read', () => {
    expect(site('/', 'en')).toEqual({ kind: 'locale', path: '/', language: 'en' });
    expect(site('/branches/B3', 'my')).toEqual({
      kind: 'locale',
      path: '/branches/B3',
      language: 'my',
    });
  });

  it('a cookie that is not a language is ignored', () => {
    expect(site('/', 'fr')).toEqual({ kind: 'locale', path: '/', language: null });
  });

  it.each(['/status', '/branches/B3'])('%s is a bare path of the site', (path) => {
    expect(site(path)).toEqual({ kind: 'locale', path, language: null });
  });

  it('a path that already has a language is rewritten into the site tree', () => {
    expect(site('/en/branches/B3')).toEqual({ kind: 'rewrite', pathname: '/site/en/branches/B3' });
    expect(site('/my')).toEqual({ kind: 'rewrite', pathname: '/site/my' });
  });

  it('/fr and any other first segment answer 404', () => {
    expect(site('/fr')).toEqual({ kind: 'not-found' });
    expect(site('/fr/book')).toEqual({ kind: 'not-found' });
    expect(site('/foo')).toEqual({ kind: 'not-found' });
  });

  it('Scenario: a lower-case branch code answers 308 to the upper-case code', () => {
    expect(site('/en/branches/b3')).toEqual({ kind: 'canonical', pathname: '/en/branches/B3' });
    expect(site('/my/branches/b3')).toEqual({ kind: 'canonical', pathname: '/my/branches/B3' });
    expect(site('/en/branches/B3')).toEqual({ kind: 'rewrite', pathname: '/site/en/branches/B3' });
  });

  it.each(['/sitemap.xml', '/robots.txt'])('%s passes without a language', (path) => {
    expect(site(path)).toEqual({ kind: 'rewrite', pathname: `/site${path}` });
  });

  it('/internal/… passes', () => {
    expect(site('/internal/revalidate')).toEqual({ kind: 'pass' });
  });

  it('the staff host has no language rule', () => {
    expect(resolveRoute('app.point.test', '/', hosts, signedIn)).toEqual({
      kind: 'rewrite',
      pathname: '/staff',
    });
  });
});
