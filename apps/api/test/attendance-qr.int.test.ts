import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppConfig } from '../src/common/config/config.js';
import { QrTokens } from '../src/modules/scheduling/attendance/qr-tokens.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { UNKNOWN_ID } from './helpers/branches.js';

// add-attendance-clock tasks 2.1 – 2.3 — the branch QR endpoints P5.QR.01 – 03 (Part 5 §13 · P5-RULE-17 ·
// API-PERM-03 · API-AUD-01 · design D2): who may read, issue and revoke; one active token per branch; the
// audit rows carry the token's id and branch, never its value. Monday 05/Oct/2026 from 9:00 AM MMT; the
// B3 token of the spec scenarios is issued by U Kyaw Zin on Thursday 01/Oct/2026 at 9:00 AM.
const B = FIXTURE_IDS.branches;
const U = FIXTURE_IDS.users;
type Caller = { readonly cookie: string };
type Qr = {
  branch_id: string;
  active: {
    id: string;
    token: string;
    qr_payload: string;
    created_by: { display_name: string };
  } | null;
  history: {
    id: string;
    token?: string;
    created_at: string;
    created_by: { user_id: string };
    revoked_at: string | null;
    revoked_by: { user_id: string } | null;
  }[];
};

let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let origin = '';
let firstB3Token = '';

const at = (iso: string) => t.clock?.set(new Date(`${iso}+06:30`));
const read = (branch: string, caller: Caller) =>
  t.http.get(`/api/v1/branches/${branch}/attendance-qr`).set('Cookie', caller.cookie);
const issue = (branch: string, caller: Caller) =>
  t.http.post(`/api/v1/branches/${branch}/attendance-qr`).set('Cookie', caller.cookie).send({});
const revoke = (branch: string, caller: Caller, body: object = {}) =>
  t.http
    .post(`/api/v1/branches/${branch}/attendance-qr/revoke`)
    .set('Cookie', caller.cookie)
    .send(body);
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const rowsOf = (branchId: string) =>
  t.prisma.branch_attendance_qr_tokens.findMany({
    where: { branch_id: branchId },
    orderBy: { created_at: 'asc' },
  });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-01T09:00:00+06:30') });
  [kyawZin, hnin, zaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
  origin = t.app.get(AppConfig).env.APP_ORIGIN;
  const first = await issue(B.B3, kyawZin);
  expect(first.status).toBe(201);
  firstB3Token = (first.body as Qr).active?.token ?? '';
  at('2026-10-05T09:00:00');
});
afterAll(async () => {
  await t.close();
});

describe("add-attendance-clock · attendance · A branch's attendance QR is read with attendance_qr.view", () => {
  it("Scenario: Ma Hnin reads B3's code", async () => {
    const res = await read(B.B3, hnin);
    expect(res.status).toBe(200);
    const qr = res.body as Qr;
    expect(qr.branch_id).toBe(B.B3);
    expect(qr.active?.token).toBe(firstB3Token);
    expect(qr.active?.qr_payload).toBe(`${origin}/clock?t=${firstB3Token}`);
    expect(qr.active?.created_by).toMatchObject({ display_name: expect.any(String) as string });
    expect(qr.history).toHaveLength(1);
    expect(qr.history[0]).not.toHaveProperty('token');
    expect(qr.history[0]).toMatchObject({
      created_at: '2026-10-01T09:00:00+06:30',
      created_by: { user_id: U.E001 },
      revoked_at: null,
      revoked_by: null,
    });
  });

  it("Scenario: Another branch's manager — 404; a barber — 403 with the code", async () => {
    const other = await read(B.B3, zaw);
    expect(other.status).toBe(404);
    expect(other.body).toMatchObject({ code: 'not_found' });
    const barber = await read(B.B3, aung);
    expect(barber.status).toBe(403);
    expect(barber.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'attendance_qr.view' },
    });
  });

  it('U Kyaw Zin reads every branch; a branch with no code answers active null and no history', async () => {
    for (const branch of [B.B1, B.B2, B.B3]) expect((await read(branch, kyawZin)).status).toBe(200);
    expect((await read(B.B2, kyawZin)).body).toMatchObject({
      branch_id: B.B2,
      active: null,
      history: [],
    });
  });

  it('an id that is no branch, or no UUID, is 404; signed out is 401', async () => {
    for (const id of [UNKNOWN_ID, 'not-a-uuid']) {
      expect((await read(id, kyawZin)).status).toBe(404);
    }
    expect((await t.http.get(`/api/v1/branches/${B.B3}/attendance-qr`)).status).toBe(401);
  });

  it('reading writes no audit row', async () => {
    expect(await auditOf(await read(B.B3, hnin))).toHaveLength(0);
  });
});

describe('add-attendance-clock · attendance · Issuing and revoking need their own codes (API-PERM-03)', () => {
  it('a barber is refused issue and revoke with the missing code; nothing changes', async () => {
    const before = await rowsOf(B.B3);
    const created = await issue(B.B3, aung);
    expect(created.status).toBe(403);
    expect(created.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'attendance_qr.create' },
    });
    const revoked = await revoke(B.B3, aung);
    expect(revoked.status).toBe(403);
    expect(revoked.body).toMatchObject({ context: { required: 'attendance_qr.delete' } });
    expect(await rowsOf(B.B3)).toStrictEqual(before);
    expect(await auditOf(created)).toHaveLength(0);
  });

  it('Scenario: The Manager seed cannot revoke — 403 attendance_qr.delete', async () => {
    const res = await revoke(B.B3, hnin);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'attendance_qr.delete' },
    });
    expect((await rowsOf(B.B3)).filter((row) => row.revoked_at === null)).toHaveLength(1);
  });

  it("another branch's manager is refused a write on B3 with 403", async () => {
    expect((await issue(B.B3, zaw)).status).toBe(403);
    expect((await revoke(B.B3, zaw)).status).toBe(403);
  });
});

describe('add-attendance-clock · attendance · Issuing a code revokes the active one in the same transaction', () => {
  it("Scenario: First code of a branch — U Kyaw Zin issues B1's, nothing is revoked", async () => {
    const res = await issue(B.B1, kyawZin);
    expect(res.status).toBe(201);
    const qr = res.body as Qr;
    expect(qr.active?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(qr.active?.token ?? '', 'base64url')).toHaveLength(32);
    expect(qr.history).toHaveLength(1);
    expect(qr.history[0]?.revoked_at).toBeNull();
  });

  it('Scenario: Regenerate — Ma Hnin at 9:30 AM revokes the old token and issues a new one', async () => {
    at('2026-10-05T09:30:00');
    const res = await issue(B.B3, hnin);
    expect(res.status).toBe(201);
    const qr = res.body as Qr;
    expect(qr.active?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(qr.active?.token).not.toBe(firstB3Token);
    expect(qr.history).toHaveLength(2);
    expect(qr.history[0]?.id).toBe(qr.active?.id);
    expect(qr.history[1]).toMatchObject({
      revoked_at: '2026-10-05T09:30:00+06:30',
      revoked_by: { user_id: U.E002 },
    });
    for (const entry of qr.history) expect(entry).not.toHaveProperty('token');
    expect(JSON.stringify(qr.history)).not.toContain(firstB3Token);
  });

  it('QrTokens: the replaced token is found as revoked, the new one is the active one', async () => {
    const tokens = t.app.get(QrTokens);
    const old = await tokens.findByToken(t.prisma, firstB3Token);
    expect(old).toMatchObject({ branch_id: B.B3 });
    expect(old?.revoked_at).not.toBeNull();
    const active = await tokens.activeOf(t.prisma, B.B3);
    expect(active).not.toBeNull();
    expect((await tokens.findByToken(t.prisma, active?.token ?? ''))?.revoked_at).toBeNull();
    expect(await tokens.findByToken(t.prisma, 'A'.repeat(43))).toBeNull();
  });

  it('two concurrent issues for one branch leave exactly one active token', async () => {
    const both = await Promise.all([issue(B.B1, kyawZin), issue(B.B1, kyawZin)]);
    expect(both.map((res) => res.status)).toStrictEqual([201, 201]);
    const rows = await rowsOf(B.B1);
    expect(rows.filter((row) => row.revoked_at === null)).toHaveLength(1);
    expect(rows).toHaveLength(3);
  });

  it('the history lists at most 50 tokens, newest first, with 51 tokens stored', async () => {
    const base = new Date('2026-09-01T09:00:00+06:30').getTime();
    await t.prisma.branch_attendance_qr_tokens.createMany({
      data: Array.from({ length: 51 }, (_, i) => ({
        id: `0199a3f2-0000-7000-8a00-${String(i + 1).padStart(12, '0')}`,
        branch_id: B.B2,
        token: `S${String(i).padStart(2, '0')}${'x'.repeat(40)}`,
        created_by_user_id: U.E001,
        created_at: new Date(base + i * 60_000),
        revoked_at: new Date(base + i * 60_000 + 30_000),
        revoked_by_user_id: U.E001,
      })),
    });
    const qr = (await read(B.B2, kyawZin)).body as Qr;
    expect(qr.active).toBeNull();
    expect(qr.history).toHaveLength(50);
    expect(qr.history[0]?.id).toBe('0199a3f2-0000-7000-8a00-000000000051');
    expect(qr.history.at(-1)?.id).toBe('0199a3f2-0000-7000-8a00-000000000002');
  });
});

describe('add-attendance-clock · attendance · A code is revoked without replacement with attendance_qr.delete', () => {
  it('Scenario: The admin revokes — active null, the old token marked revoked with the time and user', async () => {
    at('2026-10-05T09:40:00');
    const res = await revoke(B.B3, kyawZin, { reason: 'Poster stolen' });
    expect(res.status).toBe(200);
    const qr = res.body as Qr;
    expect(qr.active).toBeNull();
    expect(qr.history[0]).toMatchObject({
      revoked_at: '2026-10-05T09:40:00+06:30',
      revoked_by: { user_id: U.E001 },
    });
  });

  it('Scenario: A repeat — 200, active null, no row changed, no audit row', async () => {
    const before = await rowsOf(B.B3);
    at('2026-10-05T09:41:00');
    const res = await revoke(B.B3, kyawZin);
    expect(res.status).toBe(200);
    expect((res.body as Qr).active).toBeNull();
    expect(await rowsOf(B.B3)).toStrictEqual(before);
    expect(await auditOf(res)).toHaveLength(0);
  });

  it('the body is optional and a reason over 1,000 characters is a 400 on reason', async () => {
    const none = await t.http
      .post(`/api/v1/branches/${B.B2}/attendance-qr/revoke`)
      .set('Cookie', kyawZin.cookie);
    expect(none.status).toBe(200);
    const long = await revoke(B.B1, kyawZin, { reason: 'x'.repeat(1001) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ code: 'validation', errors: [{ field: 'reason' }] });
  });

  it('a revoked branch refuses nothing else: a new code can be issued again', async () => {
    const res = await issue(B.B3, kyawZin);
    expect(res.status).toBe(201);
    expect((res.body as Qr).active).not.toBeNull();
  });
});

describe('add-attendance-clock · attendance · An attendance QR token never reaches an audit row', () => {
  const tokensOfAllBranches = async () =>
    (await t.prisma.branch_attendance_qr_tokens.findMany({ select: { token: true } })).map(
      (row) => row.token,
    );

  it('Scenario: Audit of a regenerate — after = { id, branch_id }, one row, no token in its JSON', async () => {
    at('2026-10-05T10:00:00');
    const res = await issue(B.B3, hnin);
    const qr = res.body as Qr;
    const rows = await auditOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 1,
      action: 'attendance_qr.issue',
      entity_type: 'branch_attendance_qr_tokens',
      entity_id: qr.active?.id,
      branch_id: B.B3,
      actor_user_id: U.E002,
      after_data: { id: qr.active?.id, branch_id: B.B3 },
    });
    const text = JSON.stringify(rows);
    for (const token of await tokensOfAllBranches()) expect(text).not.toContain(token);
  });

  it('Scenario: Audit of a revoke — the reason, the token id, the branch, no token value', async () => {
    const before = await read(B.B3, kyawZin);
    const activeId = (before.body as Qr).active?.id;
    const res = await revoke(B.B3, kyawZin, { reason: 'Poster stolen' });
    const rows = await auditOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'attendance_qr.revoke',
      entity_type: 'branch_attendance_qr_tokens',
      entity_id: activeId,
      branch_id: B.B3,
      actor_user_id: U.E001,
      reason: 'Poster stolen',
      after_data: { id: activeId, branch_id: B.B3 },
    });
    const text = JSON.stringify(rows);
    for (const token of await tokensOfAllBranches()) expect(text).not.toContain(token);
  });

  it('a revoke without a reason stores none', async () => {
    await issue(B.B3, kyawZin);
    const rows = await auditOf(await revoke(B.B3, kyawZin));
    expect(rows).toMatchObject([{ action: 'attendance_qr.revoke', reason: null }]);
  });
});
