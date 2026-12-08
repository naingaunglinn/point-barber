import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { challengeOf } from '../src/modules/auth/handoff/challenge.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import { START, newVerifier, poll, startFlow } from './helpers/handoff.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { OidcStub } from './support/oidc-stub.js';

// add-android-shell task 1.3 — auth spec "Google start accepts the shell and PWA clients with a
// challenge" (P1.AUTH.03 · ADR-005 · reading 2), against the stub issuer.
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

describe('add-android-shell · auth · Google start accepts the shell and PWA clients with a challenge', () => {
  it.each(['shell', 'pwa'] as const)(
    'Scenario: The %s starts — 302 to Google, and the hand-off answers 202 pending',
    async (client) => {
      const verifier = newVerifier();
      const flow = await startFlow(t, client, verifier);
      expect(flow.status).toBe(302);
      expect(flow.location.startsWith(`${stub.issuer}/authorize`)).toBe(true);
      const res = await poll(t, verifier);
      expect(res.status).toBe(202);
      expect(res.body).toStrictEqual({ status: 'pending' });
    },
  );

  it('a challenge that was never started answers 401 handoff_invalid', async () => {
    const res = await poll(t, newVerifier());
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'handoff_invalid' });
  });

  it('Scenario: A shell start without a challenge — 400 on challenge, nothing registered', async () => {
    const res = await t.http.get(`${START}?client=shell`);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'challenge' }] });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it.each(['abc', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}+`])(
    'a malformed challenge %j with client=pwa answers 400 on challenge',
    async (challenge) => {
      const res = await t.http.get(
        `${START}?client=pwa&challenge=${encodeURIComponent(challenge)}`,
      );
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'challenge' }] });
    },
  );

  it('Scenario: An unknown client — 400 on client', async () => {
    const res = await t.http.get(`${START}?client=tv&challenge=${'a'.repeat(43)}`);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'client' }] });
  });

  it('client=web ignores a challenge: the redirect works and nothing is registered', async () => {
    const verifier = newVerifier();
    const challenge = challengeOf(verifier);
    expect((await t.http.get(`${START}?challenge=${challenge}`)).status).toBe(302);
    expect((await t.http.get(`${START}?client=web&challenge=${challenge}`)).status).toBe(302);
    expect((await poll(t, verifier)).status).toBe(401);
  });

  it('two flows are pending side by side, each under its own verifier', async () => {
    const [one, two] = [newVerifier(), newVerifier()];
    await startFlow(t, 'shell', one);
    await startFlow(t, 'pwa', two);
    expect((await poll(t, one)).status).toBe(202);
    expect((await poll(t, two)).status).toBe(202);
  });
});
