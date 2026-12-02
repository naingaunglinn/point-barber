import { describe, expect, it } from 'vitest';

import { sessionUpdated as sessionUpdatedEntry } from './events.js';
import { isRoom } from './rooms.js';
import { sessionUpdated } from './session-events.js';

// add-realtime-gateway task 1.6 — scenario "The builder's output" (Part 1 §11 · API-RT-03).
const KO_AUNG_USER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a12';

describe('sessionUpdated (task 1.6)', () => {
  it("returns { name, payload: { reason }, rooms: ['user:<id>'] } and nothing else", () => {
    expect(sessionUpdated(KO_AUNG_USER, 'flag_changed')).toStrictEqual({
      name: 'session.updated',
      payload: { reason: 'flag_changed' },
      rooms: [`user:${KO_AUNG_USER}`],
    });
  });

  it('builds a valid room and a payload the catalogue accepts, for each reason', () => {
    for (const reason of [
      'flag_changed',
      'role_changed',
      'scope_changed',
      'settings_changed',
    ] as const) {
      const event = sessionUpdated(KO_AUNG_USER, reason);
      expect(event.rooms.every(isRoom)).toBe(true);
      expect(sessionUpdatedEntry.payload.safeParse(event.payload).success).toBe(true);
      expect(event.rooms).toHaveLength(1);
    }
  });
});
