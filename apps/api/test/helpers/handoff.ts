import { randomBytes } from 'node:crypto';

import type { TestApp } from './test-app.js';
import { challengeOf } from '../../src/modules/auth/handoff/challenge.js';
import type { OidcStub, StubIdentity } from '../support/oidc-stub.js';

// The shell / PWA Google flow of add-android-shell for the integration tests (P1.AUTH.03 / 04 / 06 and
// the owner's A+B answer of 08/Dec/2026): start with a challenge, finish Google at the stub issuer, then
// the app collects with its verifier (and, for the shell, the one-time code of the deep link) or the
// iPhone app's browser confirms.
export const START = '/api/v1/auth/google/start';
export const CALLBACK = '/api/v1/auth/google/callback';
export const HANDOFF = '/api/v1/auth/handoff';
export const CONFIRM = '/api/v1/auth/handoff/confirm';
export const IP = '203.0.113.60';
/** The installed iPhone app's browser: its label is `iOS · Safari`. */
export const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1.15';

/** A 32-byte verifier as the app makes it: base64url, 43 characters. */
export const newVerifier = (): string => randomBytes(32).toString('base64url');

export async function startFlow(
  t: TestApp,
  client: 'shell' | 'pwa',
  verifier: string,
  query = '',
): Promise<{ state: string; nonce: string; status: number; location: string }> {
  const res = await t.http
    .get(`${START}?client=${client}&challenge=${challengeOf(verifier)}${query}`)
    .set('User-Agent', IPHONE_UA);
  const location = new URL((res.headers.location as string | undefined) ?? 'http://none.test/');
  return {
    status: res.status,
    location: location.href,
    state: location.searchParams.get('state') ?? '',
    nonce: location.searchParams.get('nonce') ?? '',
  };
}

/** Google's answer for a started flow; the callback response of the system browser. */
export function finishFlow(
  t: TestApp,
  stub: OidcStub,
  flow: { state: string; nonce: string },
  identity: Omit<StubIdentity, 'nonce'>,
) {
  const code = stub.issue({ ...identity, nonce: flow.nonce });
  return t.http
    .get(`${CALLBACK}?state=${flow.state}&code=${code}`)
    .set('Cookie', `point_oauth_state=${flow.state}`)
    .set('User-Agent', IPHONE_UA);
}

/** A query member of the callback's `Location` (`code` of the shell's deep link, `device` of the confirm page). */
export function memberOf(res: { headers: Record<string, unknown> }, name: string): string {
  const location = res.headers.location as string;
  return new URL(location.replace(/^point:/, 'https:')).searchParams.get(name) ?? '';
}

/** The `Cookie` header value the callback's confirm cookie becomes in the browser that got it. */
export function confirmCookieOf(res: { headers: Record<string, unknown> }): string | undefined {
  const cookies = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  const found = cookies.find((cookie) => cookie.startsWith('point_handoff_confirm='));
  return found?.split(';')[0];
}

/** The app's poll: `POST /v1/auth/handoff` from `ip`, optionally with the one-time code or a cookie. */
export function poll(
  t: TestApp,
  verifier: string,
  options: { ip?: string; cookie?: string; code?: string; body?: Record<string, unknown> } = {},
) {
  let request = t.http.post(HANDOFF).set('X-Forwarded-For', options.ip ?? IP);
  if (options.cookie !== undefined) request = request.set('Cookie', options.cookie);
  return request.send(
    options.body ?? { verifier, ...(options.code === undefined ? {} : { code: options.code }) },
  );
}

/** The confirm page's call (P1.AUTH.07) from the browser that holds the confirm cookie. */
export function decide(
  t: TestApp,
  decision: 'continue' | 'cancel',
  options: { cookie?: string; body?: Record<string, unknown> } = {},
) {
  let request = t.http.post(CONFIRM).set('X-Forwarded-For', IP);
  if (options.cookie !== undefined) request = request.set('Cookie', options.cookie);
  return request.send(options.body ?? { decision });
}
