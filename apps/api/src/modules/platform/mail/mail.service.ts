import { Injectable } from '@nestjs/common';
import type { Locale } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { AppConfig } from '../../../common/config/config.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Jobs } from '../jobs/jobs.service.js';
import type { EmailSendData } from './email-send.job.js';
import { encryptParams } from './payload-cipher.js';
import { RESEND_DAILY_LIMIT, lastResendBoundary, nextResendBoundary } from './resend-day.js';

// Queues an e-mail (ADR-007 · ADR-002 · add-foundation-auth-access design D3 · D8): the `email.send`
// job is sent inside the caller's transaction, so a rolled-back action sends nothing. The template
// parameters are stored only encrypted; the job is useless after `expiresAt` and sends nothing then.
// An invite (`kind = 'invite'`) is held until the next 06:30 Myanmar time when 100 `email.send` jobs
// were already created in Resend's day (ADR-007 · add-employee-management D9); a sign-in code never is.

export const EMAIL_SEND = 'email.send';

/** ADR-002: 3 retries with backoff for `email.send`. */
const RETRY = { retryLimit: 3, retryBackoff: true } as const;

@Injectable()
export class Mail {
  constructor(
    private readonly jobs: Jobs,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async enqueue(
    tx: Tx,
    template: string,
    to: string,
    params: Readonly<Record<string, string>>,
    options: {
      readonly expiresAt: Date;
      readonly locale: Locale | null;
      readonly kind?: 'invite' | 'otp';
    },
  ): Promise<void> {
    const data: EmailSendData = {
      template,
      to,
      locale: options.locale,
      expires_at: options.expiresAt.toISOString(),
      params_enc: encryptParams(params, this.config.env.MAIL_PAYLOAD_KEY),
    };
    const startAfter = options.kind === 'invite' ? await this.holdUntil(tx) : undefined;
    await this.jobs.send(tx, EMAIL_SEND, data, startAfter ? { ...RETRY, startAfter } : RETRY);
  }

  /** The next boundary when the day's limit is reached; undefined when the invite goes now. */
  private async holdUntil(tx: Tx): Promise<Date | undefined> {
    const now = this.clock.now();
    const sent = await this.jobs.countCreatedSince(tx, EMAIL_SEND, lastResendBoundary(now));
    return sent >= RESEND_DAILY_LIMIT ? nextResendBoundary(now) : undefined;
  }
}
