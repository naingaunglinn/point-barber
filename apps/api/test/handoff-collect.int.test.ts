import { meResponseSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import {
  HANDOFF,
  confirmCookieOf,
  decide,
  finishFlow,
  memberOf,
  newVerifier,
  poll,
  startFlow,
} from './helpers/handoff.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { sessionCookieOf } from './helpers/sign-in.js';
import { OidcStub } from './support/oidc-stub.js';

// add-android-shell task 1.5 — auth spec "The hand-off gives the parked session to the caller that
// holds the verifier" (P1.AUTH.06 · ADR-005 · API-AUTH-01 / 02 · P1-RULE-15), with the owner's answer
// A+B of 08/Dec/2026 (ADR-005 Amendment): the shell's one-time code and the iPhone app's confirm step.
// Against the stub issuer.
const mmt = (local: string) => new Date(`${local}+06:30`);
const U = FIXTURE_IDS.users;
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
const sessions = (userId: string) => t.prisma.user_sessions.count({ where: { user_id: userId } });
const cookiesOf = (res: { headers: Record<string, unknown> }) =>
  (res.headers['set-cookie'] as string[] | undefined) ?? [];
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });

/** A shell flow up to the callback: the verifier and the one-time code of the deep link. */
async function shellParked(identity = aung) {
  const verifier = newVerifier();
  const flow = await startFlow(t, 'shell', verifier);
  const res = await finishFlow(t, stub, flow, identity);
  return { verifier, code: memberOf(res, 'code') };
}

describe('add-android-shell · auth · The hand-off gives the parked session to the caller that holds the verifier', () => {
  it('Scenarios: Pending, then signed in · a second use', async () => {
    const verifier = newVerifier();
    at('10:00:00');
    const flow = await startFlow(t, 'shell', verifier);

    at('10:00:02');
    const pending = await poll(t, verifier);
    expect(pending.status).toBe(202);
    expect(pending.body).toStrictEqual({ status: 'pending' });
    expect(pending.headers['set-cookie']).toBeUndefined();

    at('10:00:10');
    const code = memberOf(await finishFlow(t, stub, flow, aung), 'code');

    at('10:00:20');
    const audits = await t.prisma.audit_events.count();
    const done = await poll(t, verifier, { code });
    expect(done.status).toBe(200);
    expect(meResponseSchema.safeParse(done.body).success).toBe(true);
    expect(done.body).toMatchObject({ user: { id: U.E004 } });
    const cookie = cookiesOf(done).find((value) => value.startsWith('point_session='));
    expect(cookie).toMatch(
      /^point_session=[A-Za-z0-9_-]{43}; Max-Age=34560000; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
    expect(done.headers['cache-control']).toBe('no-store');

    // `login.success` with method google, naming the new session; no other row.
    const rows = await t.prisma.audit_events.findMany({
      where: { request_id: done.headers['x-request-id'] as string },
    });
    expect(rows).toMatchObject([
      {
        action: 'login.success',
        entity_id: U.E004,
        actor_user_id: U.E004,
        after_data: { method: 'google' },
      },
    ]);
    expect(await t.prisma.audit_events.count()).toBe(audits + 1);
    expect(rows[0]?.actor_session_id).toBe(
      (await t.prisma.user_sessions.findFirstOrThrow({ orderBy: { created_at: 'desc' } })).id,
    );

    // The cookie is a working session.
    const me = await t.http
      .get('/api/v1/me')
      .set('Cookie', `point_session=${sessionCookieOf(done)}`);
    expect(me.status).toBe(200);

    at('10:00:22');
    const again = await poll(t, verifier, { code });
    expect(again.status).toBe(401);
    expect(again.body).toMatchObject({ code: 'handoff_invalid' });
  });

  it('Scenario: After five minutes — 401 even though the callback never came', async () => {
    const verifier = newVerifier();
    at('10:00:00');
    await startFlow(t, 'shell', verifier);
    at('10:05:01');
    const res = await poll(t, verifier);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'handoff_invalid' });
  });

  it('a session parked at 10:04 is gone at 10:05:00, five minutes after the start', async () => {
    const verifier = newVerifier();
    at('10:00:00');
    const flow = await startFlow(t, 'shell', verifier);
    at('10:04:00');
    const code = memberOf(await finishFlow(t, stub, flow, aung), 'code');
    at('10:05:00');
    expect((await poll(t, verifier, { code })).status).toBe(401);
  });

  it('Scenario: Without the CSRF header — 403 csrf and the parked session stays parked', async () => {
    const { verifier, code } = await shellParked();
    const refused = await t.raw.post(HANDOFF).send({ verifier, code });
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'csrf' });
    expect((await poll(t, verifier, { code })).status).toBe(200);
  });

  it('Scenario: Signing in again on the same phone — the held session is revoked with reason 1', async () => {
    const held = await t.signIn('E004');
    const { verifier, code } = await shellParked();
    at('10:00:30');
    const done = await poll(t, verifier, { code, cookie: held.cookie });
    expect(done.status).toBe(200);
    expect(
      await t.prisma.user_sessions.findUniqueOrThrow({ where: { id: held.sessionId } }),
    ).toMatchObject({ revoked_at: mmt('2026-10-05T10:00:30'), revoke_reason: 1 });
    const newToken = sessionCookieOf(done);
    expect(newToken).toBeDefined();
    expect(newToken).not.toBe(held.token);
    expect((await t.http.get('/api/v1/me').set('Cookie', held.cookie)).status).toBe(401);
    expect((await t.http.get('/api/v1/me').set('Cookie', `point_session=${newToken}`)).status).toBe(
      200,
    );
    // The revocation is audited in the same request as the login.
    const rows = await t.prisma.audit_events.findMany({
      where: { request_id: done.headers['x-request-id'] as string },
      orderBy: { action: 'asc' },
    });
    expect(rows.map((row) => row.action)).toStrictEqual(['login.success', 'session.revoked']);
  });

  it('an unknown or already revoked cookie does not stop the hand-off', async () => {
    const { verifier, code } = await shellParked();
    const done = await poll(t, verifier, { code, cookie: `point_session=${'z'.repeat(43)}` });
    expect(done.status).toBe(200);
  });

  it('a malformed verifier or code answers 400 validation on that member', async () => {
    const res = await poll(t, '', { body: { verifier: 'short' } });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'verifier' }] });
    const badCode = await poll(t, '', { body: { verifier: newVerifier(), code: 'nope' } });
    expect(badCode.status).toBe(400);
    expect(badCode.body).toMatchObject({ errors: [{ field: 'code' }] });
  });

  it('a pending or refused poll writes no audit row', async () => {
    const verifier = newVerifier();
    await startFlow(t, 'shell', verifier);
    const before = await t.prisma.audit_events.count();
    expect((await poll(t, verifier)).status).toBe(202);
    expect((await poll(t, newVerifier())).status).toBe(401);
    expect(await t.prisma.audit_events.count()).toBe(before);
  });
});

// Owner A+B (08/Dec/2026), Dev 2's review of #373: a start link made by someone else must not hand the
// signer's session to whoever holds the verifier of that link.
describe('add-android-shell · auth · The shell hand-off needs the one-time code of the deep link', () => {
  it('Scenario: The verifier alone gets nothing — the poll stays pending and the session stays parked', async () => {
    const { verifier, code } = await shellParked();
    const alone = await poll(t, verifier);
    expect(alone.status).toBe(202);
    expect(alone.body).toStrictEqual({ status: 'pending' });
    expect(cookiesOf(alone)).toStrictEqual([]);
    expect((await poll(t, verifier, { code })).status).toBe(200);
  });

  it('Scenario: A wrong code is refused with 401 and the right one still works', async () => {
    const { verifier, code } = await shellParked();
    const wrong = await poll(t, verifier, { code: newVerifier() });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toMatchObject({ code: 'handoff_invalid' });
    expect(cookiesOf(wrong)).toStrictEqual([]);
    expect((await poll(t, verifier, { code })).status).toBe(200);
  });

  it('Scenario: The code alone, with another verifier, gets nothing', async () => {
    const { code } = await shellParked();
    const res = await poll(t, newVerifier(), { code });
    expect(res.status).toBe(401);
  });

  it('Scenario: The attack of the review — U Kyaw Zin signs in on a link made by someone else', async () => {
    // The attacker made V and sends `…/start?client=shell&challenge=S256(V)`; the victim finishes Google.
    const victim = { sub: 'g-1001', email: 'aung@point.test', email_verified: true };
    const attackerVerifier = newVerifier();
    const flow = await startFlow(t, 'shell', attackerVerifier);
    const callback = await finishFlow(t, stub, flow, victim);
    // The code goes to the victim's browser address only; the attacker holds just V.
    expect(callback.status).toBe(302);
    for (const guess of [undefined, newVerifier()]) {
      const stolen = await poll(t, attackerVerifier, guess === undefined ? {} : { code: guess });
      expect(stolen.status).not.toBe(200);
      expect(sessionCookieOf(stolen)).toBeUndefined();
    }
  });
});

describe('add-android-shell · auth · The installed iPhone app’s sign-in is confirmed in the browser before a session exists', () => {
  /** A PWA flow up to the callback: the verifier and the confirm cookie of the browser that signed in. */
  async function awaitingConfirm(identity = aung) {
    const verifier = newVerifier();
    const flow = await startFlow(t, 'pwa', verifier);
    const cookie = confirmCookieOf(await finishFlow(t, stub, flow, identity)) ?? '';
    return { verifier, cookie };
  }

  it('Scenario: Continue makes and parks the session, and the verifier alone collects it', async () => {
    const { verifier, cookie } = await awaitingConfirm();
    const before = await sessions(U.E004);
    at('10:00:20');
    expect((await poll(t, verifier)).status).toBe(202);
    const audits = await t.prisma.audit_events.count();

    at('10:00:30');
    const decided = await decide(t, 'continue', { cookie });
    expect(decided.status).toBe(200);
    expect(decided.body).toStrictEqual({ status: 'confirmed' });
    expect(cookiesOf(decided)).toContainEqual(
      expect.stringMatching(/^point_handoff_confirm=; Max-Age=0; Path=\/api\/v1\/auth\/handoff;/),
    );
    expect(cookiesOf(decided).some((value) => value.startsWith('point_session='))).toBe(false);
    expect(await sessions(U.E004)).toBe(before + 1);
    expect(await t.prisma.audit_events.count()).toBe(audits);

    const done = await poll(t, verifier);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ user: { id: U.E004 } });
    expect(sessionCookieOf(done)).toBeDefined();
    expect(await rowsOf(done)).toMatchObject([
      { action: 'login.success', after_data: { method: 'google' } },
    ]);
  });

  it('Scenario: Cancel drops the flow — no session, the next poll is 401', async () => {
    const { verifier, cookie } = await awaitingConfirm();
    const before = await sessions(U.E004);
    const decided = await decide(t, 'cancel', { cookie });
    expect(decided.status).toBe(200);
    expect(decided.body).toStrictEqual({ status: 'cancelled' });
    expect(await sessions(U.E004)).toBe(before);
    const after = await poll(t, verifier);
    expect(after.status).toBe(401);
    expect(after.body).toMatchObject({ code: 'handoff_invalid' });
  });

  it('Scenario: Twice, or without the cookie — 401 handoff_invalid', async () => {
    const { cookie } = await awaitingConfirm();
    expect((await decide(t, 'continue', { cookie })).status).toBe(200);
    const again = await decide(t, 'continue', { cookie });
    expect(again.status).toBe(401);
    expect(again.body).toMatchObject({ code: 'handoff_invalid' });
    const other = await decide(t, 'continue');
    expect(other.status).toBe(401);
    expect(
      (await decide(t, 'cancel', { cookie: `point_handoff_confirm=${'z'.repeat(43)}` })).status,
    ).toBe(401);
  });

  it('the cookie of one flow cannot decide another, and the decision of one leaves the other waiting', async () => {
    const first = await awaitingConfirm();
    const second = await awaitingConfirm();
    expect((await decide(t, 'cancel', { cookie: first.cookie })).status).toBe(200);
    expect((await poll(t, first.verifier)).status).toBe(401);
    expect((await poll(t, second.verifier)).status).toBe(202);
    expect((await decide(t, 'continue', { cookie: second.cookie })).status).toBe(200);
    expect((await poll(t, second.verifier)).status).toBe(200);
  });

  it('Scenario: The PWA link sent by Viber — nobody gets a session unless the signer presses Continue', async () => {
    // The attacker's verifier V is in a link the victim opens; the victim finishes Google and sees the
    // confirm page. Without a press there is no session at all, and Cancel ends it.
    const { verifier, cookie } = await awaitingConfirm();
    const before = await sessions(U.E004);
    for (let n = 0; n < 3; n += 1) {
      const stolen = await poll(t, verifier);
      expect(stolen.status).toBe(202);
      expect(sessionCookieOf(stolen)).toBeUndefined();
    }
    expect(await sessions(U.E004)).toBe(before);
    await decide(t, 'cancel', { cookie });
    expect((await poll(t, verifier)).status).toBe(401);
    expect(await sessions(U.E004)).toBe(before);
  });

  it('a page left open: at 10:05:01 the poll is 401 and a Continue is refused with no session', async () => {
    const { verifier, cookie } = await awaitingConfirm();
    at('10:05:01');
    const before = await sessions(U.E004);
    expect((await decide(t, 'continue', { cookie })).status).toBe(401);
    expect(await sessions(U.E004)).toBe(before);
    expect((await poll(t, verifier)).status).toBe(401);
  });

  it('the confirm answer needs the CSRF header, and a bad decision is 400', async () => {
    const { cookie } = await awaitingConfirm();
    const raw = await t.raw
      .post('/api/v1/auth/handoff/confirm')
      .set('Cookie', cookie)
      .send({ decision: 'continue' });
    expect(raw.status).toBe(403);
    const bad = await decide(t, 'continue', { cookie, body: { decision: 'maybe' } });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ errors: [{ field: 'decision' }] });
    expect((await decide(t, 'cancel', { cookie })).status).toBe(200);
  });

  it('the activation of an invited user happens at Continue, not at the callback', async () => {
    const thida = { sub: 'g-4004', email: 'thida@point.test', email_verified: true };
    const { cookie } = await awaitingConfirm(thida);
    expect((await t.prisma.users.findUniqueOrThrow({ where: { id: U.E008 } })).status).not.toBe(1);
    await decide(t, 'continue', { cookie });
    expect(await t.prisma.users.findUniqueOrThrow({ where: { id: U.E008 } })).toMatchObject({
      status: 1,
      google_subject: 'g-4004',
    });
  });
});
