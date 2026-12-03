import { randomUUID } from 'node:crypto';

import { ErrorCode, type SaleDto, type VisitDto } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import {
  type Client,
  type Seen,
  connect,
  listening,
  namesOf,
  settle,
  until,
} from './helpers/realtime.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-realtime-gateway tasks 5.1 – 5.4 — "Part 4 emits its visit and sale events after commit" (P4-RULE-21 ·
// Part 4 §10 · design D9), with real sockets and real PostgreSQL: Ko Aung's phone and laptop (two sessions),
// Ma Hnin (B3 manager) and Ko Htet (B1). Monday 05/Oct/2026 at B3; the fake clock moves two seconds between
// steps so the one-per-second coalescing of `visit.*` / `sale.*` never holds an event of a step back (the
// held event of FINISH and INCOMPLETE is released by one more second).
const { branches, services, users } = FIXTURE_IDS;
const AUNG = 'E004';
const MIN = 'E005';
const mmt = (local: string) => new Date(`${local}+06:30`);

let s: SeededApp;
let api: WalkinHttp;
let url: string;
let now = mmt('2026-10-05T10:05:00');
const open: Client[] = [];
let phone: Client;
let laptop: Client;
let hnin: Client;
let htet: Client;
let cash: string;

const join = async (who: 'E002' | 'E004' | 'E006') => {
  const client = await connect(s, url, { cookie: (await s.signIn(who)).cookie });
  open.push(client);
  return client;
};
/** Moves the clock `seconds` forward (the coalescing window of the branch is then open). */
const tick = (seconds: number) => {
  now = new Date(now.getTime() + seconds * 1000);
  s.clock?.set(now);
};
const heard = (client: Client, from: number): Seen[] => client.seen.slice(from);
const counts = () => [phone, laptop, hnin, htet].map((client) => client.seen.length);
const data = (seen: Seen | undefined): Record<string, unknown> => {
  const envelope = seen?.envelope;
  if (typeof envelope !== 'object' || envelope === null || !('data' in envelope))
    throw new Error('no envelope');
  return envelope.data as Record<string, unknown>;
};
const envelopeOf = (seen: Seen | undefined): Record<string, unknown> =>
  (seen?.envelope ?? {}) as Record<string, unknown>;

beforeAll(async () => {
  s = await seededApp(now, { realtime: 'socket' });
  api = walkinHttp(s);
  url = await listening(s);
  cash = (
    await s.app.get(PrismaService).payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })
  ).id;
  phone = await join(AUNG);
  laptop = await join(AUNG);
  hnin = await join('E002');
  htet = await join('E006');
}, 60_000);
afterAll(async () => {
  for (const client of open) client.socket.close();
  await s.close();
});

describe('Part 4 emits its visit and sale events after commit (P4-RULE-21)', () => {
  let visit: VisitDto;
  let sale: SaleDto;
  let paymentId = '';

  it("Scenario: START on the barber's phone — his laptop and Ma Hnin hear it within a second, Ko Htet does not", async () => {
    const [p, l, h] = [phone, laptop, hnin].map((client) => client.seen.length);
    visit = await api.start(AUNG, [services.HAIRCUT]);
    sale = visit.sale;
    // Within a second of the commit: the response is the commit.
    await until(
      () => laptop.seen.length === (l ?? 0) + 1 && hnin.seen.length === (h ?? 0) + 1,
      1000,
    );
    for (const client of [laptop, hnin]) {
      const [seen] = heard(client, client === laptop ? (l ?? 0) : (h ?? 0));
      expect(envelopeOf(seen)).toMatchObject({
        event: 'visit.started',
        branch_id: branches.B3,
        entity_type: 'visits',
        entity_id: visit.id,
        actor_user_id: users.E004,
      });
      expect(data(seen)).toMatchObject({
        visit_id: visit.id,
        sale_id: sale.id,
        is_late_entry: false,
        proxy_reason: null,
      });
    }
    await until(() => phone.seen.length === (p ?? 0) + 1);
    await settle();
    expect(htet.seen).toStrictEqual([]);
  });

  it('Scenario: COMPLETE — visit.completed with status 2 to the same sockets', async () => {
    tick(2);
    const before = counts();
    await api.complete(AUNG, visit.id);
    await until(
      () =>
        laptop.seen.length === (before[1] ?? 0) + 1 && hnin.seen.length === (before[2] ?? 0) + 1,
    );
    expect(heard(laptop, before[1] ?? 0).map((seen) => envelopeOf(seen)['event'])).toStrictEqual([
      'visit.completed',
    ]);
    expect(data(heard(laptop, before[1] ?? 0)[0])).toStrictEqual({
      visit_id: visit.id,
      sale_id: sale.id,
      status: 2,
    });
    expect(htet.seen).toStrictEqual([]);
  });

  it('Scenario: A service line is added — sale.updated lines, no amount, the total is read through the sale', async () => {
    tick(2);
    const before = counts();
    const res = await api.post(AUNG, `/sales/${sale.id}/items`, {
      line_type: 1,
      service_id: services.SHAVE,
      added_reason: 'Customer asked for a shave',
    });
    expect(res.status).toBe(200);
    await until(() => laptop.seen.length === (before[1] ?? 0) + 1);
    const [seen] = heard(laptop, before[1] ?? 0);
    expect(envelopeOf(seen)['event']).toBe('sale.updated');
    expect(data(seen)).toStrictEqual({ sale_id: sale.id, visit_id: visit.id, change: 'lines' });
    const read = await api.get(AUNG, `/sales/${sale.id}`);
    expect(read.body).toMatchObject({ total_amount: 13_000 });
    expect(JSON.stringify(seen)).not.toMatch(/13000|10000|3000/);
  });

  it('Scenario: A payment is added and voided — sale.updated payments twice, payment.voided once, to the branch and the performer', async () => {
    tick(2);
    const before = counts();
    const paid = await api.pay(AUNG, sale.id, { payment_method_id: cash, amount: 10_000 });
    paymentId = paid.payments[0]?.id ?? '';
    await until(() => laptop.seen.length === (before[1] ?? 0) + 1);
    tick(2);
    const voided = await api.post(AUNG, `/payments/${paymentId}/void`, { reason: 'Wrong amount' });
    expect(voided.status).toBe(200);
    await until(() => laptop.seen.length === (before[1] ?? 0) + 3);
    const events = heard(laptop, before[1] ?? 0);
    expect(events.map((seen) => envelopeOf(seen)['event'])).toStrictEqual([
      'sale.updated',
      'sale.updated',
      'payment.voided',
    ]);
    expect(data(events[0])).toMatchObject({ change: 'payments' });
    expect(data(events[1])).toMatchObject({ change: 'payments' });
    expect(data(events[2])).toStrictEqual({ payment_id: paymentId, sale_id: sale.id });
    expect(envelopeOf(events[2])).toMatchObject({
      branch_id: branches.B3,
      actor_user_id: users.E004,
    });
    expect(JSON.stringify(events)).not.toMatch(/10000/);
    await until(() => hnin.seen.length >= (before[2] ?? 0) + 3);
    expect(htet.seen).toStrictEqual([]);
  });

  it('Scenario: FINISH with cash — visit.finished and sale.finished with the receipt number, no amount', async () => {
    tick(2);
    await api.pay(AUNG, sale.id, { payment_method_id: cash, amount: 13_000 });
    await until(() => namesOf(laptop).at(-1) === 'sale.updated' && laptop.seen.length > 0);
    tick(2);
    const before = counts();
    const finished = await api.finish(AUNG, sale.id, { expected_total_amount: 13_000 });
    expect(finished.receipt_number).toMatch(/^B3-2026-OCT-\d{5}$/);
    await until(() => laptop.seen.length >= (before[1] ?? 0) + 1);
    tick(1);
    await until(() => laptop.seen.length >= (before[1] ?? 0) + 2);
    const events = heard(laptop, before[1] ?? 0);
    expect(events.map((seen) => envelopeOf(seen)['event'])).toStrictEqual([
      'visit.finished',
      'sale.finished',
    ]);
    expect(data(events[0])).toStrictEqual({ visit_id: visit.id, sale_id: sale.id, status: 3 });
    expect(data(events[1])).toStrictEqual({
      sale_id: sale.id,
      visit_id: visit.id,
      receipt_number: finished.receipt_number,
      business_date: '2026-10-05',
      finished_by_user_id: users.E004,
    });
    expect(JSON.stringify(events)).not.toMatch(/13000|10000/);
    expect(htet.seen).toStrictEqual([]);
  });

  it('Scenario: A repeated FINISH — 200, the same receipt number, no event', async () => {
    tick(3);
    await settle();
    const before = counts();
    const again = await api.post(AUNG, `/sales/${sale.id}/finish`, {
      expected_total_amount: 13_000,
    });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: sale.id, status: 2 });
    await s.app.get(BackgroundTasks).drain();
    await settle();
    expect(counts()).toStrictEqual(before);
  });

  it('Scenario: INCOMPLETE — visit.incomplete and sale.cancelled', async () => {
    tick(3);
    const next = await api.start(AUNG, [services.HAIRCUT]);
    await until(() => namesOf(laptop).at(-1) === 'visit.started');
    tick(2);
    const before = counts();
    const res = await api.post(AUNG, `/visits/${next.id}/incomplete`, { reason: 'Customer left' });
    expect(res.status).toBe(200);
    await until(() => laptop.seen.length >= (before[1] ?? 0) + 1);
    tick(1);
    await until(() => laptop.seen.length >= (before[1] ?? 0) + 2);
    const events = heard(laptop, before[1] ?? 0);
    expect(events.map((seen) => envelopeOf(seen)['event'])).toStrictEqual([
      'visit.incomplete',
      'sale.cancelled',
    ]);
    expect(data(events[0])).toMatchObject({ visit_id: next.id, status: 0 });
    expect(data(events[1])).toMatchObject({ visit_id: next.id });
    expect(htet.seen).toStrictEqual([]);
  });

  it('Scenario: A refused START and a refused payment collect nothing', async () => {
    tick(3);
    await settle();
    const before = counts();
    const refused = await api.post(
      MIN,
      '/visits',
      { branch_id: branches.B1, items: [{ service_id: services.HAIRCUT }] },
      randomUUID(),
    );
    // Task 5.1 names 422 `not_assigned_to_branch`; Ko Min reads B3 only, and the scope check of START comes
    // first, so the answer is 403 `out_of_scope` (a departure noted in the PR body). Either way nothing is sent.
    expect([refused.status, refused.body.code]).toStrictEqual([403, ErrorCode.OUT_OF_SCOPE]);
    const open = await api.start(AUNG, [services.HAIRCUT]);
    await until(() => namesOf(laptop).at(-1) === 'visit.started');
    const mid = counts();
    const tooMuch = await api.post(
      AUNG,
      `/sales/${(await api.get(AUNG, `/visits/${open.id}`)).body.sale.id as string}/payments`,
      { payment_method_id: cash, amount: 99_999 },
      randomUUID(),
    );
    expect(tooMuch.status).toBe(422);
    await s.app.get(BackgroundTasks).drain();
    await settle();
    expect(counts()).toStrictEqual(mid);
    expect(mid[3]).toBe(before[3]);
    expect(htet.seen).toStrictEqual([]);
  });
});
