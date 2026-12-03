import type { SocketSessionState } from '../../platform/index.js';
import type { ResolvedSession } from '../repositories/session.repository.js';
import { SESSION_COOKIE, readCookie } from './session-cookie.js';
import { sessionState } from './session.service.js';

// The port `SocketSessions` of the realtime gateway (add-realtime-gateway design D1 · task 3.1): the raw
// `Cookie` header of an Engine.IO handshake in, the P1-RULE-04 verdict out. It reads the cookie with the
// reader of the session guard (a missing, empty or repeated cookie is "no cookie"), so `platform` never
// imports `auth` and the two entry points cannot disagree about which cookie counts.
export async function resolveSocketSession(
  resolve: (token: string) => Promise<ResolvedSession | null>,
  cookieHeader: string | undefined,
): Promise<SocketSessionState> {
  const token = readCookie(cookieHeader, SESSION_COOKIE);
  if (token === undefined) return { kind: 'unknown' };
  const state = sessionState(await resolve(token));
  if (state.kind !== 'valid') return state;
  return {
    kind: 'valid',
    user_id: state.session.user_id,
    session_id: state.session.id,
    employee_id: state.employeeId,
  };
}
