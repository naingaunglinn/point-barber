import { Injectable } from '@nestjs/common';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { Audit, RateLimiter } from '../../platform/index.js';
import { NOT_LINKED, PWA_DONE_PATH, GoogleSignIn } from '../google/google.service.js';
import { SessionService } from '../session/session.service.js';
import { type SignInMeta, SignInService } from '../sign-in/sign-in.service.js';
import { challengeOf } from './challenge.js';
import { HandoffStore } from './handoff-store.js';

// POST /v1/auth/handoff and the confirm step of the installed iPhone app (P1.AUTH.06 · ADR-005
// decision 4 and its Amendment of 08/Dec/2026 · API-LIM-02 · add-android-shell design D6). The per-IP cap
// has its own counter (`handoff:ip`, 10 an hour, owner AS-A = A) and counts only the calls that failed
// — a 401, which includes a wrong one-time code or an unknown confirm ticket; it is checked before the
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

export type ConfirmInfo =
  | { readonly kind: 'ok'; readonly deviceLabel: string | null }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'rate_limited'; readonly retryAfter: number };

export type ConfirmDecision =
  | { readonly kind: 'ok'; readonly location: string }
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
    private readonly google: GoogleSignIn,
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

  /** What the confirm page of the iPhone app shows: the device the sign-in was started on. */
  async confirmInfo(ticket: string, meta: SignInMeta): Promise<ConfirmInfo> {
    const ip = meta.ip ?? 'unknown';
    const retryAfter = this.capped(ip);
    if (retryAfter !== undefined) return { kind: 'rate_limited', retryAfter };
    const found = this.store.peekTicket(ticket);
    if (found === undefined) {
      this.failed(ip);
      return { kind: 'invalid' };
    }
    return { kind: 'ok', deviceLabel: found.deviceLabel };
  }

  /**
   * Continue → the session is made and parked, the browser goes to the "return to the app" page; Cancel
   * (or an identity that stopped being eligible) → one `login.failed` row and the failed-sign-in page.
   * The ticket works once.
   */
  async decide(
    ticket: string,
    decision: 'continue' | 'cancel',
    meta: SignInMeta,
  ): Promise<ConfirmDecision> {
    const ip = meta.ip ?? 'unknown';
    const retryAfter = this.capped(ip);
    if (retryAfter !== undefined) return { kind: 'rate_limited', retryAfter };
    const taken = this.store.takeTicket(ticket);
    if (taken === undefined) {
      await this.runner.run(() => Promise.resolve(this.audit.skip()));
      this.failed(ip);
      return { kind: 'invalid' };
    }
    const { challenge, identity } = taken;
    if (decision === 'continue') {
      const opened = await this.google.openConfirmed(identity, meta);
      if ('session' in opened) {
        this.store.park(challenge, this.google.parked(identity.userId, opened.session), false);
        return { kind: 'ok', location: PWA_DONE_PATH };
      }
      this.store.drop(challenge);
      await this.google.stopped(identity, opened.refused, meta);
      return { kind: 'ok', location: NOT_LINKED };
    }
    this.store.drop(challenge);
    await this.google.stopped(identity, 'cancelled', meta);
    return { kind: 'ok', location: NOT_LINKED };
  }
}
