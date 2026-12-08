import { createHmac } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import {
  type E164,
  ErrorCode,
  type PublicBookingCreate as PublicBookingCreateBody,
  normalizePhone,
  publicBookingCreateSchema,
} from '@point/shared';

import { AppConfig } from '../../../common/config/config.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { toFieldErrors } from '../../../common/http/zod-issues.js';
import {
  BOOKING_CREATE_IP_BUCKET,
  BOOKING_CREATE_PHONE_BUCKET,
  BOOKING_CREATE_PHONE_LIMIT,
  BOOKING_CREATE_WINDOW_SECONDS,
  RateLimiter,
  SettingsReader,
} from '../../platform/index.js';
import { BookingCreate } from '../bookings/booking-create.js';
import { CaptchaVerifier } from './captcha-verifier.js';
import { type ResolvedBranch, PublicBranches } from './public-branches.js';

/** The request a website create is answered for: the client address of the trusted hop (API-LIM-01). */
export interface PublicCreateRequest {
  readonly ip: string;
}

/** What the checks before the transaction decide: a repeated token, or a body that may go on to the booking. */
export type PublicCreateAdmission =
  | { readonly kind: 'replay'; readonly booking_id: string }
  | {
      readonly kind: 'checked';
      readonly input: PublicBookingCreateBody;
      readonly phone: E164;
      readonly branch: ResolvedBranch;
    };

// The public steps of P3.PUB.06 that come before #36's transaction (add-public-booking-modal design D6, steps 1 – 9 ·
// P3-RULE-04 #1 / #2 · P3-RULE-10 · D-BKG-21 · owner PB-C = A · PB-D = A · PB-A). The text order is the order of the
// checks, and each refusal leaves nothing written:
//   1 the schema, kept · 2 the token (a replay is answered, another booking under it is 422 `idempotency_mismatch`,
//   neither is counted or verified) · 3 the address counter (every other request, a broken body included) · 4 the
//   schema's 400 · 5 the honeypot · 6 the bot check · 7 the phone counter · 8 the services cap · 9 the branch.
// The booking itself, the answer and the route follow in the next part.
@Injectable()
export class PublicBookingCreate {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly settings: SettingsReader,
    private readonly limiter: RateLimiter,
    private readonly captcha: CaptchaVerifier,
    private readonly creator: BookingCreate,
    private readonly branches: PublicBranches,
    private readonly config: AppConfig,
  ) {}

  async admit(raw: unknown, request: PublicCreateRequest): Promise<PublicCreateAdmission> {
    // Step 1: the schema; the phone is normalised here because the phone counter needs the normalised number.
    const parsed = publicBookingCreateSchema.safeParse(raw);
    const phone = parsed.success ? normalizePhone(parsed.data.phone) : 'phone_invalid';

    // Step 2: the token, before any limit.
    if (parsed.success && phone !== 'phone_invalid') {
      const known = await this.runner.snapshot((db) =>
        this.creator.lookupReplay(db, {
          manage_token: parsed.data.manage_token,
          branch: { code: parsed.data.branch },
          booked_employee_id: parsed.data.employee_id,
          starts_at: parsed.data.starts_at,
          phone: parsed.data.phone,
        }),
      );
      if (known !== null) return { kind: 'replay', booking_id: known.id };
    }

    // Step 3: the address counter (PB-C): the first counted hit of the hour, the SSR key not honoured (PB-D).
    const { 'booking.public_rate_limit_per_hour': perHour, 'booking.public_max_services': cap } =
      await this.settings.effective([
        'booking.public_rate_limit_per_hour',
        'booking.public_max_services',
      ]);
    this.count(BOOKING_CREATE_IP_BUCKET, request.ip, perHour);

    // Step 4: the schema's own answer.
    if (!parsed.success) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: toFieldErrors(parsed.error.issues),
      });
    }
    if (phone === 'phone_invalid') {
      throw new ProblemException(ErrorCode.PHONE_INVALID, 400, {
        errors: [{ field: 'phone', code: ErrorCode.PHONE_INVALID }],
      });
    }
    const input = parsed.data;

    // Steps 5 and 6: a filled honeypot and a failed bot check are one answer (D-BKG-21).
    if ((input.website ?? '').trim() !== '') {
      throw new ProblemException(ErrorCode.CAPTCHA_FAILED, 403);
    }
    const verdict = await this.captcha.verify(input.captcha_token);
    if (verdict === 'failed') throw new ProblemException(ErrorCode.CAPTCHA_FAILED, 403);
    if (verdict === 'unavailable') throw new ProblemException(ErrorCode.CAPTCHA_UNAVAILABLE, 503);

    // Step 7: the phone counter, keyed by a keyed hash so the number itself is never held (Recorded reading 2).
    this.count(
      BOOKING_CREATE_PHONE_BUCKET,
      createHmac('sha256', this.config.env.AUDIT_HASH_SECRET).update(phone).digest('hex'),
      BOOKING_CREATE_PHONE_LIMIT,
    );

    // Step 8: the services cap, Step 9: the branch.
    if (input.items.length > cap) throw new ProblemException(ErrorCode.TOO_MANY_SERVICES, 422);
    const branch = await this.branches.resolve(input.branch);
    return { kind: 'checked', input, phone, branch };
  }

  /** One hit of a create bucket; a full bucket is 429 `rate_limited` and the refused request is not counted. */
  private count(bucket: string, key: string, limit: number): void {
    const hit = this.limiter.hit(bucket, key, limit, BOOKING_CREATE_WINDOW_SECONDS);
    if (hit.allowed) return;
    throw new ProblemException(ErrorCode.RATE_LIMITED, 429, {
      extensions: { retry_after: hit.retryAfter },
      headers: { 'Retry-After': String(hit.retryAfter) },
    });
  }
}
