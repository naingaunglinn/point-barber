import { type Room, branchRoom, userRoom } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { RealtimeBridge } from '../src/modules/platform/realtime/bridge.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-realtime-gateway task 2.1 — the bridge from a committed event to the publisher (ADR-002 event rule ·
// API-RT-02 · ADR-008), against real PostgreSQL and the in-memory publisher. Scenarios: "A committed START",
// "A rolled-back transaction", "A refused request", "The no-show alarm at 2:00 PM" (the job path), "The first
// attempt fails after the event was collected", "No rooms", "A malformed room", "Duplicate rooms", "A payload
// with an amount reaches the gateway", "An undeclared member", "The publisher throws".
const B3 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10';
const KO_AUNG = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a12';
const VISIT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13';
const SALE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14';
const E004 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a15';

let t: TestApp;
let runner: TransactionRunner;
let events: DomainEvents;
let background: BackgroundTasks;
let prisma: PrismaService;
let publisher: InMemoryRealtimePublisher;
const committedWhenRan: string[] = [];
let xid = '';

const rooms: readonly Room[] = [branchRoom(B3), userRoom(KO_AUNG)];
const started = {
  visit_id: VISIT,
  sale_id: SALE,
  branch_id: B3,
  performed_by_employee_id: E004,
  started_at: '2026-10-05T10:05:00+06:30',
  is_late_entry: false,
  proxy_reason: null,
  actor_user_id: KO_AUNG,
};
const finished = {
  sale_id: SALE,
  visit_id: VISIT,
  receipt_number: 'B3-2026-OCT-00001',
  business_date: '2026-10-05',
  finished_by_user_id: KO_AUNG,
  branch_id: B3,
  actor_user_id: KO_AUNG,
};

beforeAll(async () => {
  t = await startTestApp({ now: new Date('2026-10-05T03:35:00Z') });
  runner = t.app.get(TransactionRunner);
  events = t.app.get(DomainEvents);
  background = t.app.get(BackgroundTasks);
  prisma = t.app.get(PrismaService);
  const bound = t.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  publisher = bound;
  // Registered after the bridge's handler of the same name: when it runs, the transaction has committed.
  events.on('visit.started', async () => {
    const rows = await prisma.$queryRaw<{ s: string }[]>`
      SELECT pg_xact_status(${xid}::xid8)::text AS s`;
    committedWhenRan.push(rows[0]?.s ?? '');
  });
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  // The visit / sale family leaves at most once per second per branch (task 4.2): every test starts afresh.
  t.app.get(RealtimeBridge).resetCoalescing();
  publisher.clear();
  committedWhenRan.length = 0;
  t.logs.length = 0;
});

async function currentXid(tx: Parameters<Parameters<TransactionRunner['run']>[0]>[0]) {
  const rows = await tx.$queryRaw<{ x: string }[]>`SELECT pg_current_xact_id()::text AS x`;
  return rows[0]?.x ?? '';
}

const errorLines = () => t.logs.filter((line) => line['level'] === 50);

describe('after commit only (ADR-002 event rule)', () => {
  it('A committed START: published once, after the transaction committed', async () => {
    await runner.run(async (tx) => {
      xid = await currentXid(tx);
      events.collect({ name: 'visit.started', payload: started, rooms });
      expect(publisher.messages).toHaveLength(0);
    });
    await background.drain();
    expect(committedWhenRan).toStrictEqual(['committed']);
    expect(publisher.messages).toHaveLength(1);
    expect(publisher.messages[0]).toStrictEqual({
      rooms,
      envelope: {
        event: 'visit.started',
        at: '2026-10-05T10:05:00+06:30',
        branch_id: B3,
        entity_type: 'visits',
        entity_id: VISIT,
        actor_user_id: KO_AUNG,
        data: {
          visit_id: VISIT,
          sale_id: SALE,
          performed_by_employee_id: E004,
          started_at: '2026-10-05T10:05:00+06:30',
          is_late_entry: false,
          proxy_reason: null,
        },
      },
    });
  });

  it('A rolled-back transaction: a throw after collect publishes nothing', async () => {
    await expect(
      runner.run(async () => {
        events.collect({ name: 'visit.started', payload: started, rooms });
        await Promise.resolve();
        throw new Error('rule failed');
      }),
    ).rejects.toThrow('rule failed');
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
  });

  it('A refused request collects nothing and publishes nothing', async () => {
    const answer = await t.http.get('/api/v1/me');
    expect(answer.status).toBe(401);
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
  });
});

describe('a job transaction (no request context)', () => {
  it('the first attempt that throws after collect delivers nothing; the retry delivers once', async () => {
    const attempt = async (fail: boolean) =>
      runner.run(async () => {
        events.collect({ name: 'sale.finished', payload: finished, rooms });
        await Promise.resolve();
        if (fail) throw new Error('attempt failed');
      });
    await expect(attempt(true)).rejects.toThrow('attempt failed');
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
    await attempt(false);
    await background.drain();
    expect(publisher.published()).toStrictEqual(['sale.finished']);
    expect(publisher.messages[0]?.envelope.actor_user_id).toBe(KO_AUNG);
  });

  it('a system event has no actor: the envelope has null branch and actor, data holds the payload', async () => {
    await runner.run(() => {
      events.collect({
        name: 'session.revoked',
        payload: { session_id: SALE, revoke_reason: 4 },
        rooms: [userRoom(KO_AUNG)],
      });
      return Promise.resolve();
    });
    await background.drain();
    expect(publisher.messages[0]?.envelope).toMatchObject({
      event: 'session.revoked',
      branch_id: null,
      actor_user_id: null,
      entity_type: null,
      data: { session_id: SALE, revoke_reason: 4 },
    });
  });
});

describe('the rooms of an event', () => {
  const collect = (name: string, payload: Record<string, unknown>, list?: readonly Room[]) =>
    runner.run(() => {
      events.collect({ name, payload, ...(list === undefined ? {} : { rooms: list }) });
      return Promise.resolve();
    });

  it('No rooms: nothing is published, the in-process handlers still run', async () => {
    await collect('visit.started', started);
    await collect('visit.started', started, []);
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
    expect(errorLines()).toStrictEqual([]);
  });

  it('A malformed room: the whole event is unsent, even for the valid room, with one error line', async () => {
    // `branch:` is not a Room; the cast-free way to build the list is the shape the spec names.
    const malformed: readonly Room[] = ['branch:', 'company'];
    await collect('visit.started', started, malformed);
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
    expect(errorLines()).toHaveLength(1);
    expect(errorLines()[0]).toMatchObject({ event: 'visit.started' });
  });

  it('Duplicate rooms count once', async () => {
    await collect('visit.started', started, [userRoom(KO_AUNG), userRoom(KO_AUNG)]);
    await background.drain();
    expect(publisher.messages).toHaveLength(1);
    expect(publisher.messages[0]?.rooms).toStrictEqual([userRoom(KO_AUNG)]);
  });
});

describe('what the payload may hold', () => {
  const collect = (name: string, payload: Record<string, unknown>) =>
    runner.run(() => {
      events.collect({ name, payload, rooms });
      return Promise.resolve();
    });

  it('A payload with an amount: unsent, the error line names the event and the member, never the value', async () => {
    await collect('sale.finished', { ...finished, paid_amount: 10000 });
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
    expect(errorLines()).toHaveLength(1);
    expect(errorLines()[0]).toMatchObject({ event: 'sale.finished', member: 'paid_amount' });
    expect(JSON.stringify(t.logs)).not.toContain('10000');
  });

  it('An undeclared member: unsent, the line names visit.completed and note, never the text', async () => {
    await collect('visit.completed', {
      visit_id: VISIT,
      sale_id: SALE,
      status: 2,
      branch_id: B3,
      actor_user_id: KO_AUNG,
      note: 'customer late',
    });
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
    expect(errorLines()[0]).toMatchObject({ event: 'visit.completed', member: 'note' });
    expect(JSON.stringify(t.logs)).not.toContain('customer late');
  });

  it('A name outside the catalogue warns once and is not published', async () => {
    await collect('visit.rolled_back', { visit_id: VISIT });
    await background.drain();
    expect(publisher.messages).toStrictEqual([]);
    const warns = t.logs.filter((line) => line['msg'] === 'domain event with rooms has no handler');
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatchObject({ event: 'visit.rolled_back' });
  });
});

describe('a failed publish never fails the business action', () => {
  it('the publisher throws on visit.finished; the commit stands and sale.finished is still published', async () => {
    const original = publisher.publish.bind(publisher);
    publisher.publish = (message) => {
      if (message.envelope.event === 'visit.finished') throw new Error('publisher down');
      original(message);
    };
    try {
      const result = await runner.run(() => {
        events.collect({
          name: 'visit.finished',
          payload: {
            visit_id: VISIT,
            sale_id: SALE,
            status: 3,
            branch_id: B3,
            actor_user_id: KO_AUNG,
          },
          rooms,
        });
        events.collect({ name: 'sale.finished', payload: finished, rooms });
        return Promise.resolve('FINISHED');
      });
      await background.drain();
      expect(result).toBe('FINISHED');
    } finally {
      publisher.publish = original;
    }
    // `sale.finished` follows `visit.finished` inside one second of the same branch, so it is held and sent
    // when the second is over (task 4.2).
    await vi.waitFor(() => expect(publisher.published()).toStrictEqual(['sale.finished']), {
      timeout: 3000,
    });
    expect(errorLines().map((line) => line['msg'])).toStrictEqual(['background task failed']);
  });
});
