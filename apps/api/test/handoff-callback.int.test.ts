import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AppConfig } from '../src/common/config/config.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import {
  confirmCookieOf,
  finishFlow,
  memberOf,
  newVerifier,
  poll,
  startFlow,
} from './helpers/handoff.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { OidcStub } from './support/oidc-stub.js';

// add-android-shell task 1.4 — auth spec "The callback parks the session for the shell and the PWA"
// (P1.AUTH.04 · ADR-005 · P1-RULE-02), against the stub issuer.
const mmt = (local: string) => new Date(`${local}+06:30`);
const U = FIXTURE_IDS.users;
const NOT_LINKED = '/login?error=google_not_linked';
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
const sessionsOf = (userId: string) => t.prisma.user_sessions.count({ where: { user_id: userId } });
const cookiesOf = (res: { headers: Record<string, unknown> }) =>
  (res.headers['set-cookie'] as string[] | undefined) ?? [];
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });

describe('add-android-shell · auth · The callback parks the session for the shell and the PWA', () => {
  it('Scenario: The shell’s callback — 302 to the deep link with a one-time code, no session cookie, one new session row', async () => {
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    const before = await sessionsOf(U.E004);
    const res = await finishFlow(t, stub, flow, aung);
    expect(res.status).toBe(302);
    expect(res.headers.location).toMatch(
      /^point:\/\/auth\/handoff\?done=1&code=[A-Za-z0-9_-]{43}$/,
    );
    expect(cookiesOf(res).some((cookie) => cookie.startsWith('point_session='))).toBe(false);
    expect(cookiesOf(res)).toContainEqual(expect.stringMatching(/^point_oauth_state=; Max-Age=0/));
    expect(await sessionsOf(U.E004)).toBe(before + 1);
    // `login.success` is written when the app collects the session (task 1.5), not here.
    expect(await rowsOf(res)).toStrictEqual([]);
  });

  it('every shell callback makes a new one-time code', async () => {
    const codes: string[] = [];
    for (let n = 0; n < 2; n += 1) {
      const flow = await startFlow(t, 'shell', newVerifier());
      codes.push(memberOf(await finishFlow(t, stub, flow, aung), 'code'));
    }
    expect(codes[0]).not.toBe(codes[1]);
  });

  it('Scenario: The installed iPhone app’s callback — no session, a confirm cookie, 302 to the confirm page with the device', async () => {
    const verifier = newVerifier();
    const flow = await startFlow(t, 'pwa', verifier);
    const before = await sessionsOf(U.E004);
    const res = await finishFlow(t, stub, flow, aung);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(
      `${t.app.get(AppConfig).env.APP_ORIGIN}/auth/handoff/confirm?device=iOS%20%C2%B7%20Safari`,
    );
    expect(cookiesOf(res).some((cookie) => cookie.startsWith('point_session='))).toBe(false);
    expect(cookiesOf(res)).toContainEqual(
      expect.stringMatching(
        /^point_handoff_confirm=[A-Za-z0-9_-]{43}; Max-Age=300; Path=\/api\/v1\/auth\/handoff; HttpOnly; Secure; SameSite=Lax$/,
      ),
    );
    expect(await sessionsOf(U.E004)).toBe(before);
    expect(await rowsOf(res)).toStrictEqual([]);
    expect((await poll(t, verifier)).status).toBe(202);
  });

  it('the device on the confirm page is the label of the browser that finished Google, not of the start', async () => {
    const flow = await startFlow(t, 'pwa', newVerifier());
    const code = stub.issue({ ...aung, nonce: flow.nonce });
    const res = await t.http
      .get(`/api/v1/auth/google/callback?state=${flow.state}&code=${code}`)
      .set('Cookie', `point_oauth_state=${flow.state}`)
      .set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/129.0 Safari/537.36');
    expect(memberOf(res, 'device')).toBe('Windows · Chrome');
    expect(confirmCookieOf(res)).toBeDefined();
  });

  it('a shell flow ignores the browser’s own session cookie: nothing is revoked at the callback', async () => {
    const browser = await t.signIn('E004');
    const flow = await startFlow(t, 'shell', newVerifier());
    const code = stub.issue({ ...aung, nonce: flow.nonce });
    await t.http
      .get(`/api/v1/auth/google/callback?state=${flow.state}&code=${code}`)
      .set('Cookie', `point_oauth_state=${flow.state}; ${browser.cookie}`);
    expect(
      (await t.prisma.user_sessions.findUniqueOrThrow({ where: { id: browser.sessionId } }))
        .revoked_at,
    ).toBeNull();
  });

  it('Scenario: An unlinked Google account — 302 to the login error, login.failed, no session', async () => {
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    const sessions = await t.prisma.user_sessions.count();
    const res = await finishFlow(t, stub, flow, {
      sub: 'g-9999',
      email: 'stranger@example.test',
      email_verified: true,
    });
    expect(res.headers.location).toBe(NOT_LINKED);
    expect(await t.prisma.user_sessions.count()).toBe(sessions);
    expect(await rowsOf(res)).toMatchObject([
      { action: 'login.failed', after_data: { method: 'google', cause: 'no_match' } },
    ]);
    // Proposal reading 3: a failed sign-in leaves the challenge pending; the poll simply times out.
    expect((await poll(t, verifier)).status).toBe(202);
  });

  it('a callback after the 5 minutes makes no session and is refused like any failure', async () => {
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    t.clock?.set(mmt('2026-10-05T10:05:01'));
    const sessions = await t.prisma.user_sessions.count();
    const res = await finishFlow(t, stub, flow, aung);
    expect(res.headers.location).toBe(NOT_LINKED);
    expect(await t.prisma.user_sessions.count()).toBe(sessions);
    expect(await rowsOf(res)).toMatchObject([
      { action: 'login.failed', after_data: { cause: 'handoff_expired' } },
    ]);
    expect((await poll(t, verifier)).status).toBe(401);
  });

  it('the activation of an invited user and the stored Google account happen at the callback', async () => {
    const flow = await startFlow(t, 'shell', newVerifier());
    const res = await finishFlow(t, stub, flow, {
      sub: 'g-4004',
      email: 'thida@point.test',
      email_verified: true,
    });
    expect(res.status).toBe(302);
    expect(await t.prisma.users.findUniqueOrThrow({ where: { id: U.E008 } })).toMatchObject({
      status: 1,
      google_subject: 'g-4004',
    });
  });
});
