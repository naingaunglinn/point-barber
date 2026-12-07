import { Injectable } from '@nestjs/common';
import { type Locale, UiLanguage } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { AppConfig } from '../../../common/config/config.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { UserAccounts } from '../../../common/identity/user-accounts.js';
import { Mail } from '../../platform/index.js';

/** The template of the invite e-mail (add-employee-management design D9). */
export const INVITE_TEMPLATE = 'auth.invite';
/** An invite mail has no code validity; the job lives 7 days (D9). */
const INVITE_VALID_MS = 7 * 86_400_000;

// The invite e-mail (D-AUTH-03 · P1.EMP.02 / 13 · design D9): the login link only, never a token or a
// code. Queued in the caller's transaction, so a rolled-back action sends nothing; `invite_last_sent_at`
// is set when the job is queued, held by the daily limit or not (reading 8).
@Injectable()
export class InviteMail {
  constructor(
    private readonly mail: Mail,
    private readonly accounts: UserAccounts,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  async send(
    tx: Tx,
    user: { readonly id: string; readonly email: string; readonly ui_language: number | null },
    name: string,
  ): Promise<void> {
    const now = this.clock.now();
    const locale: Locale | null =
      user.ui_language === UiLanguage.EN ? 'en' : user.ui_language === UiLanguage.MY ? 'my' : null;
    await this.mail.enqueue(
      tx,
      INVITE_TEMPLATE,
      user.email,
      { name, link: `${this.config.env.APP_ORIGIN}/login` },
      { expiresAt: new Date(now.getTime() + INVITE_VALID_MS), locale, kind: 'invite' },
    );
    await this.accounts.markInviteSent(tx, user.id, now);
  }
}
