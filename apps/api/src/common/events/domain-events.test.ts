import { describe, expect, it, vi } from 'vitest';

import { BackgroundTasks } from '../http/background-tasks.js';
import { type DomainEvent, DomainEvents } from './domain-events.js';

// add-notifications-inbox task 1.4 — `rooms` is optional on a DomainEvent (design D11): the events of
// `visit.*` and `sale.*` have none and are delivered as before; an event with rooms reaches the handler
// with them top-level.
const background = { run: (work: () => unknown) => void work() } as unknown as BackgroundTasks;

describe('DomainEvents.deliver', () => {
  it('delivers an event without rooms', () => {
    const events = new DomainEvents(background);
    const handler = vi.fn();
    events.on('visit.created', handler);
    const event: DomainEvent = { name: 'visit.created', payload: { id: 'v1' } };
    events.deliver([event]);
    expect(handler).toHaveBeenCalledWith(event);
  });

  it('delivers an event with its rooms next to the payload', () => {
    const events = new DomainEvents(background);
    const handler = vi.fn();
    events.on('notification.created', handler);
    const event: DomainEvent = {
      name: 'notification.created',
      rooms: ['user:u1'],
      payload: { unread_count: 3 },
    };
    events.deliver([event]);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({ rooms: ['user:u1'] });
  });
});
