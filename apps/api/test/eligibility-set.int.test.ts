import {
  ELIGIBILITY_SET_MAX_ITEMS,
  branchRoom,
  eligibilitySetResponseSchema,
  firstMoneyMember,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DomainEvents, type DomainEvent } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { Eligibility } from '../src/modules/catalog/index.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import {
  B3,
  EMP,
  HAIRCUT,
  HAIR_WASH,
  SHAVE,
  type EligibilityTools,
  eligibilityTools,
  item,
  mmt,
} from './helpers/eligibility.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-service-eligibility tasks 3.7, 3.8, 3.10, 3.11 and 3.12 — spec "The bulk set changes only the cells
// it lists", "A tick opens a row from the date or updates the row that starts on it", "An un-tick makes
// the employee not eligible from the date on", "A tick needs an employee assigned to the branch and a
// service sold there", "An unchanged item is a no-op …" and "Every changing set leaves one audit row"
// (P2.ELG.02 · P2-RULE-04 / 06 / 12 · owner EL1 · D-DB-06 v1.3 · API-AUD-01). Monday 05/Oct/2026 at B3,
// 11:00 AM unless a test moves the clock; Ma Hnin (E002) sets.
let s: SeededApp;
let t: EligibilityTools;
const events: DomainEvent[] = [];

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
  t = eligibilityTools(s);
  s.app.get(DomainEvents).on('eligibility.changed', (event) => {
    events.push(event);
  });
});
afterAll(() => s.close());
beforeEach(async () => {
  events.length = 0;
  s.clock?.set(mmt('2026-10-05T11:00:00'));
  await t.reset();
  await t.setSold(B3, HAIR_WASH, true);
});

const body = (items: object[], effective_from = '2026-10-05') => ({ effective_from, items });
const set = (items: object[], effective_from?: string) =>
  t.set('E002', B3, body(items, effective_from));
/** The audit row the request just written: the application clock is frozen, so `occurred_at` cannot order them. */
const latestAudit = async (known: ReadonlySet<string>) => {
  const rows = await s.prisma.audit_events.findMany({ where: { action: 'eligibility.set' } });
  const fresh = rows.filter((row) => !known.has(row.id));
  expect(fresh).toHaveLength(1);
  const [row] = fresh;
  if (row === undefined) throw new Error('no new eligibility.set audit row');
  return row;
};
const auditIds = async () =>
  new Set(
    (await s.prisma.audit_events.findMany({ where: { action: 'eligibility.set' } })).map(
      (row) => row.id,
    ),
  );
const delivered = async () => {
  await s.app.get(BackgroundTasks).drain();
  return events.splice(0);
};
const cellsOf = (res: { body: { cells: { employee_id: string }[] } }, employee: string) =>
  res.body.cells.filter((cell) => cell.employee_id === employee);

describe('the checks of a tick (tasks 3.7 · P2-RULE-06 · readings 2 and 3)', () => {
  it('Scenario: A barber of another branch — Ko Htet (B1) at B3', async () => {
    const res = await set([item(EMP.E006, HAIRCUT)]);
    expect([res.status, res.body.code]).toStrictEqual([422, 'not_assigned_to_branch']);
    expect(res.body.errors).toStrictEqual([
      { field: 'items[0].employee_id', code: 'not_assigned_to_branch' },
    ]);
  });

  it('Scenario: An assignment that ended — Ko Naing (B3 until 30/Sep)', async () => {
    const res = await set([item(EMP.E009, HAIRCUT)]);
    expect([res.status, res.body.code]).toStrictEqual([422, 'not_assigned_to_branch']);
  });

  it('Scenario: One bad item stops the whole request — Ma Thida has no Haircut row', async () => {
    const before = { rows: await t.rowCount(), audits: await t.auditCount() };
    const res = await set([item(EMP.E008, HAIRCUT), item(EMP.E006, HAIRCUT)]);
    expect([res.status, res.body.code]).toStrictEqual([422, 'not_assigned_to_branch']);
    expect(res.body.errors).toStrictEqual([
      { field: 'items[1].employee_id', code: 'not_assigned_to_branch' },
    ]);
    expect(await t.pair(EMP.E008, HAIRCUT)).toStrictEqual([]);
    expect({ rows: await t.rowCount(), audits: await t.auditCount() }).toStrictEqual(before);
    expect(await delivered()).toStrictEqual([]);
  });

  it('Scenario: A service switched off at the branch — 422 not_sold_here on the service', async () => {
    await t.setSold(B3, HAIR_WASH, false);
    const res = await set([item(EMP.E008, HAIR_WASH)]);
    expect([res.status, res.body.code]).toStrictEqual([422, 'not_sold_here']);
    expect(res.body.errors).toStrictEqual([
      { field: 'items[0].service_id', code: 'not_sold_here' },
    ]);
  });

  it('names every failing item and takes `code` from the first one (reading 3)', async () => {
    await t.setSold(B3, HAIR_WASH, false);
    const res = await set([
      item(EMP.E008, HAIR_WASH),
      item(EMP.E006, HAIRCUT),
      item(EMP.E008, SHAVE),
    ]);
    expect(res.body.code).toBe('not_sold_here');
    expect(res.body.errors).toStrictEqual([
      { field: 'items[0].service_id', code: 'not_sold_here' },
      { field: 'items[1].employee_id', code: 'not_assigned_to_branch' },
    ]);
    expect(await t.pair(EMP.E008, SHAVE)).toStrictEqual([]);
  });

  it('an un-tick needs neither the assignment nor the sale (reading 2) and is a no-op there', async () => {
    await t.setSold(B3, HAIR_WASH, false);
    const res = await set([item(EMP.E006, HAIRCUT, false), item(EMP.E008, HAIR_WASH, false)]);
    expect(res.status).toBe(200);
  });

  it('an unknown employee or service is refused like a barber of another branch', async () => {
    const unknown = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
    expect((await set([item(unknown, HAIRCUT)])).body.code).toBe('not_assigned_to_branch');
    expect((await set([item(EMP.E008, unknown)])).body.code).toBe('not_sold_here');
  });

  it('a set of more than the bound is 400 validation on items and writes nothing (CG-API-03)', async () => {
    const rows = await t.rowCount();
    const many = Array.from({ length: ELIGIBILITY_SET_MAX_ITEMS + 1 }, () =>
      item(EMP.E008, HAIRCUT),
    );
    const res = await set(many);
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    expect(res.body.errors).toMatchObject([{ field: 'items', code: 'too_big' }]);
    expect(await t.rowCount()).toBe(rows);
  });

  it('Scenario: No items — 400 validation, and a schema error comes before a 422', async () => {
    const empty = await set([]);
    expect([empty.status, empty.body.code]).toStrictEqual([400, 'validation']);
    const mixed = await t.set('E002', B3, {
      effective_from: '2026-10-04',
      items: [{ employee_id: EMP.E008, service_id: HAIRCUT }],
    });
    expect([mixed.status, mixed.body.code]).toStrictEqual([400, 'validation']);
    expect(await t.pair(EMP.E008, HAIRCUT)).toStrictEqual([]);
  });
});

describe('the writes of a set (task 3.8 · P2-RULE-04 · owner EL1)', () => {
  it("Scenario: A new barber's first services — Ma Thida, 8 cells, the other six rows untouched", async () => {
    const untouched = [...(await t.pair(EMP.E004, HAIRCUT)), ...(await t.pair(EMP.E005, SHAVE))];
    const res = await set([item(EMP.E008, HAIRCUT), item(EMP.E008, SHAVE)]);
    expect(res.status).toBe(200);
    expect(eligibilitySetResponseSchema.parse(res.body)).toBeDefined();
    expect(res.body).toMatchObject({ as_of: '2026-10-05', warnings: [] });
    expect(res.body.cells).toHaveLength(8);
    for (const service of [HAIRCUT, SHAVE]) {
      expect(await t.pair(EMP.E008, service)).toMatchObject([
        {
          effective_from: '2026-10-05',
          effective_to: null,
          home_allowed: false,
          archived_at: null,
        },
      ]);
    }
    expect([
      ...(await t.pair(EMP.E004, HAIRCUT)),
      ...(await t.pair(EMP.E005, SHAVE)),
    ]).toStrictEqual(untouched);
  });

  it('Scenario: A whole column is three items — Hair wash for U Kyaw Zin, Ma Hnin and Ma Thida', async () => {
    const rows = await t.rowCount();
    const res = await set(
      [EMP.E001, EMP.E002, EMP.E008].map((employee) => item(employee, HAIR_WASH)),
    );
    expect(res.status).toBe(200);
    expect(await t.rowCount()).toBe(rows + 3);
    expect(res.body.cells).toHaveLength(9);
  });

  it('Scenario: Home allowed from today — the row ends on 04/Oct, a new row opens with Home on', async () => {
    const [old] = await t.pair(EMP.E004, HAIRCUT);
    const res = await set([item(EMP.E004, HAIRCUT, true, true)]);
    expect(res.status).toBe(200);
    expect(await t.pair(EMP.E004, HAIRCUT)).toMatchObject([
      {
        id: old?.id,
        effective_from: '2026-09-01',
        effective_to: '2026-10-04',
        home_allowed: false,
      },
      { effective_from: '2026-10-05', effective_to: null, home_allowed: true },
    ]);
    const cell = cellsOf(res, EMP.E004).find((entry: object) => 'service_id' in entry);
    expect(cell).toBeDefined();
  });

  it('Scenario: A second change on the same day updates the row — the same id, one Haircut row', async () => {
    await set([item(EMP.E008, HAIRCUT)]);
    const [first] = await t.pair(EMP.E008, HAIRCUT);
    s.clock?.set(mmt('2026-10-05T14:00:00'));
    expect((await set([item(EMP.E008, HAIRCUT, true, true)])).status).toBe(200);
    const rows = await t.pair(EMP.E008, HAIRCUT);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first?.id, home_allowed: true, effective_to: null });
  });

  describe('with a scheduled row — A (01/Sep – 19/Oct, home off) and B (from 20/Oct, home on)', () => {
    let a: string;
    let b: string;
    beforeEach(async () => {
      const [row] = await t.pair(EMP.E004, HAIRCUT);
      a = row?.id ?? '';
      await s.prisma.employee_service_eligibilities.update({
        where: { id: a },
        data: { effective_to: new Date('2026-10-19T00:00:00Z') },
      });
      b = await t.seedRow({ employee: EMP.E004, service: HAIRCUT, from: '2026-10-20', home: true });
    });

    it('Scenario: A scheduled row bounds the new one — A ends 11/Oct, C runs 12 – 19/Oct, B unchanged', async () => {
      const bBefore = (await t.pair(EMP.E004, HAIRCUT)).find((row) => row.id === b);
      const res = await set([item(EMP.E004, HAIRCUT, true, true)], '2026-10-12');
      expect(res.status).toBe(200);
      const rows = await t.pair(EMP.E004, HAIRCUT);
      expect(
        rows.map((row) => [row.effective_from, row.effective_to, row.home_allowed]),
      ).toStrictEqual([
        ['2026-09-01', '2026-10-11', false],
        ['2026-10-12', '2026-10-19', true],
        ['2026-10-20', null, true],
      ]);
      expect(rows.find((row) => row.id === b)).toStrictEqual(bBefore);
    });

    it('Scenario: Later rows are archived — A ends 11/Oct, B is archived, no cell on 25/Oct', async () => {
      const res = await set([item(EMP.E004, HAIRCUT, false)], '2026-10-12');
      expect(res.status).toBe(200);
      const rows = await t.pair(EMP.E004, HAIRCUT);
      expect(rows.find((row) => row.id === a)?.effective_to).toBe('2026-10-11');
      expect(rows.find((row) => row.id === b)?.archived_at).not.toBeNull();
      const later = await t.matrix(
        'E002',
        B3,
        `?as_of=2026-10-25&employee_id=${EMP.E004}&service_id=${HAIRCUT}`,
      );
      expect(later.body.cells).toStrictEqual([]);
    });
  });

  it('Scenario: Home not sent — a new row has Home off, and a ticked cell keeps its Home', async () => {
    await set([item(EMP.E004, HAIRCUT, true, true)]);
    const res = await set([item(EMP.E008, SHAVE), item(EMP.E004, HAIRCUT)]);
    expect(res.status).toBe(200);
    expect((await t.pair(EMP.E008, SHAVE))[0]?.home_allowed).toBe(false);
    const rows = await t.pair(EMP.E004, HAIRCUT);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.home_allowed).toBe(true);
  });

  it('Scenario: Un-tick from today — Ko Min × Shave ends 04/Oct; the 05/Oct matrix has no cell, the 04/Oct one has it', async () => {
    s.clock?.set(mmt('2026-10-05T15:00:00'));
    const res = await set([item(EMP.E005, SHAVE, false)]);
    expect(res.status).toBe(200);
    expect((await t.pair(EMP.E005, SHAVE))[0]).toMatchObject({ effective_to: '2026-10-04' });
    const has = async (date: string) =>
      (await t.matrix('E002', B3, `?as_of=${date}&employee_id=${EMP.E005}&service_id=${SHAVE}`))
        .body.cells.length;
    expect(await has('2026-10-05')).toBe(0);
    expect(await has('2026-10-04')).toBe(1);
  });

  it('Scenario: Same-day un-tick — the row is archived at the request time, kept, not deleted', async () => {
    await set([item(EMP.E008, HAIRCUT)]);
    s.clock?.set(mmt('2026-10-05T15:00:00'));
    const res = await set([item(EMP.E008, HAIRCUT, false)]);
    expect(res.status).toBe(200);
    const [row] = await t.pair(EMP.E008, HAIRCUT);
    expect(row).toMatchObject({ effective_from: '2026-10-05', effective_to: null });
    expect(row?.archived_at?.toISOString()).toBe(mmt('2026-10-05T15:00:00').toISOString());
    expect(cellsOf(res, EMP.E008)).toStrictEqual([]);
  });

  it('Scenario: A scheduled un-tick — Ko Min × Hair wash ends 19/Oct', async () => {
    expect((await set([item(EMP.E005, HAIR_WASH, false)], '2026-10-20')).status).toBe(200);
    expect((await t.pair(EMP.E005, HAIR_WASH))[0]?.effective_to).toBe('2026-10-19');
    const has = async (date: string) =>
      (await t.matrix('E002', B3, `?as_of=${date}&employee_id=${EMP.E005}&service_id=${HAIR_WASH}`))
        .body.cells.length;
    expect(await has('2026-10-19')).toBe(1);
    expect(await has('2026-10-20')).toBe(0);
  });

  it('applies the same key twice in order, and writes updates before the insert (one open row)', async () => {
    const res = await set([
      item(EMP.E004, HAIRCUT, true, true),
      item(EMP.E004, HAIRCUT, true, false),
    ]);
    expect(res.status).toBe(200);
    const rows = await t.pair(EMP.E004, HAIRCUT);
    expect(
      rows.map((row) => [row.effective_from, row.effective_to, row.home_allowed]),
    ).toStrictEqual([
      ['2026-09-01', '2026-10-04', false],
      ['2026-10-05', null, false],
    ]);
  });
});

describe('an unchanged item is a no-op (task 3.10 · reading 12 · P2-RULE-12 · API-AUD-01)', () => {
  it('Scenario: Ticking a ticked cell — the row keeps its id, dates and updated_at; no audit row', async () => {
    const before = await t.pair(EMP.E004, HAIRCUT);
    const audits = await t.auditCount();
    const res = await set([item(EMP.E004, HAIRCUT)]);
    expect(res.status).toBe(200);
    expect(await t.pair(EMP.E004, HAIRCUT)).toStrictEqual(before);
    expect(await t.auditCount()).toBe(audits);
    expect(await delivered()).toStrictEqual([]);
  });

  it('Scenario: Un-ticking a cell that is not ticked — 200, nothing written', async () => {
    const rows = await t.rowCount();
    const audits = await t.auditCount();
    expect((await set([item(EMP.E008, SHAVE, false)])).status).toBe(200);
    expect(await t.rowCount()).toBe(rows);
    expect(await t.auditCount()).toBe(audits);
  });

  it('Scenario: The same request twice — both 200 with 8 cells, 2 rows, exactly one audit row', async () => {
    const audits = await t.auditCount();
    const items = [item(EMP.E008, HAIRCUT), item(EMP.E008, SHAVE)];
    const first = await set(items);
    s.clock?.set(mmt('2026-10-05T11:01:00'));
    const second = await set(items);
    expect([first.status, second.status]).toStrictEqual([200, 200]);
    expect(second.body.cells).toStrictEqual(first.body.cells);
    expect(second.body.cells).toHaveLength(8);
    expect((await t.pair(EMP.E008, HAIRCUT)).length + (await t.pair(EMP.E008, SHAVE)).length).toBe(
      2,
    );
    expect((await t.auditCount()) - audits).toBe(1);
    expect(await delivered()).toHaveLength(1);
  });
});

describe('the audit row and the event (task 3.10 · P2-RULE-12 · Part 2 §13)', () => {
  it("Scenario: The audit row of Ma Thida's first services", async () => {
    const known = await auditIds();
    await set([item(EMP.E008, HAIRCUT), item(EMP.E008, SHAVE)]);
    const row = await latestAudit(known);
    expect(row).toMatchObject({
      source: 1,
      branch_id: B3,
      actor_user_id: FIXTURE_IDS.users.E002,
      entity_type: 'branches',
      entity_id: B3,
    });
    const pairs = (service: string, eligible: boolean) => ({
      employee_id: EMP.E008,
      service_id: service,
      eligible,
      home_allowed: false,
    });
    expect(row.after_data).toStrictEqual({
      effective_from: '2026-10-05',
      items: [pairs(HAIRCUT, true), pairs(SHAVE, true)],
    });
    expect(row.before_data).toStrictEqual({
      effective_from: '2026-10-05',
      items: [pairs(HAIRCUT, false), pairs(SHAVE, false)],
    });
  });

  it('records only the changed pairs of a mixed request, with the home flag before and after', async () => {
    const known = await auditIds();
    await set([item(EMP.E004, HAIRCUT), item(EMP.E005, SHAVE, true, true)]);
    const row = await latestAudit(known);
    expect(row.before_data).toStrictEqual({
      effective_from: '2026-10-05',
      items: [{ employee_id: EMP.E005, service_id: SHAVE, eligible: true, home_allowed: false }],
    });
    expect(row.after_data).toStrictEqual({
      effective_from: '2026-10-05',
      items: [{ employee_id: EMP.E005, service_id: SHAVE, eligible: true, home_allowed: true }],
    });
  });

  it('Scenario: A refused request — no audit row, no event', async () => {
    const audits = await t.auditCount();
    await delivered();
    expect((await set([item(EMP.E006, HAIRCUT)])).status).toBe(422);
    expect((await set([item(EMP.E008, HAIRCUT)], '2026-10-04')).status).toBe(422);
    expect(await t.auditCount()).toBe(audits);
    expect(await delivered()).toStrictEqual([]);
  });

  it('collects eligibility.changed { branch_id, employee_ids } once after the commit, ids only', async () => {
    await delivered();
    await set([item(EMP.E008, HAIRCUT), item(EMP.E008, SHAVE), item(EMP.E004, SHAVE, true, true)]);
    expect(await delivered()).toStrictEqual([
      {
        name: 'eligibility.changed',
        payload: { branch_id: B3, employee_ids: [EMP.E008, EMP.E004] },
        rooms: [branchRoom(B3)],
      },
    ]);
  });
});

// add-service-eligibility task 3.15 — spec "Eligibility changes are announced to the branch" (Part 2 §13 ·
// API-RT-02 / 03 · design D3 step 6): the collected event reaches the publisher through the bridge, to
// `branch:<B3>` only, with the ids as its whole data.
describe('eligibility.changed reaches the branch room (task 3.15 · API-RT-02)', () => {
  const publisher = () => {
    const bound = s.app.get(RealtimePublisher);
    if (!(bound instanceof InMemoryRealtimePublisher))
      throw new Error('expected the in-memory fake');
    return bound;
  };

  it("Scenario: Ma Thida's first services — one message to branch:B3 with her id and no other member", async () => {
    await delivered();
    publisher().clear();
    const res = await set([item(EMP.E008, HAIRCUT, true, true), item(EMP.E008, SHAVE)]);
    expect(res.status).toBe(200);
    await delivered();
    const sent = publisher().messages.filter((m) => m.envelope.event === 'eligibility.changed');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.rooms).toStrictEqual([branchRoom(B3)]);
    expect(sent[0]?.envelope).toMatchObject({
      event: 'eligibility.changed',
      branch_id: B3,
      entity_type: null,
      entity_id: null,
      actor_user_id: null,
      data: { employee_ids: [EMP.E008] },
    });
    expect(Object.keys(sent[0]?.envelope.data ?? {})).toStrictEqual(['employee_ids']);
    expect(firstMoneyMember(sent[0]?.envelope.data ?? {})).toBeUndefined();
  });

  it('Scenario: A request of no-ops — nothing is published', async () => {
    await set([item(EMP.E008, HAIRCUT)]);
    await delivered();
    publisher().clear();
    const again = await set([item(EMP.E008, HAIRCUT)]);
    expect(again.status).toBe(200);
    await delivered();
    expect(publisher().published()).toStrictEqual([]);
  });

  it('a refused request publishes nothing', async () => {
    await delivered();
    publisher().clear();
    expect((await set([item(EMP.E006, HAIRCUT)])).status).toBe(422);
    await delivered();
    expect(publisher().published()).toStrictEqual([]);
  });
});

describe('two parallel sets of one cell (task 3.11 · design D4)', () => {
  it('both answer 200 and leave exactly one open row', async () => {
    const send = (who: 'E001' | 'E002') => t.set(who, B3, body([item(EMP.E008, HAIRCUT)]));
    const [first, second] = await Promise.all([send('E002'), send('E001')]);
    expect([first.status, second.status]).toStrictEqual([200, 200]);
    const rows = (await t.pair(EMP.E008, HAIRCUT)).filter(
      (row) => row.effective_to === null && row.archived_at === null,
    );
    expect(rows).toHaveLength(1);
  });
});

describe('one definition of eligible (task 3.12 · P2-RULE-06 · P4-RULE-04)', () => {
  const eligible = (employee: string, service: string, date: string) =>
    s.app.get(Eligibility).isEligible(s.prisma, {
      employee_id: employee,
      branch_id: B3,
      service_id: service,
      date,
    });

  it('after the un-tick of Ko Min × Shave, isEligible and the walk-in warning agree with the matrix', async () => {
    s.clock?.set(mmt('2026-10-05T15:00:00'));
    expect((await set([item(EMP.E005, SHAVE, false)])).status).toBe(200);
    expect(await eligible(EMP.E005, SHAVE, '2026-10-05')).toBe(false);
    expect(await eligible(EMP.E005, SHAVE, '2026-10-04')).toBe(true);
    s.clock?.set(mmt('2026-10-05T16:00:00'));
    const visit = await t.api.start('E005', []);
    const line = await t.api.post('E005', `/sales/${visit.sale.id}/items`, {
      line_type: 1,
      service_id: SHAVE,
    });
    expect(line.status).toBe(200);
    expect(line.body.warnings).toStrictEqual([
      { code: 'not_eligible', params: { service_id: SHAVE } },
    ]);
    expect(line.body.items[0].unit_price_amount).toBe(3_000);
  });

  it('after the same-day un-tick of Ma Thida × Haircut, an archived row does not count', async () => {
    await set([item(EMP.E008, HAIRCUT)]);
    expect(await eligible(EMP.E008, HAIRCUT, '2026-10-05')).toBe(true);
    s.clock?.set(mmt('2026-10-05T15:00:00'));
    await set([item(EMP.E008, HAIRCUT, false)]);
    expect(await eligible(EMP.E008, HAIRCUT, '2026-10-05')).toBe(false);
  });
});
