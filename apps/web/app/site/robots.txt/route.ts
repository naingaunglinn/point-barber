import { connection } from 'next/server';

import { getEnv } from '../../../env';

// `/robots.txt` (FE-SEO-05 · design D7): the site is open to crawlers except the booking manage pages of #63 / #64
// (their own `noindex` is the second guard), and the sitemap is named. A route handler, because Next.js serves a
// `robots.ts` file convention only from the root of `app/`, and the public host's tree is `app/site` (the proxy
// rewrites `/robots.txt` here). Read per request: the origin is a run-time value.
export const ROBOTS_DISALLOW = ['/*/booking/', '/booking/'] as const;

export async function GET(): Promise<Response> {
  await connection();
  const lines = [
    'User-Agent: *',
    'Allow: /',
    ...ROBOTS_DISALLOW.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${getEnv().SITE_ORIGIN}/sitemap.xml`,
    '',
  ];
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
