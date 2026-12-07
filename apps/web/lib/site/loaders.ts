import { cacheLife, cacheTag } from 'next/cache';
import { notFound } from 'next/navigation';
import type { z } from 'zod';

import {
  HttpStatus,
  PUBLIC_BARBERS_DEFAULT,
  publicBarberListSchema,
  publicBranchListSchema,
  publicBranchSchema,
  publicSiteSchema,
  systemStatusSchema,
} from '@point/shared';

import { getEnv } from '../../env';

// The data loaders of the public site (add-public-website-pages task 4.2 · design D6 · ADR-006 · proposal
// reading 3): server-side `'use cache'` functions that call the public API over the Docker network with the SSR
// key (`X-Internal-Key` — the API does not count them in its 60-a-minute limit, API-LIM-01), tag each answer
// for the revalidation hook (`POST /internal/revalidate`) and keep it under the `site` profile — the 5-minute
// fallback of next.config.ts. A 404 of the branch page becomes the site's 404; any other failure throws, so the
// error page shows and nothing wrong is cached.

/** The `cacheLife` profile of next.config.ts (stale 60 s · revalidate 300 s · expire 3,600 s). */
export const SITE_CACHE_PROFILE = 'site';

/** The tags of the revalidation hook (API-PUB-03): `site`, `home`, `services`, `barbers`, `branch:<CODE>`. */
export const SiteTag = {
  SITE: 'site',
  HOME: 'home',
  SERVICES: 'services',
  BARBERS: 'barbers',
} as const;
export const branchTag = (code: string): string => `branch:${code}`;

/** One GET of the public API; `null` for 404, a thrown error for any other failure. */
async function fetchPublic<T>(path: string, schema: z.ZodType<T>): Promise<T | null> {
  const { API_INTERNAL_BASE, INTERNAL_SSR_KEY } = getEnv();
  const response = await fetch(`${API_INTERNAL_BASE}${path}`, {
    headers: { 'X-Internal-Key': INTERNAL_SSR_KEY },
  });
  if (response.status === HttpStatus.NOT_FOUND) return null;
  if (!response.ok) throw new Error(`GET ${path} answered ${String(response.status)}`);
  return schema.parse(await response.json());
}

/** A payload every page needs: a 404 here is a failure, not "not found". */
async function required<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const payload = await fetchPublic(path, schema);
  if (payload === null) throw new Error(`GET ${path} answered 404`);
  return payload;
}

/** P8.PUB.01 — the company, the content, the switches, the public branches, the services and the default language. */
export async function getSite() {
  'use cache';
  cacheTag(SiteTag.SITE, SiteTag.HOME, SiteTag.SERVICES);
  cacheLife(SITE_CACHE_PROFILE);
  return required('/public/site', publicSiteSchema);
}

/** P8.PUB.02 — the public branches (the sitemap and the home page's branch section). */
export async function getBranches() {
  'use cache';
  cacheTag(SiteTag.HOME);
  cacheLife(SITE_CACHE_PROFILE);
  return required('/public/branches', publicBranchListSchema);
}

async function cachedBranch(code: string) {
  'use cache';
  cacheTag(branchTag(code), SiteTag.SERVICES, SiteTag.BARBERS);
  cacheLife(SITE_CACHE_PROFILE);
  return fetchPublic(`/public/branches/${encodeURIComponent(code)}`, publicBranchSchema);
}

/** P8.PUB.03 — one branch page; a hidden, unknown or inactive branch is the 404 page. `code` is upper case. */
export async function getBranch(code: string) {
  const branch = await cachedBranch(code);
  if (branch === null) notFound();
  return branch;
}

/** The same read for the `/book` route, which never answers 404 for a branch it cannot show: `null` instead. */
export const findBranch = cachedBranch;

/** P8.PUB.04 — the public barbers (empty while the owner keeps the switch off). */
export async function getBarbers({
  branch,
  limit = PUBLIC_BARBERS_DEFAULT,
}: { readonly branch?: string; readonly limit?: number } = {}) {
  'use cache';
  cacheTag(SiteTag.BARBERS);
  cacheLife(SITE_CACHE_PROFILE);
  const query = new URLSearchParams({ limit: String(limit) });
  if (branch !== undefined) query.set('branch', branch);
  return required(`/public/barbers?${query.toString()}`, publicBarberListSchema);
}

/** P1.SYS.02 — the service state for the status page: read on every request, never cached (it is the live truth). */
export async function getSystemStatus() {
  const { API_INTERNAL_BASE } = getEnv();
  const response = await fetch(`${API_INTERNAL_BASE}/system/status`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`GET /system/status answered ${String(response.status)}`);
  return systemStatusSchema.parse(await response.json());
}
