import { createHash } from 'node:crypto';

/**
 * `base64url(SHA-256(verifier))`, the verifier taken as its text (PKCE-style, RFC 7636 S256): the
 * 43-character challenge the app puts in the start URL and the server looks the parked session up by
 * (ADR-005 decision 4 · ADR-003 action item 3). The web side computes the same value in
 * `packages/shared/src/shell/` (add-android-shell task 2.1).
 */
export const challengeOf = (verifier: string): string =>
  createHash('sha256').update(verifier, 'utf8').digest('base64url');
