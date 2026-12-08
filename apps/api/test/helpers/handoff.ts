import { randomBytes } from 'node:crypto';

import type { TestApp } from './test-app.js';
import { challengeOf } from '../../src/modules/auth/handoff/challenge.js';
import type { OidcStub, StubIdentity } from '../support/oidc-stub.js';

// The shell / PWA Google flow of add-android-shell for the integration tests (P1.AUTH.03 / 04 / 06):
// start with a challenge, finish Google at the stub issuer, collect with the verifier.
export const START = '/api/v1/auth/google/start';
export const CALLBACK = '/api/v1/auth/google/callback';
export const HANDOFF = '/api/v1/auth/handoff';
export const IP = '203.0.113.60';

/** A 32-byte verifier as the app makes it: base64url, 43 characters. */
export const newVerifier = (): string => randomBytes(32).toString('base64url');

export async function startFlow(
  t: TestApp,
  client: 'shell' | 'pwa',
  verifier: string,
  query = '',
): Promise<{ state: string; nonce: string; status: number; location: string }> {
  const res = await t.http.get(
    `${START}?client=${client}&challenge=${challengeOf(verifier)}${query}`,
  );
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
    .set('Cookie', `point_oauth_state=${flow.state}`);
}

/** The app's poll: `POST /v1/auth/handoff` from `ip`, optionally carrying a session cookie. */
export function poll(
  t: TestApp,
  verifier: string,
  options: { ip?: string; cookie?: string; body?: Record<string, unknown> } = {},
) {
  let request = t.http.post(HANDOFF).set('X-Forwarded-For', options.ip ?? IP);
  if (options.cookie !== undefined) request = request.set('Cookie', options.cookie);
  return request.send(options.body ?? { verifier });
}
