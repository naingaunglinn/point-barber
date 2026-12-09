import { describe, expect, it } from 'vitest';

import { challengeOf, createVerifier } from './verifier.js';

// add-android-shell task 2.1 — a fixed verifier and its known SHA-256 (the S256 example of RFC 7636
// appendix B, the same value the API's `challengeOf` test checks), and the shape of a new verifier.
describe('challengeOf', () => {
  it('is the RFC 7636 S256 challenge of the verifier text', async () => {
    expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('is 43 base64url characters whatever the verifier', async () => {
    expect(await challengeOf(createVerifier())).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe('challengeOf input', () => {
  it('refuses text that is not ASCII', async () => {
    await expect(challengeOf('é')).rejects.toThrow(RangeError);
  });
});

describe('createVerifier', () => {
  it('is 32 random bytes as 43 base64url characters', () => {
    expect(createVerifier()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('ends with the two zero bits of 32 bytes in 43 characters', () => {
    for (let n = 0; n < 50; n += 1) {
      const last = createVerifier().slice(-1);
      expect('AEIMQUYcgkosw048'.includes(last)).toBe(true);
    }
  });

  it('is new every time', () => {
    const made = new Set(Array.from({ length: 50 }, () => createVerifier()));
    expect(made.size).toBe(50);
  });

  it('uses every one of the 64 characters over many verifiers', () => {
    const seen = new Set(Array.from({ length: 200 }, () => createVerifier()).join(''));
    expect(seen.size).toBe(64);
  });
});
