import type { RealtimeEnvelope, Room } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { IN_MEMORY_PUBLISHER_KEEPS, InMemoryRealtimePublisher } from './in-memory-publisher.js';

// add-realtime-gateway task 2.2 — the in-memory fake records what was sent and opens no socket.
const ROOM = 'company' satisfies Room;
const envelope = (event: string): RealtimeEnvelope => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: null,
  entity_type: null,
  entity_id: null,
  actor_user_id: null,
  data: {},
});

describe('InMemoryRealtimePublisher', () => {
  it('records published messages, session messages and disconnects', () => {
    const publisher = new InMemoryRealtimePublisher();
    publisher.publish({ rooms: [ROOM], envelope: envelope('session.updated') });
    publisher.sendToSession('s1', envelope('session.revoked'));
    publisher.disconnectSession('s1');
    expect(publisher.published()).toStrictEqual(['session.updated']);
    expect(publisher.sessionMessages.map((m) => m.session_id)).toStrictEqual(['s1']);
    expect(publisher.disconnectedSessions).toStrictEqual(['s1']);
    publisher.clear();
    expect(publisher.messages).toStrictEqual([]);
  });

  it('keeps the newest messages only, so a running process never grows without bound', () => {
    const publisher = new InMemoryRealtimePublisher();
    for (let n = 0; n < IN_MEMORY_PUBLISHER_KEEPS + 5; n += 1) {
      publisher.publish({ rooms: [ROOM], envelope: envelope(`e${String(n)}`) });
    }
    expect(publisher.messages).toHaveLength(IN_MEMORY_PUBLISHER_KEEPS);
    expect(publisher.messages[0]?.envelope.event).toBe('e5');
  });
});
