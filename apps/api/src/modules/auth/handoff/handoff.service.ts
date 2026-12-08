import { Injectable } from '@nestjs/common';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { Audit, RateLimiter } from '../../platform/index.js';
import { SessionService } from '../session/session.service.js';
import { type SignInMeta, SignInService } from '../sign-in/sign-in.service.js';
import { challengeOf } from './challenge.js';
import { HandoffStore } from './handoff-store.js';

// POST /v1/auth/handoff (P1.AUTH.06 · ADR-005 decision 4 · API-LIM-02 · add-android-shell design D6):
// the app asks for the session its system-browser Google sign-in parked. The per-IP cap has its own
// counter (`handoff:ip`, 10 an hour, owner AS-A = A) and counts only the calls that answered 401; it is
// checked before the look-up, so a valid poll is refused too once the hour's 10 failures are used.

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

  async collect(verifier: string, meta: SignInMeta): Promise<HandoffOutcome> {
    const ip = meta.ip ?? 'unknown';
    const cap = this.limiter.check(HANDOFF_BUCKET, ip, HANDOFF_FAILURES_PER_HOUR, HOUR);
    if (!cap.allowed) return { kind: 'rate_limited', retryAfter: cap.retryAfter };

    const outcome = await this.runner.run(async (tx): Promise<HandoffOutcome> => {
      const found = this.store.collect(challengeOf(verifier));
      if (found.kind !== 'parked') {
        this.audit.skip();
        return found;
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
    if (outcome.kind === 'invalid') this.limiter.record(HANDOFF_BUCKET, ip, HOUR);
    return outcome;
  }
}
