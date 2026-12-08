import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppConfig } from '../src/common/config/config.js';
import { FIXTURE_IDS } from '@point/shared/testing';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-backup-restore tasks 2.13 and 2.14 (sidecar reports) — "Only the operator key opens the internal backup
// endpoints", "The sidecar reports the start of a run once per id", "The sidecar and the restore script report
// the end of a run", "Every run report … is audited without a secret" (P8.INT.01 – 03 · P8-RULE-09 ·
// P8-RULE-20 · API-SHAPE-02 · ADR-009 · CG-SEC-10). 05/Oct/2026 03:05 AM.
const NOW = new Date('2026-10-05T03:05:00+06:30');
const BASE = '/api/v1/internal/backup-runs';
const ID = '5b1c0000-0000-4000-8000-000000000501';
const START = { id: ID, kind: 1, started_at: '2026-10-05T03:00:04+06:30' };
const DONE = {
  status: 2,
  finished_at: '2026-10-05T03:02:14+06:30',
  size_bytes: 52428800,
  location: 'daily/2026-10-05.dump',
  checksum: 'a'.repeat(64),
};
let s: SeededApp;
let key: string;
let ssr: string;

beforeAll(async () => {
  s = await seededApp(NOW);
  ({ INTERNAL_OPS_KEY: key, INTERNAL_SSR_KEY: ssr } = s.app.get(AppConfig).env);
});
afterAll(() => s.close());

const send = (method: 'post' | 'patch' | 'get', path: string, body?: object, header = key) =>
  s.http[method](path).set('X-Internal-Key', header).send(body);
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  s.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });

describe('Scenario: only the operator key opens the endpoints', () => {
  it.each([
    ['the SSR key', () => send('get', `${BASE}/${ID}`, undefined, ssr)],
    ['a wrong key', () => send('get', `${BASE}/${ID}`, undefined, 'wrong-key-wrong-key')],
    ['no key', () => s.http.get(`${BASE}/${ID}`)],
  ])('%s is 401 unauthenticated', async (_name, run) => {
    const res = await run();
    expect([res.status, res.body.code]).toStrictEqual([401, 'unauthenticated']);
  });

  it('the right key during maintenance is 404 for an unknown id, never 503', async () => {
    await storeSetting(s, 'system.maintenance', { enabled: true });
    const res = await send('get', `${BASE}/${crypto.randomUUID()}`);
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    await storeSetting(s, 'system.maintenance', { enabled: false });
  });
});

describe('Scenario: the start of a run (P8.INT.01)', () => {
  it('a daily run starts 201, the same id again 200 with one row', async () => {
    const first = await send('post', BASE, START);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ id: ID, status: 1, finished_at: null, performed_by: null });
    const again = await send('post', BASE, START);
    expect([again.status, again.body.id]).toStrictEqual([200, ID]);
    expect(await s.prisma.backup_runs.count({ where: { id: ID } })).toBe(1);
    expect(await rowsOf(first)).toHaveLength(1);
    expect(await rowsOf(again)).toHaveLength(0);
  });

  it('writes one source-3 row backup.run_report with no actor and no secret', async () => {
    const rows = await s.prisma.audit_events.findMany({ where: { entity_id: ID } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'backup.run_report',
      source: 3,
      actor_user_id: null,
      entity_type: 'backup_runs',
      branch_id: null,
    });
  });

  it('kind 4 is 400 validation at kind; a performer on kind 1 is 400', async () => {
    const four = await send('post', BASE, { ...START, id: crypto.randomUUID(), kind: 4 });
    expect([four.status, four.body.errors[0].field]).toStrictEqual([400, 'kind']);
    const performer = await send('post', BASE, {
      ...START,
      id: crypto.randomUUID(),
      performed_by_user_id: FIXTURE_IDS.users.E001,
    });
    expect([performer.status, performer.body.code]).toStrictEqual([400, 'validation']);
  });

  it('the automatic restore test (kind 3) has no performer: 201', async () => {
    const res = await send('post', BASE, {
      id: crypto.randomUUID(),
      kind: 3,
      started_at: '2026-10-01T04:00:02+06:30',
    });
    expect([res.status, res.body.performed_by]).toStrictEqual([201, null]);
  });
});

describe('Scenario: the end of a run (P8.INT.02)', () => {
  it('FAILED needs a message, SUCCESS cannot finish before it started, both 400 and the run stays RUNNING', async () => {
    const noMessage = await send('patch', `${BASE}/${ID}`, {
      status: 3,
      finished_at: DONE.finished_at,
    });
    expect([noMessage.status, noMessage.body.errors[0].field]).toStrictEqual([
      400,
      'error_message',
    ]);
    const early = await send('patch', `${BASE}/${ID}`, {
      ...DONE,
      finished_at: '2026-10-05T03:00:03+06:30',
    });
    expect([early.status, early.body.errors[0].field]).toStrictEqual([400, 'finished_at']);
    expect((await send('get', `${BASE}/${ID}`)).body.status).toBe(1);
  });

  it('error_message of 1,000 characters is 200 on a failed run, 1,001 is 400', async () => {
    const other = crypto.randomUUID();
    await send('post', BASE, { ...START, id: other, started_at: '2026-10-04T03:00:00+06:30' });
    const long = await send('patch', `${BASE}/${other}`, {
      status: 3,
      finished_at: '2026-10-04T03:01:00+06:30',
      error_message: 'e'.repeat(1_001),
    });
    expect(long.status).toBe(400);
    const ok = await send('patch', `${BASE}/${other}`, {
      status: 3,
      finished_at: '2026-10-04T03:01:00+06:30',
      error_message: 'e'.repeat(1_000),
    });
    expect(ok.status).toBe(200);
  });

  it('a SUCCESS lasts 2 min 10 s; a repeat is 200 with no audit row; a different value is 409 invalid_transition', async () => {
    const first = await send('patch', `${BASE}/${ID}`, DONE);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: 2, finished_at: '2026-10-05T03:02:14+06:30' });
    expect(await rowsOf(first)).toHaveLength(1);
    const repeat = await send('patch', `${BASE}/${ID}`, DONE);
    expect(repeat.status).toBe(200);
    expect(await rowsOf(repeat)).toHaveLength(0);
    const other = await send('patch', `${BASE}/${ID}`, {
      status: 3,
      finished_at: DONE.finished_at,
      error_message: 'upload: the bucket refused the object',
    });
    expect([other.status, other.body.code, other.body.context.status]).toStrictEqual([
      409,
      'invalid_transition',
      2,
    ]);
  });

  it('an unknown id is 404 not_found', async () => {
    const res = await send('patch', `${BASE}/${crypto.randomUUID()}`, DONE);
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });

  it('a day of reports holds no INTERNAL_OPS_KEY, INTERNAL_SSR_KEY or BACKUP_S3_ value in any audit row', async () => {
    const text = JSON.stringify(
      await s.prisma.audit_events.findMany({ where: { action: 'backup.run_report' } }),
    );
    for (const secret of [
      key,
      ssr,
      process.env.BACKUP_S3_SECRET_ACCESS_KEY,
      process.env.BACKUP_S3_ACCESS_KEY_ID,
    ]) {
      if (secret !== undefined && secret !== '') expect(text).not.toContain(secret);
    }
  });
});
