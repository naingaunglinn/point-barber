import { describe, expect, it } from 'vitest';

import { COMPANY_ROOM, branchRoom, isRoom, userRoom } from './rooms.js';

// add-realtime-gateway task 1.2 (the part add-schedule-patterns A5 needs) — API-RT-01 room names.
const ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';

describe('realtime rooms (API-RT-01)', () => {
  it('builds the three kinds of room', () => {
    expect(userRoom(ID)).toBe(`user:${ID}`);
    expect(branchRoom(ID)).toBe(`branch:${ID}`);
    expect(COMPANY_ROOM).toBe('company');
  });

  it('accepts company, user:<uuid> and branch:<uuid>', () => {
    expect([COMPANY_ROOM, userRoom(ID), branchRoom(ID)].map(isRoom)).toStrictEqual([
      true,
      true,
      true,
    ]);
  });

  it.each([
    'branch:',
    'user:',
    'team:1',
    'company:1',
    'branch:abc',
    `branch:${ID}:x`,
    `Branch:${ID}`,
    '',
    7,
    null,
  ])('refuses %j', (value) => {
    expect(isRoom(value)).toBe(false);
  });
});

const ID2 = '0199a3f2-0000-7000-8002-00000000e001';

describe('rooms (API-RT-01), receivables builders', () => {
  it('the builders prefix the id', () => {
    expect([userRoom(ID2), branchRoom(ID2), COMPANY_ROOM]).toStrictEqual([
      `user:${ID2}`,
      `branch:${ID2}`,
      'company',
    ]);
  });

  it('isRoom accepts the three forms and nothing else', () => {
    expect([`user:${ID2}`, `branch:${ID2}`, 'company'].map(isRoom)).toStrictEqual([
      true,
      true,
      true,
    ]);
    expect(['user:abc', `team:${ID2}`, ID2, '', 7, null].map(isRoom)).toStrictEqual(
      Array.from({ length: 6 }, () => false),
    );
  });
});
