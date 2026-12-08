import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from './route';

// add-public-website-pages task 3.2 — the web hook accepts only its own secret (ADR-006 action item 2 ·
// ADR-009): the right key revalidates each tag, the SSR key is 401, a malformed or lower-case tag is 400,
// and every other method is not exported (Next.js answers 405).
const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidateTag }));

const SSR = 's'.repeat(16);
const HOOK = 'r'.repeat(16);

beforeEach(() => {
  vi.stubEnv('SITE_ORIGIN', 'https://point.test');
  vi.stubEnv('APP_ORIGIN', 'https://app.point.test');
  vi.stubEnv('NEXT_PUBLIC_API_BASE', '/api/v1');
  vi.stubEnv('API_INTERNAL_BASE', 'http://api:3001/api/v1');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('INTERNAL_SSR_KEY', SSR);
  vi.stubEnv('TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  vi.stubEnv('INTERNAL_REVALIDATE_KEY', HOOK);
  revalidateTag.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

const call = (key: string | null, body: unknown) =>
  POST(
    new Request('http://web:3000/internal/revalidate', {
      method: 'POST',
      headers: key === null ? {} : { 'X-Revalidate-Key': key },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

describe('POST /internal/revalidate', () => {
  it('the right key revalidates each tag so the next request is fresh', async () => {
    const res = await call(HOOK, { tags: ['site', 'home', 'branch:B3'] });
    expect(res.status).toBe(200);
    expect(revalidateTag.mock.calls).toStrictEqual([
      ['site', { expire: 0 }],
      ['home', { expire: 0 }],
      ['branch:B3', { expire: 0 }],
    ]);
  });

  it('Scenario: The SSR key is not enough — 401 and nothing revalidated', async () => {
    expect((await call(SSR, { tags: ['site'] })).status).toBe(401);
    expect((await call(null, { tags: ['site'] })).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it.each([['branch:b3'], ['prices'], ['branch:'], ['branch:B3-extra-long']])(
    'refuses the tag %s with 400 and revalidates nothing',
    async (tag) => {
      expect((await call(HOOK, { tags: ['site', tag] })).status).toBe(400);
      expect(revalidateTag).not.toHaveBeenCalled();
    },
  );

  it('refuses a body that is not JSON, has no tags or an empty list', async () => {
    expect((await call(HOOK, 'not json')).status).toBe(400);
    expect((await call(HOOK, {})).status).toBe(400);
    expect((await call(HOOK, { tags: [] })).status).toBe(400);
  });

  it('exports POST only', async () => {
    const module = await import('./route');
    expect(
      Object.keys(module).filter((name) => /^(GET|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name)),
    ).toStrictEqual([]);
  });
});
