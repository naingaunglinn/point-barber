import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import {
  confirmInfo,
  decide,
  finishFlow,
  memberOf,
  newVerifier,
  poll,
  startFlow,
} from './helpers/handoff.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { latestCode, requestCode, sessionCookieOf, verify } from './helpers/sign-in.js';
import { OidcStub } from './support/oidc-stub.js';

// add-android-shell task 1.6 — auth spec "The hand-off is rate-limited by its failed calls" (API-LIM-02
// · P1.AUTH.06 · owner AS-A = A; point-sdd #93: its own per-IP counter, separate from OTP verify's),
// against the stub issuer.
const mmt = (local: string) => new Date(`${local}+06:30`);
let t: SeededApp;
let stub: OidcStub;

beforeAll(async () => {
  stub = new OidcStub('point-test-client');
  const issuer = await stub.start();
  t = await startSeededApp({ now: mmt('2026-10-05T10:00:00'), env: { GOOGLE_ISSUER: issuer } });
});
afterAll(async () => {
  await t.close();
  await stub.stop();
});
beforeEach(() => {
  t.app.get(RateLimiter).reset();
  t.clock?.set(mmt('2026-10-05T10:00:00'));
});

const aung = { sub: 'g-1001', email: 'aung@point.test', email_verified: true };
const at = (local: string) => t.clock?.set(mmt(`2026-10-05T${local}`));
const pad = (n: number) => String(n).padStart(2, '0');
const audits = () => t.prisma.audit_events.count();

describe('add-android-shell · auth · The hand-off is rate-limited by its failed calls', () => {
  it('Scenario: A slow Google sign-in is not refused — 120 polls answered 202, then 200', async () => {
    const ip = '203.0.113.71';
    const verifier = newVerifier();
    at('10:00:00');
    const flow = await startFlow(t, 'shell', verifier);
    for (let n = 1; n <= 120; n += 1) {
      at(`10:${pad(Math.floor((n * 2) / 60))}:${pad((n * 2) % 60)}`);
      const res = await poll(t, verifier, { ip });
      expect(res.status).toBe(202);
    }
    at('10:04:01');
    const code = memberOf(await finishFlow(t, stub, flow, aung), 'code');
    const done = await poll(t, verifier, { ip, code });
    expect(done.status).toBe(200);
  });

  it('Scenario: Guessing is capped — 10 answer 401, the 11th 429 with retry_after, a valid poll is refused too', async () => {
    const ip = '203.0.113.72';
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    const code = memberOf(await finishFlow(t, stub, flow, aung), 'code');
    at('10:00:00');
    for (let n = 0; n < 10; n += 1) {
      const res = await poll(t, newVerifier(), { ip });
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: 'handoff_invalid' });
    }
    at('10:04:00');
    const rows = await audits();
    const eleventh = await poll(t, newVerifier(), { ip });
    expect(eleventh.status).toBe(429);
    expect(eleventh.body).toMatchObject({ code: 'rate_limited', retry_after: 3360 });
    expect(eleventh.headers['retry-after']).toBe('3360');
    // The valid poll of the same IP is refused before the look-up, and the session stays parked.
    const valid = await poll(t, verifier, { ip, code });
    expect(valid.status).toBe(429);
    expect(valid.headers['set-cookie']).toBeUndefined();
    expect(await audits()).toBe(rows);
    // Another IP collects it (still inside its 5 minutes); the hour passing frees the first IP.
    at('10:04:30');
    expect((await poll(t, verifier, { ip: '203.0.113.73', code })).status).toBe(200);
    at('11:00:00');
    expect((await poll(t, newVerifier(), { ip })).status).toBe(401);
  });

  it('Scenario: A wrong one-time code counts as a failure — the 11th call is refused, the right code too', async () => {
    const ip = '203.0.113.79';
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    const code = memberOf(await finishFlow(t, stub, flow, aung), 'code');
    for (let n = 0; n < 10; n += 1) {
      expect((await poll(t, verifier, { ip, code: newVerifier() })).status).toBe(401);
    }
    expect((await poll(t, verifier, { ip, code: newVerifier() })).status).toBe(429);
    expect((await poll(t, verifier, { ip, code })).status).toBe(429);
    expect((await poll(t, verifier, { ip: '203.0.113.80', code })).status).toBe(200);
  });

  it('Scenario: The confirm page shares the counter — unknown tickets count, a valid one is refused after 10', async () => {
    const ip = '203.0.113.81';
    const flow = await startFlow(t, 'pwa', newVerifier());
    const ticket = memberOf(await finishFlow(t, stub, flow, aung), 'ticket');
    for (let n = 0; n < 5; n += 1)
      expect((await confirmInfo(t, newVerifier(), ip)).status).toBe(401);
    for (let n = 0; n < 5; n += 1) {
      expect((await decide(t, newVerifier(), 'cancel', { ip })).status).toBe(401);
    }
    expect((await confirmInfo(t, ticket, ip)).status).toBe(429);
    expect((await decide(t, ticket, 'continue', { ip })).status).toBe(429);
    expect((await decide(t, ticket, 'cancel', { ip: '203.0.113.82' })).status).toBe(200);
  });

  it('Scenario: A malformed verifier is not counted — 11 answers 400, then 401 not 429', async () => {
    const ip = '203.0.113.74';
    for (let n = 0; n < 11; n += 1) {
      const res = await poll(t, '', { ip, body: { verifier: '' } });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation' });
    }
    const twelfth = await poll(t, newVerifier(), { ip });
    expect(twelfth.status).toBe(401);
    expect(twelfth.body).toMatchObject({ code: 'handoff_invalid' });
  });

  it('Scenario: An abandoned sign-in uses one of the IP’s 10 — its last 401 is counted', async () => {
    const ip = '203.0.113.75';
    const abandoned = newVerifier();
    at('10:00:00');
    await startFlow(t, 'shell', abandoned);
    at('10:04:58');
    expect((await poll(t, abandoned, { ip })).status).toBe(202);
    at('10:05:01');
    expect((await poll(t, abandoned, { ip })).status).toBe(401);
    for (let n = 0; n < 9; n += 1) expect((await poll(t, newVerifier(), { ip })).status).toBe(401);
    // 1 + 9 = 10 counted calls: the next one is refused.
    expect((await poll(t, newVerifier(), { ip })).status).toBe(429);
  });

  it('Scenario: Hand-off failures leave the e-mail code working — and OTP attempts never count toward the hand-off', async () => {
    const ip = '203.0.113.76';
    for (let n = 0; n < 10; n += 1) expect((await poll(t, newVerifier(), { ip })).status).toBe(401);
    expect((await poll(t, newVerifier(), { ip })).status).toBe(429);

    // Ko Aung asks for a code from another address, then verifies it from the capped one: no 429.
    expect((await requestCode(t, 'aung@point.test', '203.0.113.77')).status).toBe(202);
    const code = (await latestCode(t, 'aung@point.test')) ?? '';
    const signedIn = await verify(t, 'aung@point.test', code, { ip });
    expect(signedIn.status).toBe(200);
    expect(sessionCookieOf(signedIn)).toBeDefined();
    expect((await poll(t, newVerifier(), { ip })).status).toBe(429);

    // And the other way: 10 processed OTP attempts leave the hand-off counter of that address empty.
    const other = '203.0.113.78';
    for (let n = 0; n < 10; n += 1) {
      expect((await verify(t, 'nobody@point.test', '12345678', { ip: other })).status).toBe(401);
    }
    expect((await verify(t, 'nobody@point.test', '12345678', { ip: other })).status).toBe(429);
    expect((await poll(t, newVerifier(), { ip: other })).status).toBe(401);
  });
});
