import { createHash, timingSafeEqual } from 'node:crypto';

import { revalidateTag } from 'next/cache';
import { z } from 'zod';

import { HttpStatus } from '@point/shared';

import { getEnv } from '../../../env';

// POST /internal/revalidate — the web hook of ADR-006 action item 2 (add-public-website-pages design D5 ·
// ADR-009): the API's `site.revalidate` job calls it over the Docker network with its own secret in
// `X-Revalidate-Key` (never the SSR or ops key), and each tag is revalidated so that the next request
// renders fresh. The edge answers 404 for `/internal/*` from outside; `resolve-route.ts` passes the path
// through. A POST only — Next.js answers 405 for every other method of a route handler.

/** The tags of the public site (API-PUB-03); `branch:<CODE>` with an upper-case code (API Part 1 §13 #4). */
const TAG = /^(?:site|home|barbers|services|branch:[A-Z0-9]{1,10})$/;

/** The profile that makes the next request render fresh; `'max'` would serve the stale page once (design D5). */
const FRESH_NEXT_REQUEST = { expire: 0 } as const;

const bodySchema = z.object({ tags: z.array(z.string()).min(1) });

/** Constant-time equality of two secrets of any length. */
function sameSecret(sent: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(sent), digest(expected));
}

export async function POST(request: Request): Promise<Response> {
  const key = request.headers.get('x-revalidate-key');
  if (key === null || !sameSecret(key, getEnv().INTERNAL_REVALIDATE_KEY)) {
    return Response.json({ code: 'unauthenticated' }, { status: HttpStatus.UNAUTHORIZED });
  }
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ code: 'validation' }, { status: HttpStatus.BAD_REQUEST });
  }
  const body = bodySchema.safeParse(json);
  if (!body.success || !body.data.tags.every((tag) => TAG.test(tag))) {
    return Response.json({ code: 'validation' }, { status: HttpStatus.BAD_REQUEST });
  }
  const tags = [...new Set(body.data.tags)];
  for (const tag of tags) revalidateTag(tag, FRESH_NEXT_REQUEST);
  return Response.json({ revalidated: tags });
}
