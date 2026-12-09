// Host rewrite of the one Next.js app that serves both hosts (ADR-001 · API-META-04 · design D11), and
// the signed-out redirect of the staff host (add-foundation-auth-access design D17): the public host
// gets the `site` route tree, the staff host the `staff` route tree, and a staff path other than the
// login screen and the catalogue sends a browser without a `point_session` cookie to `/login`. A pure
// function, so every case is a unit test; proxy.ts applies the decision.

import type { Locale } from '@point/i18n';

export const RouteTree = { SITE: 'site', STAFF: 'staff' } as const;
export type RouteTree = (typeof RouteTree)[keyof typeof RouteTree];

/** The host (`point.test`, `app.point.test`) that serves each route tree. */
export type RouteHosts = Readonly<Record<RouteTree, string>>;

export type RouteDecision =
  | Readonly<{ kind: 'pass' }>
  | Readonly<{ kind: 'rewrite'; pathname: string }>
  | Readonly<{ kind: 'redirect'; location: string }>
  /**
   * A site path without a language (FE-IA-02): 307 to `/<language><path>` with the query kept. `language` is the
   * visitor's cookie, or null when the proxy must read `system.default_language` for this one request (PS4 ★).
   */
  | Readonly<{ kind: 'locale'; path: string; language: Locale | null }>
  /** 308 to the canonical spelling of a site path (an upper-case branch code), query kept (design D7). */
  | Readonly<{ kind: 'canonical'; pathname: string }>
  | Readonly<{ kind: 'not-found' }>;

export interface RouteRequest {
  /** The query string with its `?`, or empty. */
  readonly search?: string;
  /**
   * The request carries a `point_session` cookie. A presence test for a clean first paint only — the
   * API decides whether the session is valid (AD-PERM-01).
   */
  readonly hasSession?: boolean;
  /** The value of the cookie `NEXT_LOCALE` (the language switch of the site — FE-IA-05), when present. */
  readonly localeCookie?: string;
}

// Reserved for POST /internal/revalidate (ADR-006), called over the Docker network as `web:3000`;
// the edge answers 404 for it from outside.
const INTERNAL_PREFIX = '/internal/';

const TREES: readonly RouteTree[] = [RouteTree.SITE, RouteTree.STAFF];

/**
 * The staff paths that open without a session: the login screen, the component catalogue and the web app
 * manifest, which a browser fetches without cookies (add-pwa-install design D1 · PW3), and the page a
 * system-browser Google sign-in ends on (add-android-shell design D8 · P1.AUTH.04).
 */
const OPEN_STAFF_PATHS = ['/login', '/dev/ui', '/manifest.webmanifest', '/auth/handoff'];

/**
 * The site's bare entry paths (FE-IA-01 / FE-IA-02) — the ones a printed QR code, a shared link or a booking link
 * may carry without a language. Any other path without a language answers 404 (`/fr`, `/foo`).
 */
const SITE_BARE_ROOTS = ['book', 'booking', 'branches', 'status'];
/** The two files a crawler asks for by their fixed address (served by `app/site/sitemap.ts` and `robots.ts`). */
const SITE_FILES = ['/sitemap.xml', '/robots.txt'];
/** A branch code is upper case (`^[A-Z0-9]{1,10}$` — API Part 1 §13 #4): `/en/branches/b3` → `/en/branches/B3`. */
const BRANCH_PAGE = /^(\/(?:my|en)\/branches\/)([^/]+)$/;

// Only the type comes from @point/i18n: the proxy bundle must not carry the language files.
const isLocale = (value: unknown): value is Locale => value === 'my' || value === 'en';

/** The decision for a path of the public host (design D7). */
function siteDecision(pathname: string, localeCookie: string | undefined): RouteDecision {
  if (SITE_FILES.includes(pathname))
    return { kind: 'rewrite', pathname: `/${RouteTree.SITE}${pathname}` };
  const [, first = ''] = pathname.split('/');
  if (isLocale(first)) {
    const branch = BRANCH_PAGE.exec(pathname);
    const code = branch?.[2];
    if (branch !== null && code !== undefined && code !== code.toUpperCase()) {
      return { kind: 'canonical', pathname: `${branch[1] ?? ''}${code.toUpperCase()}` };
    }
    return { kind: 'rewrite', pathname: `/${RouteTree.SITE}${pathname}` };
  }
  if (pathname !== '/' && !SITE_BARE_ROOTS.includes(first)) return { kind: 'not-found' };
  return { kind: 'locale', path: pathname, language: isLocale(localeCookie) ? localeCookie : null };
}

const isOpenStaffPath = (pathname: string): boolean =>
  OPEN_STAFF_PATHS.some((open) => pathname === open || pathname.startsWith(`${open}/`));

export function resolveRoute(
  host: string,
  pathname: string,
  hosts: RouteHosts,
  { search = '', hasSession = false, localeCookie }: RouteRequest = {},
): RouteDecision {
  if (pathname.startsWith(INTERNAL_PREFIX)) return { kind: 'pass' };

  // A tree is reachable only through the rewrite, never by its folder name.
  const namesTree = TREES.some(
    (tree) => pathname === `/${tree}` || pathname.startsWith(`/${tree}/`),
  );
  if (namesTree) return { kind: 'not-found' };

  const requestHost = host.toLowerCase();
  const tree = TREES.find((candidate) => hosts[candidate].toLowerCase() === requestHost);
  if (tree === undefined) return { kind: 'not-found' };

  if (tree === RouteTree.STAFF && !hasSession && !isOpenStaffPath(pathname)) {
    return {
      kind: 'redirect',
      location: `/login?return_to=${encodeURIComponent(`${pathname}${search}`)}`,
    };
  }
  if (tree === RouteTree.SITE) return siteDecision(pathname, localeCookie);
  return { kind: 'rewrite', pathname: pathname === '/' ? `/${tree}` : `/${tree}${pathname}` };
}
