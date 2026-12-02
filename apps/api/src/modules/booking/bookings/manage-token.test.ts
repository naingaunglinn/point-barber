import { describe, expect, it } from 'vitest';

import { hashManageToken, isManageToken, manageUrl } from './manage-token.js';

// add-staff-booking task 2.3 — spec "The manage token is client-made, checked and stored only as its hash"
// (D-BKG-11 · ADR-004 · API-IDEM-03): T1 is 43 × A, T2 is 43 × B (spec-fixtures tokens).
const T1 = 'A'.repeat(43);
const T2 = 'B'.repeat(43);

describe('isManageToken', () => {
  it('accepts 43 characters of base64url, `_` and `-` included', () => {
    expect(isManageToken(T1)).toBe(true);
    expect(isManageToken(`${'a-_'.repeat(14)}Z`)).toBe(true);
    expect(isManageToken('0123456789_-abcdefghijklmnopqrstuvwxyzABCDEFG')).toBe(true);
  });

  it('refuses 42 and 44 characters', () => {
    expect(isManageToken('A'.repeat(42))).toBe(false);
    expect(isManageToken('A'.repeat(44))).toBe(false);
    expect(isManageToken('')).toBe(false);
  });

  it('refuses a character outside base64url: `+`, `/`, `=`, a space, a newline', () => {
    expect(isManageToken(`${'A'.repeat(42)}+`)).toBe(false);
    expect(isManageToken(`${'A'.repeat(42)}/`)).toBe(false);
    expect(isManageToken(`${'A'.repeat(42)}=`)).toBe(false);
    expect(isManageToken(`${'A'.repeat(42)} `)).toBe(false);
    expect(isManageToken(`${T1}\n`)).toBe(false);
  });

  it('refuses a value that is not a string', () => {
    expect(isManageToken(undefined)).toBe(false);
    expect(isManageToken(null)).toBe(false);
    expect(isManageToken(43)).toBe(false);
    expect(isManageToken([T1])).toBe(false);
  });
});

describe('hashManageToken', () => {
  it('is the lowercase-hex SHA-256 of the raw token — 64 characters', () => {
    expect(hashManageToken(T1)).toBe(
      '0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a',
    );
    expect(hashManageToken(T2)).toBe(
      '412dc46cc9e3cb26f29f7c1415c556349af62904c5d15b0a2d8cfdc5cfa22b34',
    );
    expect(hashManageToken(T1)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('differs for another token and never contains the token', () => {
    expect(hashManageToken(T1)).not.toBe(hashManageToken(T2));
    expect(hashManageToken(T1)).not.toContain(T1);
  });
});

describe('manageUrl', () => {
  it('is SITE_ORIGIN/booking/<token>', () => {
    expect(manageUrl('https://point.test', T1)).toBe(`https://point.test/booking/${T1}`);
  });
});
