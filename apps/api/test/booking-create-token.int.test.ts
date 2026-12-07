import { createHash } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  B3,
  E,
  KO_PHYO_PHONE,
  T1,
  T2,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 3.3 · 3.4 (tests first) — the manage token (D-BKG-11 · ADR-004 · API-IDEM-02 / 03 · P3-RULE-04
// #1 · P3-RULE-10): checked, stored only as its SHA-256, a repeat with the same booking replays (200), a repeat with
// another booking is 422 `idempotency_mismatch`, and two simultaneous submits are served one after the other.
let w: BookingWorld;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const bkSu = (change: Record<string, unknown> = {}) =>
  bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30', ...change });

describe('the token is checked', () => {
  it('Scenario: 42 characters → 400 validation naming manage_token, nothing written', async () => {
    const before = await w.written();
    const res = await w.book(who.hnin, bkSu({ manage_token: 'A'.repeat(42) }));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'manage_token' }] });
    expect(await w.written()).toStrictEqual(before);
  });

  it('Scenario: a character outside base64url — 42 × A followed by + → 400 validation', async () => {
    const res = await w.book(who.hnin, bkSu({ manage_token: `${'A'.repeat(42)}+` }));
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([400, 'validation']);
  });
});

describe('a good token', () => {
  it('Scenario: only the SHA-256 of T1 is stored; no table holds T1', async () => {
    const res = await w.book(who.hnin, bkSu());
    expect(res.status).toBe(201);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.manage_token_hash).toBe(sha(T1));
    expect(row.manage_token_hash).toMatch(/^[0-9a-f]{64}$/);
    const audit = await w.prisma.audit_events.findMany({ where: { entity_id: row.id } });
    expect(JSON.stringify([row, audit])).not.toContain(T1);
    expect(JSON.stringify(audit)).not.toContain(sha(T1));
  });
});

describe('a repeated token with the same booking returns that booking', () => {
  it('Scenario: the reply was lost — 200, Idempotent-Replayed, the same id and manage_url, warnings [], one row, one audit row', async () => {
    const first = await w.book(who.hnin, bkSu());
    expect(first.status).toBe(201);
    const second = await w.book(who.hnin, bkSu());
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.manage_url).toBe(`https://point.test/booking/${T1}`);
    expect(second.body.warnings).toStrictEqual([]);
    expect(await w.prisma.bookings.count()).toBe(1);
    const audit = await w.prisma.audit_events.count({
      where: { action: 'booking.create', entity_id: first.body.id },
    });
    expect(audit).toBe(1);
  });

  it('Scenario: the phone typed another way (+95977123456) is again the replay', async () => {
    const first = await w.book(who.hnin, bkSu());
    const second = await w.book(who.hnin, bkSu({ phone: '+95977123456' }));
    expect([first.status, second.status]).toStrictEqual([201, 200]);
    expect(second.body.id).toBe(first.body.id);
  });

  it('Scenario: a replay writes nothing — no customer, no audit row, no second booking', async () => {
    await w.book(who.hnin, bkSu());
    const before = await w.written();
    await w.book(who.hnin, bkSu());
    expect(await w.written()).toStrictEqual(before);
  });
});

describe('a repeated token with another booking is refused', () => {
  it('Scenario: same token, other time — 422 idempotency_mismatch and one booking', async () => {
    await w.book(who.hnin, bkSu());
    const res = await w.book(who.hnin, bkSu({ starts_at: '2026-10-05T15:00:00+06:30' }));
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'idempotency_mismatch' });
    expect(await w.prisma.bookings.count()).toBe(1);
  });

  it('Scenario: same token, other phone → 422 idempotency_mismatch', async () => {
    await w.book(who.hnin, bkSu());
    const res = await w.book(who.hnin, bkSu({ phone: KO_PHYO_PHONE, customer_name: 'Ko Phyo' }));
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([
      422,
      'idempotency_mismatch',
    ]);
  });

  it('same token, other barber → 422 idempotency_mismatch, never slot_taken', async () => {
    await w.book(who.hnin, bkSu());
    const res = await w.book(who.hnin, bkSu({ booked_employee_id: E.E005 }));
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([
      422,
      'idempotency_mismatch',
    ]);
  });
});

describe('two submits at the same moment', () => {
  it('Scenario: two connections with T2 → one 201, one 200 Idempotent-Replayed, one booking', async () => {
    const body = bookingBody({ manage_token: T2, branch_id: B3 });
    const [a, b] = await Promise.all([w.book(who.hnin, body), w.book(who.hnin, body)]);
    expect([a.status, b.status].sort()).toStrictEqual([200, 201]);
    const replay = a.status === 200 ? a : b;
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(a.body.id).toBe(b.body.id);
    expect(await w.prisma.bookings.count()).toBe(1);
  });
});
