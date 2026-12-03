import { Injectable } from '@nestjs/common';
import type { RevokeReason } from '@point/shared';

// What the gateway needs from the other modules (ADR-001 rule 1 · add-realtime-gateway design D1):
// `platform` does not import `auth` or `people` — they import `platform` — so each registers its part at
// start-up, the way `StaffSessions` and `RegisteredGrantSource` already work (docs/engineering/module-map.md).

const missing = (port: string, module: string): Error =>
  new Error(`${port}: nothing registered (${module} not loaded)`);

/** What the session of a handshake is (P1-RULE-04), reduced to what the gateway uses. */
export type SocketSessionState =
  | {
      readonly kind: 'valid';
      readonly user_id: string;
      readonly session_id: string;
      readonly employee_id: string;
    }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'revoked'; readonly reason: RevokeReason };

export type ResolveSocketSession = (
  cookieHeader: string | undefined,
) => Promise<SocketSessionState>;

/**
 * `resolve(cookieHeader)` — the raw `Cookie` header goes to `auth`, which reads `point_session` with the
 * session guard's reader (a missing, empty or repeated cookie is `unknown`) and applies steps 2 – 4 of
 * P1-RULE-04. Implemented by `auth`.
 */
@Injectable()
export class SocketSessions {
  private resolver: ResolveSocketSession | undefined;

  use(resolver: ResolveSocketSession): void {
    this.resolver = resolver;
  }

  resolve(cookieHeader: string | undefined): Promise<SocketSessionState> {
    if (this.resolver === undefined) throw missing('SocketSessions', 'AuthModule');
    return this.resolver(cookieHeader);
  }
}

/** `allBranchIds()` — every `branches.id`, what a company-scope read reaches. Implemented by `people`. */
@Injectable()
export class RealtimeDirectory {
  private lookup: (() => Promise<string[]>) | undefined;

  use(lookup: () => Promise<string[]>): void {
    this.lookup = lookup;
  }

  allBranchIds(): Promise<string[]> {
    if (this.lookup === undefined) throw missing('RealtimeDirectory', 'PeopleModule');
    return this.lookup();
  }
}
