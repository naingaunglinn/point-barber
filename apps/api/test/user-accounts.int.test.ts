import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { UserAccounts } from '../src/common/identity/user-accounts.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 3.2 — each method of the port UserAccounts on PostgreSQL, through the
// implementation `auth` registers (design D1 · ADR-001 rule 1). Monday 05/Oct/2026 at 9:30 AM MMT.
const NOW = new Date('2026-10-05T09:30:00+06:30');
const U = FIXTURE_IDS.users;
let t: SeededApp;
let accounts: UserAccounts;
let runner: TransactionRunner;
let n = 0;

beforeAll(async () => {
  t = await startSeededApp({ now: NOW });
  accounts = t.app.get(UserAccounts);
  runner = t.app.get(TransactionRunner);
});
afterAll(async () => {
  await t.close();
});

/** A new INVITED user in its own committed transaction. */
async function invited(): Promise<string> {
  n += 1;
  return runner.run((tx) =>
    accounts.createInvited(tx, {
      email: `Port${String(n)}@Point.Test`,
      invitedBy: U.E001,
      now: NOW,
    }),
  );
}
const row = (id: string) => t.prisma.users.findUniqueOrThrow({ where: { id } });

describe('add-employee-management · UserAccounts (task 3.2)', () => {
  it('createInvited: an INVITED user, lower-case address, invited_at now, invited_by the caller', async () => {
    const id = await invited();
    const user = await row(id);
    expect(user).toMatchObject({
      email: `port${String(n)}@point.test`,
      status: 2,
      invited_by_user_id: U.E001,
      activated_at: null,
    });
    expect(user.invited_at?.toISOString()).toBe(NOW.toISOString());
  });

  it('createInvited: a rolled-back transaction leaves no row, and a taken address fails', async () => {
    await expect(
      runner.run(async (tx) => {
        await accounts.createInvited(tx, { email: 'gone@point.test', invitedBy: null, now: NOW });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    expect(await t.prisma.users.count({ where: { email: 'gone@point.test' } })).toBe(0);
    await expect(
      runner.run((tx) =>
        accounts.createInvited(tx, { email: 'HNIN@point.test', invitedBy: null, now: NOW }),
      ),
    ).rejects.toThrow();
  });

  it('statusOf: INVITED, ACTIVE, DISABLED, and null for no user', async () => {
    const id = await invited();
    const read = (userId: string) => runner.run((tx) => accounts.statusOf(tx, userId));
    expect(await read(id)).toBe(2);
    expect(await read(U.E001)).toBe(1);
    expect(await read(U.E009)).toBe(0);
    expect(await read('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70')).toBeNull();
  });

  it('setStatus: writes the status', async () => {
    const id = await invited();
    await runner.run((tx) => accounts.setStatus(tx, id, 0));
    expect((await row(id)).status).toBe(0);
  });

  it('reactivate: 2 INVITED when never activated, 1 ACTIVE when activated_at is set', async () => {
    const never = await invited();
    const activated = await invited();
    await t.prisma.users.update({ where: { id: activated }, data: { activated_at: NOW } });
    await runner.run(async (tx) => {
      await accounts.setStatus(tx, never, 0);
      await accounts.setStatus(tx, activated, 0);
    });
    const results = await runner.run(async (tx) => [
      await accounts.reactivate(tx, never),
      await accounts.reactivate(tx, activated),
    ]);
    expect(results).toStrictEqual([2, 1]);
    expect([(await row(never)).status, (await row(activated)).status]).toStrictEqual([2, 1]);
  });

  it('markInviteSent: invite_last_sent_at is the given time', async () => {
    const id = await invited();
    const at = new Date('2026-10-05T10:00:00+06:30');
    await runner.run((tx) => accounts.markInviteSent(tx, id, at));
    expect((await row(id)).invite_last_sent_at?.toISOString()).toBe(at.toISOString());
  });

  it('cancelInvite: an INVITED user becomes DISABLED, an ACTIVE one does not change', async () => {
    const id = await invited();
    await runner.run(async (tx) => {
      await accounts.cancelInvite(tx, id);
      await accounts.cancelInvite(tx, U.E004);
    });
    expect((await row(id)).status).toBe(0);
    expect((await row(U.E004)).status).toBe(1);
  });
});
