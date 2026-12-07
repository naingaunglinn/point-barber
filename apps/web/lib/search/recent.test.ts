// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearRecentSearches, recentSearches, rememberSearch } from './recent';

// add-global-search task 3.5 — "Recent searches are kept only in the open tab" (AD-NAV-05 · D-CUS-02 · owner
// GS-B): the last five, newest first, a repeat moved up, keyed by the user, `sessionStorage` only, a blocked
// storage leaves the box working, Sign out clears them.
const HNIN = '0199a3f2-0000-7000-8002-00000000e002';
const AUNG = '0199a3f2-0000-7000-8002-00000000e004';

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('recent searches', () => {
  it('Scenario: The two last searches — B3-2026-SEP-00006 above su', () => {
    rememberSearch(HNIN, 'su');
    rememberSearch(HNIN, 'B3-2026-SEP-00006');
    expect(recentSearches(HNIN)).toStrictEqual(['B3-2026-SEP-00006', 'su']);
  });

  it('Scenario: Five at most — six different searches leave the latest five', () => {
    for (const text of ['one', 'two', 'three', 'four', 'five', 'six']) rememberSearch(HNIN, text);
    expect(recentSearches(HNIN)).toStrictEqual(['six', 'five', 'four', 'three', 'two']);
  });

  it('a repeat moves to the top and is not listed twice; the text is stored trimmed', () => {
    rememberSearch(HNIN, 'su');
    rememberSearch(HNIN, 'mya');
    rememberSearch(HNIN, '  su ');
    expect(recentSearches(HNIN)).toStrictEqual(['su', 'mya']);
    rememberSearch(HNIN, '   ');
    expect(recentSearches(HNIN)).toStrictEqual(['su', 'mya']);
  });

  it('is kept per user — Ko Aung does not see Ma Hnin’s searches', () => {
    rememberSearch(HNIN, 'su');
    expect(recentSearches(AUNG)).toStrictEqual([]);
  });

  it('Scenario: Nothing outlives the tab — localStorage never holds a search', () => {
    rememberSearch(HNIN, 'su');
    rememberSearch(HNIN, 'B3-2026-SEP-00006');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.getItem(`point.search.recent.${HNIN}`)).toBe(
      JSON.stringify(['B3-2026-SEP-00006', 'su']),
    );
  });

  it('Scenario: Sign out clears them — every user’s list of the tab', () => {
    rememberSearch(HNIN, 'su');
    rememberSearch(AUNG, 'mya');
    window.sessionStorage.setItem('other.key', 'kept');
    clearRecentSearches();
    expect([recentSearches(HNIN), recentSearches(AUNG)]).toStrictEqual([[], []]);
    expect(window.sessionStorage.getItem('other.key')).toBe('kept');
  });

  it('a blocked sessionStorage leaves the box working — nothing is thrown, nothing is listed', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => rememberSearch(HNIN, 'su')).not.toThrow();
    expect(recentSearches(HNIN)).toStrictEqual([]);
    expect(() => clearRecentSearches()).not.toThrow();
  });

  it('a damaged value is read as no searches', () => {
    window.sessionStorage.setItem(`point.search.recent.${HNIN}`, '{"not":"a list"}');
    expect(recentSearches(HNIN)).toStrictEqual([]);
    window.sessionStorage.setItem(`point.search.recent.${HNIN}`, 'not json');
    expect(recentSearches(HNIN)).toStrictEqual([]);
  });
});
