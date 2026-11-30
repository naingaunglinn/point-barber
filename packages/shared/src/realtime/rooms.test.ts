import { describe, expect, it } from 'vitest';

import { COMPANY_ROOM, branchRoom, isRoom, userRoom } from './rooms.js';

const ID = '0199a3f2-0000-7000-8002-00000000e001';

describe('rooms (API-RT-01)', () => {
  it('the builders prefix the id', () => {
    expect([userRoom(ID), branchRoom(ID), COMPANY_ROOM]).toStrictEqual([
      `user:${ID}`,
      `branch:${ID}`,
      'company',
    ]);
  });

  it('isRoom accepts the three forms and nothing else', () => {
    expect([`user:${ID}`, `branch:${ID}`, 'company'].map(isRoom)).toStrictEqual([true, true, true]);
    expect(['user:abc', `team:${ID}`, ID, '', 7, null].map(isRoom)).toStrictEqual(
      Array.from({ length: 6 }, () => false),
    );
  });
});
