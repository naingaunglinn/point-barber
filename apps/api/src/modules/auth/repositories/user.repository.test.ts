import { UserStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { UserRepository } from './user.repository.js';

// The INVITED user a new employee gets: the same columns the people repository wrote before the
// insert moved to `auth` (add-ci-guards design D5), written on the caller's `tx`.
describe('UserRepository.createInvited', () => {
  it('writes an INVITED user on the given tx, with the time in its four date columns', async () => {
    const created: unknown[] = [];
    const tx = {
      users: { create: async (args: unknown) => created.push(args) },
    } as unknown as Tx;
    const at = new Date('2026-11-26T03:00:00Z');
    await new UserRepository().createInvited(tx, { id: 'user-1', email: 'aung@point.test', at });
    expect(created).toStrictEqual([
      {
        data: {
          id: 'user-1',
          email: 'aung@point.test',
          status: UserStatus.INVITED,
          invited_at: at,
          created_at: at,
          updated_at: at,
        },
      },
    ]);
  });
});

describe('UserRepository.emailExists', () => {
  it.each([
    [1n, true],
    [0n, false],
  ])('reads a count of %s as %s', async (n, expected) => {
    const tx = { $queryRaw: async () => [{ n }] } as unknown as Tx;
    expect(await new UserRepository().emailExists(tx, 'aung@point.test')).toBe(expected);
  });
});
