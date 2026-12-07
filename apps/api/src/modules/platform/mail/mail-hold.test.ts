import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Jobs, JobSendOptions } from '../jobs/jobs.service.js';
import { Mail } from './mail.service.js';

// add-employee-management task 3.8 — ADR-007 · owner EM4 · design D9: an invite is held until the next
// 06:30 Myanmar time when 100 e-mail jobs were created since the last 06:30; a sign-in code never is.
const config = { env: { MAIL_PAYLOAD_KEY: randomBytes(32).toString('base64') } } as never;

class FixedClock extends Clock {
  constructor(private readonly instant: string) {
    super();
  }
  override now(): Date {
    return new Date(this.instant);
  }
}

async function enqueue(options: { now: string; count: number; kind?: 'invite' | 'otp' }) {
  const sent: JobSendOptions[] = [];
  const counted: { name: string; since: Date }[] = [];
  const jobs = {
    countCreatedSince: (_tx: Tx, name: string, since: Date) => {
      counted.push({ name, since });
      return Promise.resolve(options.count);
    },
    send: (_tx: Tx, _name: string, _data: object, sendOptions: JobSendOptions) => {
      sent.push(sendOptions);
      return Promise.resolve('job-id');
    },
  } as unknown as Jobs;
  await new Mail(jobs, config, new FixedClock(options.now)).enqueue(
    {} as Tx,
    'auth.invite',
    'lin@point.test',
    { name: 'Ko Lin', link: 'https://app.point.test/login' },
    { expiresAt: new Date('2026-10-12T09:30:00+06:30'), locale: null, kind: options.kind },
  );
  return { options: sent[0], counted };
}

describe('Mail.enqueue — the daily limit (task 3.8)', () => {
  it('holds the 101st invite of the day until 06:30 the next day', async () => {
    const { options, counted } = await enqueue({
      now: '2026-10-05T09:30:00+06:30',
      count: 100,
      kind: 'invite',
    });
    expect(options?.startAfter).toStrictEqual(new Date('2026-10-06T06:30:00+06:30'));
    expect(counted).toStrictEqual([
      { name: 'email.send', since: new Date('2026-10-05T06:30:00+06:30') },
    ]);
  });

  it('sends the 100th now', async () => {
    const { options } = await enqueue({
      now: '2026-10-05T09:30:00+06:30',
      count: 99,
      kind: 'invite',
    });
    expect(options?.startAfter).toBeUndefined();
  });

  it('counts from 06:30: a full day before 06:30 holds, at 06:30 the count restarts', async () => {
    const before = await enqueue({
      now: '2026-10-06T06:29:00+06:30',
      count: 100,
      kind: 'invite',
    });
    expect(before.options?.startAfter).toStrictEqual(new Date('2026-10-06T06:30:00+06:30'));
    const start = await enqueue({ now: '2026-10-06T06:30:00+06:30', count: 0, kind: 'invite' });
    expect(start.options?.startAfter).toBeUndefined();
    expect(start.counted[0]?.since).toStrictEqual(new Date('2026-10-06T06:30:00+06:30'));
  });

  it.each([['otp' as const], [undefined]])('never holds a sign-in code (kind %s)', async (kind) => {
    const { options, counted } = await enqueue({
      now: '2026-10-05T09:30:00+06:30',
      count: 100,
      kind,
    });
    expect(options?.startAfter).toBeUndefined();
    expect(counted).toHaveLength(0);
  });
});
