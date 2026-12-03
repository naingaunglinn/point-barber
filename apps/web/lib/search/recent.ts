import { z } from 'zod';

// Recent searches (add-global-search design D4 · owner GS-B = A · D-CUS-02): the last five texts a user opened
// a result from, newest first, in the tab's `sessionStorage` only — keyed by the user's id — so a new tab
// starts empty and a shared device keeps no customer name or phone. Never `localStorage`, never the server.
// Storage may be blocked or full: every read and write is guarded, and the box works without it.

const PREFIX = 'point.search.recent.';
export const RECENT_MAX = 5;
const textsSchema = z.array(z.string());

const keyOf = (userId: string): string => `${PREFIX}${userId}`;

/** The user's recent searches, newest first; none when the storage is blocked or holds something else. */
export function recentSearches(userId: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(keyOf(userId));
    if (raw === null) return [];
    const parsed = textsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Records `text` (trimmed) at the top; the same text again moves up, and only five are kept. */
export function rememberSearch(userId: string, text: string): void {
  const trimmed = text.trim();
  if (trimmed === '') return;
  const next = [trimmed, ...recentSearches(userId).filter((entry) => entry !== trimmed)].slice(
    0,
    RECENT_MAX,
  );
  try {
    window.sessionStorage.setItem(keyOf(userId), JSON.stringify(next));
  } catch {
    // Blocked or full: the search just is not remembered.
  }
}

/** Sign out: every user's list of this tab goes. */
export function clearRecentSearches(): void {
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.sessionStorage.length; index += 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(PREFIX) === true) keys.push(key);
    }
    for (const key of keys) window.sessionStorage.removeItem(key);
  } catch {
    // Blocked storage holds nothing to clear.
  }
}
