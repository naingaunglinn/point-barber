import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-public-website-pages task 1.3 — the public site's per-address limit (API-LIM-01 · P8-RULE-13 · owner
// PB-B = A): 60 a minute on one `public:read` counter, the web server's `INTERNAL_SSR_KEY` and a staff session
// not counted, any other key value counted; `Cache-Control: public, max-age=10` on every route.
// Monday 05/Oct/2026 10:00 AM MMT; INTERNAL_SSR_KEY and INTERNAL_OPS_KEY are the test values of vitest.int.config.ts.
const SSR_KEY = 's'.repeat(16);
const OPS_KEY = 'o'.repeat(16);
const BRANCHES = '/api/v1/public/branches';

let s: SeededApp;
beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
}, 60_000);
afterAll(() => s.close());
beforeEach(() => s.app.get(RateLimiter).reset());

const call = (url: string, header?: string, cookie?: string) => {
  let req = s.raw.get(url);
  if (header !== undefined) req = req.set('X-Internal-Key', header);
  if (cookie !== undefined) req = req.set('Cookie', cookie);
  return req;
};

/** The status codes of `n` requests, one after the other. */
async function codes(n: number, header?: string, cookie?: string): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) out.push((await call(BRANCHES, header, cookie)).status);
  return out;
}

describe('add-public-website-pages · website · The public site endpoints allow 60 requests a minute per address', () => {
  it('Scenario: The 61st request answers 429 rate_limited with retry_after', async () => {
    const first = await codes(60);
    expect(first.every((code) => code === 200)).toBe(true);
    const sixtyFirst = await call(BRANCHES);
    expect(sixtyFirst.status).toBe(429);
    expect(sixtyFirst.body).toMatchObject({ code: 'rate_limited' });
    const retryAfter: unknown = sixtyFirst.body.retry_after;
    expect(typeof retryAfter === 'number' && retryAfter >= 1 && retryAfter <= 60).toBe(true);
    expect(sixtyFirst.headers['retry-after']).toBe(String(retryAfter));
  });

  it('Scenario: The web server is not limited', async () => {
    expect((await codes(200, SSR_KEY)).every((code) => code === 200)).toBe(true);
  });

  it('Scenario: A wrong key counts as a visitor — the ops key is no exemption', async () => {
    const all = await codes(61, OPS_KEY);
    expect(all.slice(0, 60).every((code) => code === 200)).toBe(true);
    expect(all[60]).toBe(429);
  });

  it('a request with a valid staff session is not counted', async () => {
    const { cookie } = await s.signIn('E001');
    expect((await codes(70, undefined, cookie)).every((code) => code === 200)).toBe(true);
    // The 70 staff requests left the visitor counter untouched.
    expect((await codes(60)).every((code) => code === 200)).toBe(true);
  });

  it('one counter serves all four routes', async () => {
    await codes(58);
    expect((await call('/api/v1/public/site')).status).toBe(200);
    expect((await call('/api/v1/public/barbers')).status).toBe(200);
    expect((await call(`${BRANCHES}/B3`)).status).toBe(429);
  });

  it('a bucket of another class is separate (public-media keeps its own)', async () => {
    await codes(60);
    expect(s.app.get(RateLimiter).hit('public-media', '::ffff:127.0.0.1', 600, 60).allowed).toBe(
      true,
    );
  });
});

describe('add-public-website-pages · website · Public responses are briefly cacheable', () => {
  it.each(['/api/v1/public/site', BRANCHES, `${BRANCHES}/B3`, '/api/v1/public/barbers'])(
    'Scenario: The header — %s',
    async (url) => {
      const res = await call(url);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('public, max-age=10');
    },
  );

  it('the routes need no session', async () => {
    expect((await call(`${BRANCHES}/${FIXTURE_IDS.branches.B3}`)).status).toBe(404);
  });
});
