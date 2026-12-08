import { meResponseSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import { HANDOFF, finishFlow, newVerifier, poll, startFlow } from './helpers/handoff.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { sessionCookieOf } from './helpers/sign-in.js';
import { OidcStub } from './support/oidc-stub.js';

// add-android-shell task 1.5 — auth spec "The hand-off gives the parked session to the caller that
// holds the verifier" (P1.AUTH.06 · ADR-005 · API-AUTH-01 / 02 · P1-RULE-15), against the stub issuer.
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
    await finishFlow(t, stub, flow, aung);

    at('10:00:20');
    const audits = await t.prisma.audit_events.count();
    const done = await poll(t, verifier);
    expect(done.status).toBe(200);
    expect(meResponseSchema.safeParse(done.body).success).toBe(true);
    expect(done.body).toMatchObject({ user: { id: U.E004 } });
    const cookie = ((done.headers['set-cookie'] as string[] | undefined) ?? []).find((value) =>
      value.startsWith('point_session='),
    );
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
    const again = await poll(t, verifier);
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
    await finishFlow(t, stub, flow, aung);
    at('10:05:00');
    expect((await poll(t, verifier)).status).toBe(401);
  });

  it('Scenario: Without the CSRF header — 403 csrf and the parked session stays parked', async () => {
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    await finishFlow(t, stub, flow, aung);
    const refused = await t.raw.post(HANDOFF).send({ verifier });
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'csrf' });
    expect((await poll(t, verifier)).status).toBe(200);
  });

  it('Scenario: Signing in again on the same phone — the held session is revoked with reason 1', async () => {
    const held = await t.signIn('E004');
    const verifier = newVerifier();
    const flow = await startFlow(t, 'shell', verifier);
    await finishFlow(t, stub, flow, aung);
    at('10:00:30');
    const done = await poll(t, verifier, { cookie: held.cookie });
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
    const verifier = newVerifier();
    const flow = await startFlow(t, 'pwa', verifier);
    await finishFlow(t, stub, flow, aung);
    const done = await poll(t, verifier, { cookie: `point_session=${'z'.repeat(43)}` });
    expect(done.status).toBe(200);
  });

  it('a malformed verifier answers 400 validation on verifier', async () => {
    const res = await poll(t, '', { body: { verifier: 'short' } });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'verifier' }] });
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
