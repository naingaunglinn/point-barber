import { describe, expect, it } from 'vitest';

import { B3_TOKEN } from '../../test/attendance-fixtures';
import { isClockToken, tokenOfClockAddress } from './clock-address';

// add-attendance-clock design D9 / reading 18 — the scanner accepts only `<APP_ORIGIN>/clock?t=<43–64 characters>`.
const ORIGIN = 'https://app.point.test';

describe('add-attendance-clock · the poster address', () => {
  it('reads the token of this app’s own address', () => {
    expect(tokenOfClockAddress(`${ORIGIN}/clock?t=${B3_TOKEN}`, ORIGIN)).toBe(B3_TOKEN);
  });

  it.each([
    ['another origin', `https://example.com/clock?t=${B3_TOKEN}`],
    ['another scheme', `http://app.point.test/clock?t=${B3_TOKEN}`],
    ['another path', `${ORIGIN}/today?t=${B3_TOKEN}`],
    ['a longer path', `${ORIGIN}/clock/x?t=${B3_TOKEN}`],
    ['no token', `${ORIGIN}/clock`],
    ['a token of 42 characters', `${ORIGIN}/clock?t=${B3_TOKEN.slice(1)}`],
    ['a token of 65 characters', `${ORIGIN}/clock?t=${B3_TOKEN}${'a'.repeat(22)}`],
    ['a token with a foreign character', `${ORIGIN}/clock?t=${B3_TOKEN.slice(1)}!`],
    ['text that is not an address', 'STAFF ATTENDANCE'],
  ])('refuses %s', (_name, text) => {
    expect(tokenOfClockAddress(text, ORIGIN)).toBeNull();
  });

  it('accepts a token of 43 and of 64 characters and nothing between 1 and 42', () => {
    expect(isClockToken('a'.repeat(43))).toBe(true);
    expect(isClockToken('a'.repeat(64))).toBe(true);
    expect(isClockToken('a'.repeat(42))).toBe(false);
  });
});
