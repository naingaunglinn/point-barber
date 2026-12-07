import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppConfig } from '../src/common/config/config.js';
import { MailTemplates } from '../src/modules/platform/mail/mail-templates.js';
import { decryptParams } from '../src/modules/platform/mail/payload-cipher.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { requestCode } from './helpers/sign-in.js';

// add-employee-management tasks 3.7 and 3.8 — the organization requirements "The invite e-mail is the login
// link and is sent when the employee is created" and "Invites over the Resend day limit are held until the
// next day" (D-AUTH-03 · ADR-007 · owner EM4 · design D9), and the resend of the auth spec (P1.EMP.13).
// Monday 05/Oct/2026 at 9:30 AM MMT. The mail is read from the job payload (decrypted with the test key)
// and rendered with the real templates; pg-boss stamps `created_on` with the database clock, so the
// 06:29 / 06:30 boundary is the unit test of `lastResendBoundary`. The scenarios run in order: the 99 and
// the 100 are one run — the invite that reaches 100 is sent now, the next one is held.
const E = FIXTURE_IDS.employees;
const { B3 } = FIXTURE_IDS.branches;
const EMAIL_SEND = 'email.send';
let t: SeededApp;
let cookie: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  cookie = (await t.signIn('E001')).cookie;
});
afterAll(async () => {
  await t.close();
});

interface JobRow {
  readonly params_enc: string;
  readonly start_after: Date;
  readonly created_on: Date;
}
const jobsTo = (email: string) =>
  t.prisma.$queryRaw<JobRow[]>`
    SELECT data->>'params_enc' AS params_enc, start_after, created_on FROM pgboss.job
    WHERE name = ${EMAIL_SEND} AND data->>'to' = ${email} ORDER BY created_on, id`;
const emailJobCount = async () => {
  const [row] = await t.prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM pgboss.job WHERE name = ${EMAIL_SEND}`;
  return Number(row?.n ?? 0);
};
/** Adds filler e-mail jobs until the table holds `total`; the real jobs of the run count too. */
const fillTo = async (total: number) => {
  const missing = total - (await emailJobCount());
  expect(missing).toBeGreaterThanOrEqual(0);
  await t.prisma.$executeRaw`
    INSERT INTO pgboss.job (name, data, state)
    SELECT ${EMAIL_SEND}, '{}'::jsonb, 'completed' FROM generate_series(1, ${missing}::int)`;
};
const mailOf = (row: JobRow) =>
  new MailTemplates().render(
    'auth.invite',
    'en',
    decryptParams(row.params_enc, t.app.get(AppConfig).env.MAIL_PAYLOAD_KEY),
  );
const create = (n: number, extra: object = {}) =>
  t.http
    .post('/api/v1/employees')
    .set('Cookie', cookie)
    .send({
      email: `invite${String(n)}@point.test`,
      name_mm: `ကိုလင်း ${String(n)}`,
      employee_code: `V${String(n).padStart(3, '0')}`,
      branch_ids: [B3],
      ...extra,
    });
const userOf = (email: string) => t.prisma.users.findUniqueOrThrow({ where: { email } });
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });

describe('add-employee-management · organization · The invite e-mail is the login link', () => {
  it('Scenario: The default sends the invite — link only, no number, no token', async () => {
    const res = await create(1);
    expect(res.status).toBe(201);
    const jobs = await jobsTo('invite1@point.test');
    expect(jobs).toHaveLength(1);
    const mail = mailOf(jobs[0] as JobRow);
    expect(mail.subject).toBe('You have been added to Point Barbershop');
    expect(mail.text).toContain(`${t.app.get(AppConfig).env.APP_ORIGIN}/login`);
    expect(`${mail.text}${mail.html}`).not.toMatch(/[0-9]{8}|token/i);
    expect((await userOf('invite1@point.test')).invite_last_sent_at).toStrictEqual(
      new Date('2026-10-05T09:30:00+06:30'),
    );
    // The payload is stored encrypted and the audit rows hold no mail text.
    expect(JSON.stringify(jobs[0])).not.toContain('/login');
    expect(JSON.stringify(await auditOf(res))).not.toMatch(/https?:|token|added you/i);
  });

  it('Scenario: A bulk import does not send', async () => {
    const res = await create(2, { send_invite: false });
    expect(res.status).toBe(201);
    expect(await jobsTo('invite2@point.test')).toHaveLength(0);
    const user = await userOf('invite2@point.test');
    expect(user.invite_last_sent_at).toBeNull();
    expect(user.invited_at).toStrictEqual(new Date('2026-10-05T09:30:00+06:30'));
  });

  it('Scenario: A rolled-back create sends nothing', async () => {
    const res = await create(3, { employee_code: 'E004' });
    expect(res.status).toBe(409);
    expect(await jobsTo('invite3@point.test')).toHaveLength(0);
  });

  it('Scenario: A resend queues the invite again with the link only', async () => {
    const res = await t.http
      .post(`/api/v1/employees/${E.E008}/invite/resend`)
      .set('Cookie', cookie)
      .send({});
    expect(res.status).toBe(202);
    const jobs = await jobsTo('thida@point.test');
    expect(jobs).toHaveLength(1);
    expect(mailOf(jobs[0] as JobRow).text).toContain('/login');
    expect(`${mailOf(jobs[0] as JobRow).text}`).not.toMatch(/[0-9]{8}|token/i);
    expect(JSON.stringify(await auditOf(res))).not.toMatch(/https?:|token|added you/i);
  });
});

describe('add-employee-management · organization · Invites over the Resend day limit are held', () => {
  it('Scenario: The 100th is sent now', async () => {
    await fillTo(99);
    expect((await create(4)).status).toBe(201);
    const [job] = await jobsTo('invite4@point.test');
    expect(job?.start_after.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('Scenario: The 101st is held until 06:30 the next day, the answer does not change', async () => {
    expect(await emailJobCount()).toBe(100);
    const res = await create(5);
    expect(res.status).toBe(201);
    const [job] = await jobsTo('invite5@point.test');
    expect(job?.start_after).toStrictEqual(new Date('2026-10-06T06:30:00+06:30'));
    expect((await userOf('invite5@point.test')).invite_last_sent_at).toStrictEqual(
      new Date('2026-10-05T09:30:00+06:30'),
    );
  });

  it('Scenario: A code is never held', async () => {
    const aung = await t.prisma.users.findUniqueOrThrow({ where: { id: FIXTURE_IDS.users.E004 } });
    expect((await requestCode(t, aung.email)).status).toBe(202);
    const jobs = await jobsTo(aung.email);
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) expect(job.start_after.getTime()).toBeLessThanOrEqual(Date.now());
  });
});
