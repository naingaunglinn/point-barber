import { type Room, branchRoom } from '@point/shared';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { BackgroundTasks } from '../http/background-tasks.js';
import { createLogger } from '../logging/logger.js';
import { type DomainEvent, DomainEvents } from './domain-events.js';

// add-realtime-gateway tasks 1.2 and 2.4 — `rooms` is an optional top-level member of DomainEvent, and an
// event that carries `rooms` but has no handler (its name is outside the realtime catalogue) warns once.
const ROOM = branchRoom('0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10');

function build() {
  const lines: Record<string, unknown>[] = [];
  const log = createLogger('debug', {
    write(line: string): void {
      lines.push(JSON.parse(line) as Record<string, unknown>);
    },
  });
  const background = new BackgroundTasks(log);
  return { events: new DomainEvents(background, log), background, lines };
}

describe('DomainEvent.rooms (task 1.2)', () => {
  it('is optional and, when present, a list of rooms — never in the payload', () => {
    expectTypeOf<DomainEvent['rooms']>().toEqualTypeOf<readonly Room[] | undefined>();
    const withoutRooms: DomainEvent = { name: 'booking.slot_released', payload: {} };
    expect(withoutRooms.rooms).toBeUndefined();
  });
});

describe('DomainEvents.deliver — an event with rooms and no handler (task 2.4)', () => {
  it('warns once with the event name and runs no handler', async () => {
    const { events, background, lines } = build();
    const other = vi.fn();
    events.on('visit.started', other);
    events.deliver([{ name: 'visit.rolled_back', payload: {}, rooms: [ROOM] }]);
    await background.drain();
    expect(other).not.toHaveBeenCalled();
    const warns = lines.filter((line) => line['msg'] === 'domain event with rooms has no handler');
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatchObject({ level: 40, event: 'visit.rolled_back' });
  });

  it('is silent for an event without rooms and no handler', async () => {
    const { events, background, lines } = build();
    events.deliver([{ name: 'booking.slot_released', payload: { slot: 1 } }]);
    await background.drain();
    expect(lines).toStrictEqual([]);
  });

  it('is silent when a handler exists, and still runs it', async () => {
    const { events, background, lines } = build();
    const handler = vi.fn();
    events.on('visit.started', handler);
    events.deliver([{ name: 'visit.started', payload: {}, rooms: [ROOM] }]);
    await background.drain();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(lines).toStrictEqual([]);
  });
});
