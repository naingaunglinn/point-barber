import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import type { Locale } from '@point/i18n';

import { getEnv } from './env';
import { SITE_LOCALE_COOKIE } from './lib/site/locale-cookie';
import { resolveRoute, type RouteHosts } from './resolve-route';

/** The session cookie the API sets (API-AUTH-01); only its presence is read here. */
const SESSION_COOKIE = 'point_session';

// A path no route can match (a leading `_` marks a private folder, never a route), so the
// request renders the app's not-found page with status 404.
const NOT_FOUND_PATHNAME = '/_not-routed';

const TEMPORARY_REDIRECT = 307;
const PERMANENT_REDIRECT = 308;

/** The default language is only a fallback: a slow API must not hold a first visit back for long. */
const DEFAULT_LANGUAGE_TIMEOUT_MS = 2000;
const defaultLanguageSchema = z.object({ default_language: z.enum(['my', 'en']) });

/**
 * `PublicSite.default_language` (owner PS4 ★), read with the SSR key in the request that needs it — a first
 * visit or a QR scan without the cookie. No cache and no memo of its own (CG-PERF-03); any failure gives `my`.
 */
async function readDefaultLanguage(): Promise<Locale> {
  try {
    const { API_INTERNAL_BASE, INTERNAL_SSR_KEY } = getEnv();
    const response = await fetch(`${API_INTERNAL_BASE}/public/site`, {
      headers: { 'X-Internal-Key': INTERNAL_SSR_KEY },
      cache: 'no-store',
      signal: AbortSignal.timeout(DEFAULT_LANGUAGE_TIMEOUT_MS),
    });
    if (!response.ok) return 'my';
    const body = defaultLanguageSchema.safeParse(await response.json());
    return body.success ? body.data.default_language : 'my';
  } catch {
    return 'my';
  }
}

// Next.js 16 proxy (formerly middleware.ts): applies the host rewrite and the signed-out redirect of
// resolve-route.ts to every request the matcher lets through (ADR-001 · design D11 · D17).
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { SITE_ORIGIN, APP_ORIGIN } = getEnv();
  const hosts: RouteHosts = { site: new URL(SITE_ORIGIN).host, staff: new URL(APP_ORIGIN).host };
  const decision = resolveRoute(
    request.headers.get('host') ?? '',
    request.nextUrl.pathname,
    hosts,
    {
      search: request.nextUrl.search,
      hasSession: (request.cookies.get(SESSION_COOKIE)?.value ?? '') !== '',
      localeCookie: request.cookies.get(SITE_LOCALE_COOKIE)?.value,
    },
  );

  const url = request.nextUrl.clone(); // keeps the query string
  switch (decision.kind) {
    case 'pass':
      return NextResponse.next();
    case 'rewrite':
      url.pathname = decision.pathname;
      return NextResponse.rewrite(url);
    case 'redirect':
      // 307 to the login screen of the staff host (design D17). Next.js accepts only an absolute
      // Location here, so the path is resolved on APP_ORIGIN — the host the browser asked.
      return NextResponse.redirect(new URL(decision.location, APP_ORIGIN), 307);
    case 'locale': {
      // 307 to the visitor's language, query kept (FE-IA-02 · D-BKG-01); absolute on the site's own origin.
      const language = decision.language ?? (await readDefaultLanguage());
      const path = decision.path === '/' ? '' : decision.path;
      return NextResponse.redirect(
        new URL(`/${language}${path}${request.nextUrl.search}`, SITE_ORIGIN),
        TEMPORARY_REDIRECT,
      );
    }
    case 'canonical':
      return NextResponse.redirect(
        new URL(`${decision.pathname}${request.nextUrl.search}`, SITE_ORIGIN),
        PERMANENT_REDIRECT,
      );
    case 'not-found':
      url.pathname = NOT_FOUND_PATHNAME;
      return NextResponse.rewrite(url);
  }
}

export const config = {
  // Everything except Next.js's own assets under /_next/, the self-hosted fonts under /fonts/
  // (public/fonts, copied from packages/ui/fonts — add-shared-ui-components design D3) and the
  // vendored library files under /vendor/ (public/vendor — the QR scanner's WebAssembly) and the app
  // icons under /icons/ (public/icons — add-pwa-install design D3: a browser fetches them without
  // cookies). A folder added to public/ later gets its own exclusion here — never a "path with a dot"
  // pattern, which would let /staff/<x>.<y> skip the 404 rule (design D11).
  matcher: ['/((?!_next/|fonts/|vendor/|icons/).*)'],
};
