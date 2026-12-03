import { describe, expect, it } from 'vitest';

import type { Tx } from '../database/transaction-runner.js';
import { RegisteredUserAccounts } from './registered-user-accounts.js';
import type { UserAccounts } from './user-accounts.js';

// The registry `people` injects as UserAccounts: it delegates to what `auth` registers, once.
const tx = {} as Tx;
const NOW = new Date('2026-10-05T03:00:00Z');

function fake(calls: string[]): UserAccounts {
  return {
    createInvited: async (_tx, input) => {
      calls.push(`createInvited ${input.email}`);
      return 'user-1';
    },
    statusOf: async (_tx, id) => {
      calls.push(`statusOf ${id}`);
      return 2;
    },
    setStatus: async (_tx, id, status) => {
      calls.push(`setStatus ${id} ${String(status)}`);
    },
    reactivate: async (_tx, id) => {
      calls.push(`reactivate ${id}`);
      return 1;
    },
    markInviteSent: async (_tx, id) => {
      calls.push(`markInviteSent ${id}`);
    },
    cancelInvite: async (_tx, id) => {
      calls.push(`cancelInvite ${id}`);
    },
  };
}

describe('RegisteredUserAccounts', () => {
  it('fails clearly before auth registers, and at the start-up check', () => {
    const registry = new RegisteredUserAccounts();
    expect(() => registry.assertComplete()).toThrow('nothing registered');
    expect(() => registry.statusOf(tx, 'u')).toThrow('nothing registered');
  });

  it('delegates each of the six methods', async () => {
    const calls: string[] = [];
    const registry = new RegisteredUserAccounts();
    registry.use(fake(calls));
    expect(() => registry.assertComplete()).not.toThrow();
    expect(
      await registry.createInvited(tx, { email: 'aung@point.test', invitedBy: null, now: NOW }),
    ).toBe('user-1');
    expect(await registry.statusOf(tx, 'u')).toBe(2);
    await registry.setStatus(tx, 'u', 0);
    expect(await registry.reactivate(tx, 'u')).toBe(1);
    await registry.markInviteSent(tx, 'u', NOW);
    await registry.cancelInvite(tx, 'u');
    expect(calls).toStrictEqual([
      'createInvited aung@point.test',
      'statusOf u',
      'setStatus u 0',
      'reactivate u',
      'markInviteSent u',
      'cancelInvite u',
    ]);
  });

  it('refuses a second registration', () => {
    const registry = new RegisteredUserAccounts();
    registry.use(fake([]));
    expect(() => registry.use(fake([]))).toThrow('registered twice');
  });
});
