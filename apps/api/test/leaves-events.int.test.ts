import { leaveCancelled, leaveDecided, leaveRequested, leaveSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { DomainEvents, type DomainEvent } from '../src/common/events/domain-events.js';
import { leaveRow } from './builders/leaves.js';
import { E, U, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 4.1 — leave "Leave changes are pushed to the branches and the employee" (Part 2 §13 ·
// API-RT-01 · API-RT-02 · design D9 · RT-11 = B). The events are read where the realtime bridge reads them: as the
// handlers of `DomainEvents`, after the commit. Monday 05/Oct/2026 10:00 AM; Ko Aung (E004) is a Barber at B3.
const at = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
const NAMES = ['leave.requested', 'leave.decided', 'leave.cancelled'];
let t: SeededApp;
let api: LeavesHttp;
let seen: DomainEvent[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E002', 'E004']);
  const events = t.app.get(DomainEvents);
  for (const name of NAMES) events.on(name, (event) => void seen.push(event));
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T10:00:00'));
  seen = [];
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 150));
const payloadOf = (event: DomainEvent | undefined) => event?.payload;

describe('add-leave-requests · leave · Leave changes are pushed to the branches and the employee', () => {
  it('Scenario: A request reaches B3 — one leave.requested to branch:B3 and user:Ko Aung', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]?.name).toBe('leave.requested');
    expect(payloadOf(seen[0])).toStrictEqual({
      leave_id: created.id,
      employee_id: E.E004,
      status: 1,
      start_date: '2026-10-08',
      end_date: '2026-10-08',
    });
    expect([...(seen[0]?.rooms ?? [])].sort()).toStrictEqual(
      [`branch:${B3}`, `user:${U.E004}`].sort(),
    );
    expect(leaveRequested.payload.safeParse(payloadOf(seen[0])).success).toBe(true);
  });

  it('an edit sends leave.requested again, an approve and a reject leave.decided, a cancel leave.cancelled', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    await api.update('E004', created.id, {
      reason: 'Family',
      expected_updated_at: created.updated_at,
    });
    await api.approve('E002', created.id);
    const other = leaveSchema.parse((await api.create('E004', body('2026-10-09'))).body);
    await api.reject('E002', other.id, { decision_note: 'Busy day' });
    await api.cancel('E002', created.id, { note: 'Back at work' });
    await vi.waitFor(() => expect(seen).toHaveLength(6));
    expect(seen.map((event) => [event.name, event.payload.status])).toStrictEqual([
      ['leave.requested', 1],
      ['leave.requested', 1],
      ['leave.decided', 2],
      ['leave.requested', 1],
      ['leave.decided', 3],
      ['leave.cancelled', 0],
    ]);
    expect(leaveDecided.payload.safeParse(seen[2]?.payload).success).toBe(true);
    expect(leaveCancelled.payload.safeParse(seen[5]?.payload).success).toBe(true);
  });

  it('carries no money, no note and no reason — only the five members of the catalogue', async () => {
    const created = leaveSchema.parse(
      (await api.create('E004', body('2026-10-08', { reason: 'Secret reason' }))).body,
    );
    await api.reject('E002', created.id, { decision_note: 'Secret note' });
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    for (const event of seen) {
      expect(Object.keys(event.payload).sort()).toStrictEqual(
        ['employee_id', 'end_date', 'leave_id', 'start_date', 'status'].sort(),
      );
      expect(JSON.stringify(event)).not.toContain('Secret');
    }
  });

  it('Scenario: A decision and a refusal — the refused cancel emits nothing, nor does a repeat', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    expect((await api.approve('E002', created.id)).status).toBe(200);
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect((await api.cancel('E004', created.id)).status).toBe(403);
    expect((await api.approve('E002', created.id)).status).toBe(200);
    await settle();
    expect(seen.map((event) => event.name)).toStrictEqual(['leave.requested', 'leave.decided']);
    expect(seen[1]?.payload.status).toBe(2);
  });

  it('a refused request and a rolled-back write emit nothing', async () => {
    const own = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-08' });
    expect((await api.approve('E002', own)).status).toBe(422);
    expect(
      (await api.create('E004', body('2026-10-08', { end_date: '2026-10-09', day_portion: 2 })))
        .status,
    ).toBe(422);
    await settle();
    expect(seen).toHaveLength(0);
  });
});
