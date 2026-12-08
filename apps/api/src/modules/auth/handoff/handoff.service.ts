import { Injectable } from '@nestjs/common';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { Audit, RateLimiter } from '../../platform/index.js';
import { SessionService } from '../session/session.service.js';
import { type SignInMeta, SignInService } from '../sign-in/sign-in.service.js';
import { challengeOf } from './challenge.js';
import { HandoffStore } from './handoff-store.js';

// POST /v1/auth/handoff (P1.AUTH.06 · ADR-005 decision 4 and its Amendment of 08/Dec/2026 · API-LIM-02 · add-android-shell design D6). The per-IP cap
// has its own counter (`handoff:ip`, 10 an hour, owner AS-A = A) and counts only the calls that failed
// — a 401, which includes a wrong one-time code; it is checked before the
// look-up, so a valid call is refused too once the hour's 10 failures are used.

export const HANDOFF_BUCKET = 'handoff:ip';
export const HANDOFF_FAILURES_PER_HOUR = 10;
const HOUR = 3600;

export type HandoffOutcome =
  | { readonly kind: 'pending' }
  | {
      readonly kind: 'ok';
      readonly userId: string;
      readonly sessionId: string;
      readonly token: string;
    }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'rate_limited'; readonly retryAfter: number };

@Injectable()
export class HandoffService {
  constructor(
    private readonly store: HandoffStore,
    private readonly limiter: RateLimiter,
    private readonly runner: TransactionRunner,
    private readonly sessions: SessionService,
    private readonly signIn: SignInService,
    private readonly audit: Audit,
  ) {}

  /** The cap check shared by the three calls; the failure is counted after the answer. */
  private capped(ip: string): number | undefined {
    const cap = this.limiter.check(HANDOFF_BUCKET, ip, HANDOFF_FAILURES_PER_HOUR, HOUR);
    return cap.allowed ? undefined : cap.retryAfter;
  }

  private failed(ip: string): void {
    this.limiter.record(HANDOFF_BUCKET, ip, HOUR);
  }

  /** The app's poll with its verifier, and the one-time code once the deep link brought it. */
  async collect(
    verifier: string,
    code: string | undefined,
    meta: SignInMeta,
  ): Promise<HandoffOutcome> {
    const ip = meta.ip ?? 'unknown';
    const retryAfter = this.capped(ip);
    if (retryAfter !== undefined) return { kind: 'rate_limited', retryAfter };

    const outcome = await this.runner.run(async (tx): Promise<HandoffOutcome> => {
      const found = this.store.collect(challengeOf(verifier), code);
      if (found.kind !== 'parked') {
        this.audit.skip();
        return found.kind === 'pending' ? found : { kind: 'invalid' };
      }
      const { session } = found;
      // P1-RULE-15: a still-valid cookie of the calling app is replaced by the new session.
      if (meta.replacesToken !== undefined) {
        await this.sessions.replace(tx, meta.replacesToken, session.userId, session.sessionId);
      }
      await this.signIn.loggedIn(session.userId, 'google', session);
      return {
        kind: 'ok',
        userId: session.userId,
        sessionId: session.sessionId,
        token: session.token,
      };
    });
    if (outcome.kind === 'invalid') this.failed(ip);
    return outcome;
  }
}
