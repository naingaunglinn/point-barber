import { LeaveStatus, leaveSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { leaveRow } from './builders/leaves.js';
import { U, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.13 — two-connection tests of the re-evaluation after `FOR UPDATE` (design D5 · R4 ·
// P2-RULE-09 · API-IDEM-06). A second connection holds the leave row; the write under test waits for it, the holder
// changes the row and commits, and the write must answer from the state it finds after its own lock. Monday
// 05/Oct/2026 10:00 AM. Ko Aung (E004) is a Barber at B3 and requests; Ma Hnin (E002) is the B3 Manager.
const at = (local: string) => new Date(`${local}+06:30`);
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E002', 'E004']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T10:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits until some statement of the database waits for a lock (the write under test is queued behind the holder). */
async function untilWaiting(): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const rows = await t.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM pg_stat_activity
      WHERE wait_event_type = 'Lock' AND datname = current_database()`;
    if ((rows[0]?.n ?? 0n) > 0n) return;
    await sleep(50);
  }
  throw new Error('no statement ever waited for the leave row');
}

/**
 * Locks the leave row on its own connection, runs `during` (the write under test is started there and is not
 * awaited), then lets `change` modify the row and commits.
 */
async function whileHolding<T>(
  id: string,
  start: () => Promise<T>,
  change: (tx: SeededApp['prisma']) => Promise<unknown>,
): Promise<T> {
  let release: () => void = () => undefined;
  const proceed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const holder = t.prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM leaves WHERE id = ${id}::uuid FOR UPDATE`;
      locked();
      await proceed;
      await change(tx as SeededApp['prisma']);
    },
    { timeout: 30_000 },
  );
  await held;
  const pending = start();
  await untilWaiting();
  release();
  await holder;
  return pending;
}

describe('add-leave-requests · leave · a decision, a cancel and an edit that race', () => {
  it('Scenario: the approve lands first — the requester’s cancel is re-checked against leave.approve and answers 403', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const cancel = await whileHolding(
      id,
      () => api.cancel('E004', id),
      (tx) =>
        tx.$executeRaw`UPDATE leaves SET status = ${LeaveStatus.APPROVED}, decided_by_user_id = ${U.E002}::uuid,
          decided_at = now(), updated_at = now() WHERE id = ${id}::uuid`,
    );
    expect(cancel.status).toBe(403);
    expect(problemOf(cancel)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.approve' },
    });
    expect((await t.prisma.leaves.findUniqueOrThrow({ where: { id } })).status).toBe(
      LeaveStatus.APPROVED,
    );
  });

  it('the approver’s own cancel of a leave approved meanwhile is allowed', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const cancel = await whileHolding(
      id,
      () => api.cancel('E002', id),
      (tx) =>
        tx.$executeRaw`UPDATE leaves SET status = ${LeaveStatus.APPROVED}, decided_by_user_id = ${U.E002}::uuid,
          decided_at = now(), updated_at = now() WHERE id = ${id}::uuid`,
    );
    expect(cancel.status).toBe(200);
    expect(leaveSchema.parse(cancel.body).status).toBe(LeaveStatus.CANCELLED);
  });

  it('Scenario: the cancel lands first — the approve answers 422 leave_not_pending', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const approve = await whileHolding(
      id,
      () => api.approve('E002', id),
      (tx) =>
        tx.$executeRaw`UPDATE leaves SET status = ${LeaveStatus.CANCELLED}, cancelled_by_user_id = ${U.E004}::uuid,
          cancelled_at = now(), updated_at = now() WHERE id = ${id}::uuid`,
    );
    expect(approve.status).toBe(422);
    expect(problemOf(approve)).toMatchObject({ code: 'leave_not_pending' });
    expect((await t.prisma.leaves.findUniqueOrThrow({ where: { id } })).status).toBe(
      LeaveStatus.CANCELLED,
    );
  });

  it('an edit racing an approve is refused: the row it read is stale (409) or no longer pending (422)', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const stored = leaveSchema.parse((await api.call('get', 'E004', `/leaves/${id}`)).body);
    const edit = await whileHolding(
      id,
      () => api.update('E004', id, { reason: 'Family', expected_updated_at: stored.updated_at }),
      (tx) =>
        tx.$executeRaw`UPDATE leaves SET status = ${LeaveStatus.APPROVED}, decided_by_user_id = ${U.E002}::uuid,
          decided_at = now(), updated_at = now() WHERE id = ${id}::uuid`,
    );
    expect([409, 422]).toContain(edit.status);
    const row = await t.prisma.leaves.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe(LeaveStatus.APPROVED);
    expect(row.reason).toBeNull();
  });

  it('an approve and a cancel at the same moment: exactly one wins, the other answers the state', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const [approve, cancel] = await Promise.all([api.approve('E002', id), api.cancel('E004', id)]);
    const outcome = [approve.status, cancel.status];
    expect(
      outcome.join() === '200,403' || outcome.join() === '422,200',
      `approve ${approve.status} / cancel ${cancel.status}`,
    ).toBe(true);
    const row = await t.prisma.leaves.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe(approve.status === 200 ? LeaveStatus.APPROVED : LeaveStatus.CANCELLED);
  });
});
