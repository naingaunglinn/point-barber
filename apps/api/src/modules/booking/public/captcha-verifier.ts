import { Inject, Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import type { Logger } from 'pino';

import { AppConfig } from '../../../common/config/config.js';
import { isPublishedTestSecret } from '../../../common/config/turnstile-keys.js';
import { LOGGER } from '../../../common/logging/logger.js';

/** What the bot check answers (add-public-booking-modal design D8 · D-BKG-21 · P3-RULE-10). */
export type CaptchaResult = 'ok' | 'failed' | 'unavailable';

/** The port of the bot check; integration tests replace it with a fake that accepts `cf-ok` and refuses `cf-bad`. */
export abstract class CaptchaVerifier {
  abstract verify(token: string): Promise<CaptchaResult>;
}

/** Cloudflare's siteverify endpoint (task 4.3: with the published test secret it answers `hostname` "example.com"). */
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** A reply later than this is `unavailable` (FE-BK-16 panel) — design D8. */
export const TURNSTILE_TIMEOUT_MS = 3_000;

export const TURNSTILE_OPTIONS = Symbol('TURNSTILE_OPTIONS');
export interface TurnstileOptions {
  readonly url?: string;
  readonly timeoutMs?: number;
}

const reply = z.looseObject({
  success: z.boolean(),
  hostname: z.string().optional(),
  'error-codes': z.array(z.string()).optional(),
});

// Posts `secret` and `response` — no `remoteip` (owner PB-A (b) = A, 17/Nov/2026) — to siteverify. A network error,
// a timeout or an answer that is not the documented shape is `unavailable`; `success` false is `failed`; `success`
// with a hostname other than the host of `SITE_ORIGIN` is `failed` too, unless the secret is one of Cloudflare's
// published test secrets (their answers name a placeholder host). Error codes are logged as codes only (CG-OBS-01):
// never the token.
@Injectable()
export class TurnstileVerifier extends CaptchaVerifier {
  constructor(
    private readonly config: AppConfig,
    @Inject(LOGGER) private readonly log: Logger,
    @Optional() @Inject(TURNSTILE_OPTIONS) private readonly options: TurnstileOptions = {},
  ) {
    super();
  }

  async verify(token: string): Promise<CaptchaResult> {
    const secret = this.config.env.TURNSTILE_SECRET_KEY;
    let answer: z.infer<typeof reply>;
    try {
      const res = await fetch(this.options.url ?? TURNSTILE_VERIFY_URL, {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? TURNSTILE_TIMEOUT_MS),
      });
      answer = reply.parse(await res.json());
    } catch (error) {
      this.log.warn(
        { reason: error instanceof Error ? error.name : 'unknown' },
        'captcha: no answer',
      );
      return 'unavailable';
    }
    if (!answer.success) {
      this.log.warn({ codes: answer['error-codes'] ?? [] }, 'captcha: refused');
      return 'failed';
    }
    const host = new URL(this.config.env.SITE_ORIGIN).hostname;
    if (!isPublishedTestSecret(secret) && answer.hostname !== host) {
      this.log.warn({ codes: ['hostname-mismatch'] }, 'captcha: refused');
      return 'failed';
    }
    return 'ok';
  }
}
