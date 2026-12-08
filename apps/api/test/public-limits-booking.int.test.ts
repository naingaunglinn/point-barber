import { ErrorCode } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import { NOW } from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-public-booking-modal task 4.1 (tests first) — P3.PUB.01 – 05 are limited per address (API-LIM-01 · P8-RULE-13 ·
// owner PB-B · PB-D = A · design D7): 120 a minute on `public:availability`, 60 a minute on `public:read` shared by the
// options, the quote and the other public reads; a refused request is not counted; a staff session and the web
// server's `INTERNAL_SSR_KEY` (`ssr: 'exempt'`) are not counted. The guard counts before the request is parsed, so a
// request without parameters (400) or for an unknown branch (404) is a cheap hit.
const SSR_KEY = 's'.repeat(16);
const clock = new FixedClock(NOW);
let s: SeededApp;

beforeAll(async () => {
  s = await seededApp(clock);
}, 60_000);
afterAll(() => s.close());
beforeEach(() => {
  clock.set(NOW);
  s.app.get(RateLimiter).reset();
});

const dates = (header?: string) => {
  const req = s.raw.get('/api/v1/public/booking/availability/dates');
  return header === undefined ? req : req.set('X-Internal-Key', header);
};
const options = () => s.raw.get('/api/v1/public/booking/options?branch=B9');

describe('add-public-booking-modal · booking · Public reads are limited per address', () => {
  it('Scenario: 120 a minute on the availability bucket — the 121st is 429 with retry_after 5; 10:01:01 is served again', async () => {
    expect((await dates()).status).toBe(400);
    clock.set(new Date('2026-10-05T10:00:55+06:30'));
    for (let i = 1; i < 120; i += 1) expect((await dates()).status).toBe(400);
    const refused = await dates();
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: ErrorCode.RATE_LIMITED, retry_after: 5 });
    expect(refused.headers['retry-after']).toBe('5');
    clock.set(new Date('2026-10-05T10:01:01+06:30'));
    expect((await dates()).status).toBe(400);
  });

  it('Scenario: 60 a minute on public:read, shared by the options and the quote', async () => {
    for (let i = 0; i < 30; i += 1) expect((await options()).status).toBe(404);
    for (let i = 0; i < 30; i += 1) {
      expect((await s.raw.post('/api/v1/public/booking/quote').send({})).status).toBe(400);
    }
    const refused = await options();
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
  });

  it('Scenario: A refused request is not counted — the wait does not grow', async () => {
    for (let i = 0; i < 60; i += 1) await options();
    const first = await options();
    clock.set(new Date(NOW.getTime() + 30_000));
    const second = await options();
    expect(first.status).toBe(429);
    expect(second.body.retry_after).toBe(first.body.retry_after - 30);
  });

  it('Scenario: The web server and a staff session are not counted', async () => {
    for (let i = 0; i < 150; i += 1) expect((await dates(SSR_KEY)).status).toBe(400);
    const { cookie } = await s.signIn('E001');
    for (let i = 0; i < 130; i += 1) {
      expect((await s.raw.get('/api/v1/public/booking/availability/dates').set('Cookie', cookie)).status).toBe(
        400,
      );
    }
  });

  it('Scenario: A wrong key counts as a visitor', async () => {
    for (let i = 0; i < 120; i += 1) await dates('x'.repeat(16));
    expect((await dates('x'.repeat(16))).status).toBe(429);
  });
});
