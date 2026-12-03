import { EmployeeStatus, RevokeReason, UserStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { ResolvedSession } from '../repositories/session.repository.js';
import { resolveSocketSession } from './socket-sessions.js';

// add-realtime-gateway task 3.1 — the port `SocketSessions` as `auth` implements it: the raw Cookie header in,
// the P1-RULE-04 verdict out, read with the session guard's cookie reader (API-RT-01 · API-AUTH-01).
const TOKEN = 'A'.repeat(43);
const resolved = (
  over: Partial<ResolvedSession['session']> = {},
  userStatus: number = UserStatus.ACTIVE,
  employeeStatus: number = EmployeeStatus.ACTIVE,
): ResolvedSession => ({
  session: {
    id: 'session-1',
    user_id: 'user-1',
    created_at: new Date('2026-10-01T00:00:00Z'),
    last_seen_at: new Date('2026-10-05T00:00:00Z'),
    revoked_at: null,
    revoke_reason: null,
    ...over,
  },
  userStatus,
  employee: { id: 'employee-1', status: employeeStatus },
});
const lookup = (found: ResolvedSession | null) => {
  const tokens: string[] = [];
  return {
    tokens,
    resolve: (token: string) => {
      tokens.push(token);
      return Promise.resolve(found);
    },
  };
};

describe('resolveSocketSession', () => {
  it('valid: the user, the session and the employee', async () => {
    const db = lookup(resolved());
    await expect(resolveSocketSession(db.resolve, `point_session=${TOKEN}`)).resolves.toStrictEqual(
      {
        kind: 'valid',
        user_id: 'user-1',
        session_id: 'session-1',
        employee_id: 'employee-1',
      },
    );
    expect(db.tokens).toStrictEqual([TOKEN]);
  });

  it.each([
    ['no header', undefined],
    ['an empty cookie', 'point_session='],
    ['another cookie', 'theme=dark'],
    ['a planted second cookie', `point_session=${TOKEN}; point_session=${'B'.repeat(43)}`],
  ])('unknown, and the table is not read: %s', async (_name, header) => {
    const db = lookup(resolved());
    await expect(resolveSocketSession(db.resolve, header)).resolves.toStrictEqual({
      kind: 'unknown',
    });
    expect(db.tokens).toStrictEqual([]);
  });

  it('unknown: a token no session has', async () => {
    await expect(
      resolveSocketSession(lookup(null).resolve, `point_session=${TOKEN}`),
    ).resolves.toStrictEqual({ kind: 'unknown' });
  });

  it('revoked with its reason: sign-out (1)', async () => {
    const found = resolved({
      revoked_at: new Date('2026-10-05T02:30:00Z'),
      revoke_reason: RevokeReason.LOGOUT,
    });
    await expect(
      resolveSocketSession(lookup(found).resolve, `point_session=${TOKEN}`),
    ).resolves.toStrictEqual({ kind: 'revoked', reason: 1 });
  });

  it('revoked with reason 4: the user is DISABLED and the employee INACTIVE', async () => {
    const found = resolved({}, UserStatus.DISABLED, EmployeeStatus.INACTIVE);
    await expect(
      resolveSocketSession(lookup(found).resolve, `point_session=${TOKEN}`),
    ).resolves.toStrictEqual({ kind: 'revoked', reason: 4 });
  });
});
