import { describe, expect, it } from 'vitest';

import type { Clock } from '../../../common/clock/clock.js';
import type { AppConfig } from '../../../common/config/config.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { UserAccounts } from '../../../common/identity/user-accounts.js';
import type { Mail } from '../../platform/index.js';
import { InviteMail } from './invite-mail.js';

// add-employee-management task 3.7 — D-AUTH-03 · design D9: the invite mail carries the login link and the
// name only, is queued as kind 'invite' for 7 days, and `invite_last_sent_at` is stored after it.
const NOW = new Date('2026-10-05T03:00:00Z');

function build() {
  const steps: string[] = [];
  const queued: { template: string; to: string; params: object; options: object }[] = [];
  const invite = new InviteMail(
    {
      enqueue: (_tx: Tx, template: string, to: string, params: object, options: object) => {
        steps.push('enqueue');
        queued.push({ template, to, params, options });
        return Promise.resolve();
      },
    } as unknown as Mail,
    {
      markInviteSent: (_tx: Tx, userId: string, at: Date) => {
        steps.push(`mark ${userId} ${at.toISOString()}`);
        return Promise.resolve();
      },
    } as unknown as UserAccounts,
    { env: { APP_ORIGIN: 'https://app.point.test' } } as unknown as AppConfig,
    { now: () => NOW } as unknown as Clock,
  );
  return { invite, steps, queued };
}

describe('InviteMail.send', () => {
  it('queues auth.invite with the name and the login link only, then stores the send time', async () => {
    const { invite, steps, queued } = build();
    await invite.send({} as Tx, { id: 'u1', email: 'lin@point.test', ui_language: null }, 'Ko Lin');
    expect(queued).toStrictEqual([
      {
        template: 'auth.invite',
        to: 'lin@point.test',
        params: { name: 'Ko Lin', link: 'https://app.point.test/login' },
        options: {
          expiresAt: new Date('2026-10-12T03:00:00Z'),
          locale: null,
          kind: 'invite',
        },
      },
    ]);
    expect(steps).toStrictEqual(['enqueue', 'mark u1 2026-10-05T03:00:00.000Z']);
  });

  it.each([
    [1, 'my'],
    [2, 'en'],
  ] as const)('uses the language of the user (ui_language %i)', async (ui_language, locale) => {
    const { invite, queued } = build();
    await invite.send({} as Tx, { id: 'u1', email: 'lin@point.test', ui_language }, 'Ko Lin');
    expect(queued[0]?.options).toMatchObject({ locale });
  });
});
