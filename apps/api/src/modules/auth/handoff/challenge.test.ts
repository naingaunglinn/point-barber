import { describe, expect, it } from 'vitest';

import { challengeOf } from './challenge.js';

// add-android-shell task 1.2 — the S256 example of RFC 7636 appendix B: a fixed verifier and its known
// SHA-256, so the browser and the server agree on one value.
describe('challengeOf', () => {
  it('is the RFC 7636 S256 challenge of the verifier text', () => {
    expect(challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('is always 43 base64url characters', () => {
    expect(challengeOf('x'.repeat(43))).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
