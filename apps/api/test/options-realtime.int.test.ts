import { branchRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { ServiceOptions } from '../src/modules/catalog/index.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { resetHairColour, setOf } from './helpers/options.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-option-services task 2.10 — the catalogue event of P2.OPT.02 (Part 2 §13 · API-RT-01 · API-RT-02 ·
// API-RT-03 · design D4 step 8): a changed write collects `catalogue.changed { entity: 'options', id: <the
// service> }` once, to the `branch:<id>` room of every branch (options are company-wide) and with no
// `branch_id`; a body equal to the stored one, a refused body and a forbidden caller raise nothing.
const { services, branches } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const ADMIN = 'E001'; // U Kyaw Zin — Admin, company scope
const HNIN = 'E002'; // Ma Hnin — Manager B3: reads only

let t: SeededApp;
let publisher: InMemoryRealtimePublisher;
const cookies: Record<string, string> = {};
const events: DomainEvent[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  for (const who of [ADMIN, HNIN] as const) cookies[who] = (await t.signIn(who)).cookie;
  const bound = t.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  publisher = bound;
  t.app.get(DomainEvents).on('catalogue.changed', (event) => {
    events.push(event);
  });
});
afterAll(() => t.close());
afterEach(async () => {
  events.length = 0;
  publisher.clear();
  vi.restoreAllMocks();
  await resetHairColour(t.prisma);
});

const put = (who: string, body: object) =>
  t.http
    .put(`/api/v1/services/${services.HAIR_COLOUR}/options`)
    .set('Cookie', cookies[who] ?? '')
    .send(body);
const stored = async () =>
  setOf(await t.app.get(ServiceOptions).view(t.prisma, services.HAIR_COLOUR));
const quiet = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('The options event (task 2.10 · Part 2 §13 · API-RT-01 – 03)', () => {
  it('Scenario: U Kyaw Zin adds Red to Hair colour — one event to every branch room, entity options, no branch_id', async () => {
    const allBranches = (await t.prisma.branches.findMany({ select: { id: true } })).map(
      (row) => row.id,
    );
    expect(allBranches).toEqual(expect.arrayContaining([branches.B1, branches.B2, branches.B3]));
    const body = await stored();
    body.groups[0]!.values.push({ name_mm: 'အနီ', name_en: 'Red' });
    expect((await put(ADMIN, body)).status).toBe(200);

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]?.payload).toStrictEqual({ entity: 'options', id: services.HAIR_COLOUR });
    expect([...(events[0]?.rooms ?? [])].sort()).toStrictEqual(allBranches.map(branchRoom).sort());

    await vi.waitFor(() => expect(publisher.messages).toHaveLength(1));
    const [message] = publisher.messages;
    expect([...(message?.rooms ?? [])].sort()).toStrictEqual(allBranches.map(branchRoom).sort());
    expect(message?.envelope).toMatchObject({
      event: 'catalogue.changed',
      entity_type: null,
      entity_id: null,
      data: { entity: 'options', id: services.HAIR_COLOUR },
    });
    expect(message?.envelope.branch_id ?? null).toBeNull();
    expect(message?.envelope.data).not.toHaveProperty('branch_id');
  });

  it('Scenario: The same body again changes nothing — no event', async () => {
    const body = await stored();
    body.groups[0]!.values.push({ name_mm: 'အနီ', name_en: 'Red' });
    expect((await put(ADMIN, body)).status).toBe(200);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    const again = await stored();
    expect((await put(ADMIN, again)).status).toBe(200);
    await quiet();
    expect(events).toHaveLength(1);
    expect(publisher.messages).toHaveLength(1);
  });

  it('Scenario: A refused write raises nothing — a manager of one branch, a body that is invalid', async () => {
    const body = await stored();
    body.groups[0]!.values.push({ name_mm: 'အနီ', name_en: 'Red' });
    expect((await put(HNIN, body)).status).toBe(403);
    const empty = await stored();
    empty.groups[1] = { ...empty.groups[1]!, values: [] };
    expect((await put(ADMIN, empty)).status).toBe(400);
    await quiet();
    expect(events).toHaveLength(0);
    expect(publisher.messages).toHaveLength(0);
  });
});
