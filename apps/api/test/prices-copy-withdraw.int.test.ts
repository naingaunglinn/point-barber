import { randomUUID } from 'node:crypto';

import { ErrorCode, type Mmk, branchRoom, businessDateOf, moneyToWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { addPrice, priceBaseline } from './helpers/prices.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-service-prices tasks 3.1 (the copy and withdraw guards), 5.2 and 5.5 — services-pricing spec "Copy from
// branch writes the source's current grid into the target from a date", "Withdraw removes a scheduled grid
// before it takes effect" and the guard scenarios of "Price management needs the three price codes"
// (P2.PRC.04 / 05 · P2-RULE-04 · owner SP1 – SP3 · API-PERM-02 / 03). Monday 05/Oct/2026 10:00 AM MMT; Haircut
// is 6,000 at B1, 7,000 at B2 and 8,000 at B3, Ko Aung's own price at B3 is 10,000, all from 2026-09-01.
const { branches, services, hairColour, employees } = FIXTURE_IDS;
const ADMIN = 'E001';
const HNIN = 'E002';
const AUNG = 'E004';
const [KO_AUNG, KO_MIN, KO_HTET] = [employees.E004, employees.E005, employees.E006];
const TODAY = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let restore: () => Promise<void>;
let publisher: InMemoryRealtimePublisher;

beforeAll(async () => {
  s = await seededApp(TODAY);
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
  restore = await priceBaseline(prisma);
  const bound = s.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  publisher = bound;
});
afterAll(() => s.close());
afterEach(async () => {
  s.clock?.set(TODAY);
  publisher.clear();
  await restore();
});

const send = async (
  who: 'E001' | 'E002',
  path: string,
  body: object,
  service: string = services.HAIRCUT,
) =>
  s.http
    .post(`/api/v1/services/${service}/prices/${path}`)
    .set('Cookie', await api.cookie(who))
    .send(body);
const copy = (
  who: 'E001' | 'E002',
  from: string,
  to: string,
  over: object = {},
  service?: string,
) =>
  send(
    who,
    'copy',
    {
      from_branch_id: from,
      to_branch_id: to,
      location_type: 1,
      effective_from: '2026-10-06',
      ...over,
    },
    service,
  );
const withdraw = (who: 'E001' | 'E002', over: object = {}, service?: string) =>
  send(
    who,
    'withdraw',
    { branch_id: branches.B3, location_type: 1, effective_from: '2026-10-06', ...over },
    service,
  );
const putPrices = async (cells: object[], over: object = {}) =>
  s.http
    .put(`/api/v1/services/${services.HAIRCUT}/prices`)
    .set('Cookie', await api.cookie(ADMIN))
    .send({
      branch_id: branches.B3,
      location_type: 1,
      effective_from: '2026-10-06',
      cells,
      ...over,
    });

/** The non-archived rows of a service at a branch as `[who, location, amount, from, to]`, in date order. */
async function rowsOf(service = services.HAIRCUT, branch = branches.B3) {
  const rows = await prisma.service_prices.findMany({
    where: { service_id: service, branch_id: branch, archived_at: null },
    orderBy: [{ effective_from: 'asc' }, { employee_id: { sort: 'asc', nulls: 'first' } }],
  });
  const day = (value: Date | null) => (value === null ? null : businessDateOf(value));
  return rows.map((row) => [
    row.employee_id === null
      ? (row.service_variant_id ?? 'branch')
      : row.employee_id === KO_AUNG
        ? 'aung'
        : 'other',
    row.location_type,
    moneyToWire(row.price_amount as Mmk),
    day(row.effective_from),
    day(row.effective_to),
  ]);
}
const audits = (action: string) => prisma.audit_events.count({ where: { action } });
const state = async (service = services.HAIRCUT, branch = branches.B3) =>
  JSON.stringify([
    await rowsOf(service, branch),
    await audits('price.copy'),
    await audits('price.withdraw'),
  ]);
const quote = async (employee: string, date: string, location = 1, branch = branches.B3) =>
  (
    await api.post(AUNG, '/prices/quote', {
      branch_id: branch,
      location_type: location,
      date,
      employee_id: employee,
      items: [{ service_id: services.HAIRCUT }],
    })
  ).body.items[0];

/** Ticks a code of the Manager role (Ma Hnin, B3); the returned function unticks it. */
async function tick(code: string): Promise<() => Promise<void>> {
  const link = await prisma.role_permissions.create({
    data: {
      id: randomUUID(),
      role_id: (await prisma.roles.findFirstOrThrow({ where: { name_en: 'Manager' } })).id,
      permission_id: (await prisma.permissions.findFirstOrThrow({ where: { code } })).id,
    },
  });
  // hard-delete: CG-TEST-09 — untick the code the test ticked
  return async () => void (await prisma.role_permissions.delete({ where: { id: link.id } }));
}

describe('the guards of P2.PRC.04 / 05 (task 3.1 · API-PERM-02 · API-PERM-03)', () => {
  it('Scenario: Withdrawing needs price.delete — Ma Hnin, holding price.update, gets 403 price.delete', async () => {
    await putPrices([{ price_amount: 9000 }]);
    const untick = await tick('price.update');
    try {
      const before = await state();
      const res = await withdraw(HNIN);
      expect([res.status, res.body.code, res.body.context]).toStrictEqual([
        403,
        ErrorCode.FORBIDDEN,
        { required: 'price.delete' },
      ]);
      expect(await state()).toBe(before);
    } finally {
      await untick();
    }
  });

  it('Scenario: The source branch must be covered too — Ma Hnin copies B1 → B3 and gets 403 price.update', async () => {
    const untick = await tick('price.update');
    try {
      const before = await state();
      const res = await copy(HNIN, branches.B1, branches.B3);
      expect([res.status, res.body.code, res.body.context]).toStrictEqual([
        403,
        ErrorCode.FORBIDDEN,
        { required: 'price.update' },
      ]);
      expect(await state()).toBe(before);
    } finally {
      await untick();
    }
  });

  it('a manager without price.update gets 403 price.update on a copy inside her own branch', async () => {
    const res = await copy(HNIN, branches.B3, branches.B3);
    expect([res.status, res.body.context]).toStrictEqual([403, { required: 'price.update' }]);
  });

  it('a copy that names no second branch is a 400, not a guess', async () => {
    const res = await send(ADMIN, 'copy', { from_branch_id: branches.B2, location_type: 1 });
    expect(res.status).toBe(400);
  });

  it('a copy and a withdraw of an unknown service are 404', async () => {
    const unknown = randomUUID();
    expect((await copy(ADMIN, branches.B2, branches.B3, {}, unknown)).status).toBe(404);
    expect((await withdraw(ADMIN, {}, unknown)).status).toBe(404);
  });
});

describe('P2.PRC.04 — copy from branch (task 5.2 · owner SP1 – SP3)', () => {
  it('Scenario: Copy B2 into B3 — 7,000 from 2026-10-06, the 8,000 and Ko Aung rows end 2026-10-05, Ko Aung quotes 7,000 (source 1)', async () => {
    const res = await copy(ADMIN, branches.B2, branches.B3);
    expect([res.status, res.body.warnings]).toStrictEqual([200, []]);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', '2026-10-05'],
      ['branch', 1, 7000, '2026-10-06', null],
    ]);
    // The answer is the grid as of today with the copied grid scheduled beside it.
    expect([
      res.body.branch_id,
      res.body.as_of,
      res.body.scheduled[0].effective_from,
    ]).toStrictEqual([branches.B3, '2026-10-05', '2026-10-06']);
    const item = await quote(KO_AUNG, '2026-10-06');
    expect([item.unit_price_amount, item.price_source]).toStrictEqual([7000, 1]);
    expect((await quote(KO_AUNG, '2026-10-05')).unit_price_amount).toBe(10000);
  });

  it('Scenario: A source barber who is not at the target — Ko Htet’s 7,000 is skipped and listed', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      branch_id: branches.B1,
      employee_id: KO_HTET,
      amount: 7000n,
      from: '2026-10-01',
    });
    const res = await copy(ADMIN, branches.B1, branches.B3);
    expect([res.status, res.body.warnings]).toStrictEqual([
      200,
      [{ code: ErrorCode.NOT_ASSIGNED_TO_BRANCH, items: [{ employee_id: KO_HTET }] }],
    ]);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', '2026-10-05'],
      ['branch', 1, 6000, '2026-10-06', null],
    ]);
  });

  it('a barber of the source who is assigned at the target keeps the own price, with its duration', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      branch_id: branches.B2,
      employee_id: KO_MIN,
      amount: 9500n,
      duration_minutes: 40,
      from: '2026-09-01',
    });
    const res = await copy(ADMIN, branches.B2, branches.B3);
    expect(res.status).toBe(200);
    const row = await prisma.service_prices.findFirstOrThrow({
      where: { branch_id: branches.B3, employee_id: KO_MIN, archived_at: null },
    });
    expect([moneyToWire(row.price_amount as Mmk), row.duration_minutes]).toStrictEqual([9500, 40]);
  });

  describe('Hair colour (option cells)', () => {
    const { variants } = hairColour;
    /** Hair colour sold at `branch` with no price; the returned function removes what it made. */
    async function soldAt(branch: string): Promise<() => Promise<void>> {
      const id = randomUUID();
      await prisma.branch_services.create({
        data: {
          id,
          branch_id: branch,
          service_id: services.HAIR_COLOUR,
          duration_minutes: 90,
          status: 1,
        },
      });
      return async () => {
        // hard-delete: CG-TEST-09 — remove the prices the copy wrote at the branch, then its sale row
        await prisma.service_prices.deleteMany({
          where: { branch_id: branch, service_id: services.HAIR_COLOUR },
        });
        // hard-delete: CG-TEST-09 — remove the branch_services row the test created
        await prisma.branch_services.delete({ where: { id } });
      };
    }

    it('Scenario: A whole option grid into an empty branch — three cells copied, the two Brown cells listed', async () => {
      // The value Brown was archived today: its variants are archived and their B3 rows end on 2026-10-05.
      const brown = [variants.BROWN_SHORT, variants.BROWN_MEDIUM];
      await prisma.service_variants.updateMany({
        where: { id: { in: brown } },
        data: { archived_at: new Date() },
      });
      await prisma.service_prices.updateMany({
        where: { branch_id: branches.B3, service_variant_id: { in: brown } },
        data: { effective_to: new Date('2026-10-05T00:00:00Z') },
      });
      const remove = await soldAt(branches.B1);
      try {
        const res = await copy(ADMIN, branches.B3, branches.B1, {}, services.HAIR_COLOUR);
        expect(res.status).toBe(200);
        expect(res.body.warnings).toStrictEqual([
          {
            code: ErrorCode.NOT_SOLD_HERE,
            items: [
              { service_variant_id: variants.BROWN_SHORT },
              { service_variant_id: variants.BROWN_MEDIUM },
            ],
          },
        ]);
        const copied = (await rowsOf(services.HAIR_COLOUR, branches.B1)).map(
          ([cell, , amount, from]) => [cell, amount, from],
        );
        const byCell = (a: unknown[], b: unknown[]) => String(a[0]).localeCompare(String(b[0]));
        expect(copied.sort(byCell)).toStrictEqual(
          [
            [variants.BLACK_SHORT, 25000, '2026-10-06'],
            [variants.BLACK_MEDIUM, 30000, '2026-10-06'],
            [variants.BLACK_LONG, 35000, '2026-10-06'],
          ].sort(byCell),
        );
      } finally {
        await remove();
        await prisma.service_variants.updateMany({
          where: { id: { in: brown } },
          data: { archived_at: null },
        });
      }
    });

    it('Scenario: A source without a shop price — Hair colour B2 → B3 is 422 not_sold_here and B3 is unchanged', async () => {
      const remove = await soldAt(branches.B2);
      try {
        const before = await state(services.HAIR_COLOUR);
        const res = await copy(ADMIN, branches.B2, branches.B3, {}, services.HAIR_COLOUR);
        expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_SOLD_HERE]);
        expect(await state(services.HAIR_COLOUR)).toBe(before);
      } finally {
        await remove();
      }
    });

    it('Scenario: A target that does not sell the service — Hair colour B3 → B2 is 422 not_sold_here', async () => {
      const before = await state(services.HAIR_COLOUR, branches.B2);
      const res = await copy(ADMIN, branches.B3, branches.B2, {}, services.HAIR_COLOUR);
      expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_SOLD_HERE]);
      expect(await state(services.HAIR_COLOUR, branches.B2)).toBe(before);
    });
  });

  it('Scenario: A home copy from a branch that uses shop prices — the 12,000 row ends, the home quote is 8,000 (source 4)', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      location_type: 2,
      amount: 12000n,
      from: '2026-10-01',
    });
    const res = await copy(ADMIN, branches.B2, branches.B3, { location_type: 2 });
    expect([res.status, res.body.warnings]).toStrictEqual([200, []]);
    expect((await rowsOf()).filter((row) => row[1] === 2)).toStrictEqual([
      ['branch', 2, 12000, '2026-10-01', '2026-10-05'],
    ]);
    const item = await quote(KO_MIN, '2026-10-06', 2);
    expect([item.unit_price_amount, item.price_source]).toStrictEqual([8000, 4]);
  });

  it('a home copy never carries the shop prices of the source as home prices', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      branch_id: branches.B2,
      location_type: 2,
      amount: 9000n,
      from: '2026-09-01',
    });
    expect((await copy(ADMIN, branches.B2, branches.B3, { location_type: 2 })).status).toBe(200);
    expect((await rowsOf()).filter((row) => row[1] === 2)).toStrictEqual([
      ['branch', 2, 9000, '2026-10-06', null],
    ]);
    expect((await rowsOf()).filter((row) => row[1] === 1)).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', null],
      ['aung', 1, 10000, '2026-09-01', null],
    ]);
  });

  it('a start date in the past is 422 effective_date_past and nothing is written', async () => {
    const before = await state();
    const res = await copy(ADMIN, branches.B2, branches.B3, { effective_from: '2026-10-04' });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.EFFECTIVE_DATE_PAST]);
    expect(await state()).toBe(before);
  });

  it('Scenario: Audit of a copy — one price.copy row, branch B3, changes.from_branch_id B2; a repeat adds none', async () => {
    const known = (await prisma.audit_events.findMany({ where: { action: 'price.copy' } })).map(
      (event) => event.id,
    );
    expect((await copy(ADMIN, branches.B2, branches.B3)).status).toBe(200);
    const created = await prisma.audit_events.findMany({
      where: { action: 'price.copy', id: { notIn: known } },
    });
    expect(created).toHaveLength(1);
    expect([created[0]?.entity_id, created[0]?.branch_id]).toStrictEqual([
      services.HAIRCUT,
      branches.B3,
    ]);
    expect(created[0]?.after_data).toMatchObject({
      from_branch_id: branches.B2,
      location_type: 1,
      effective_from: '2026-10-06',
    });
    const rows = await state();
    expect((await copy(ADMIN, branches.B2, branches.B3)).status).toBe(200);
    expect(await state()).toBe(rows);
  });
});

describe('P2.PRC.05 — withdraw (task 5.5 · D-DAT-05)', () => {
  it('Scenario: Withdraw tomorrow’s price — the 9,000 row is archived, the 8,000 row is open again, the quote is 8,000', async () => {
    await putPrices([{ price_amount: 9000 }, { employee_id: KO_AUNG, price_amount: 10000 }]);
    const [before, known] = [
      await audits('price.withdraw'),
      (await prisma.audit_events.findMany({ where: { action: 'price.withdraw' } })).map(
        (event) => event.id,
      ),
    ];
    const res = await withdraw(ADMIN);
    expect([res.status, res.body.scheduled]).toStrictEqual([200, []]);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', null],
      ['aung', 1, 10000, '2026-09-01', null],
    ]);
    expect(await prisma.service_prices.count({ where: { archived_at: { not: null } } })).toBe(1);
    expect((await quote(KO_MIN, '2026-10-06')).unit_price_amount).toBe(8000);
    expect(await audits('price.withdraw')).toBe(before + 1);
    const row = await prisma.audit_events.findFirstOrThrow({
      where: { action: 'price.withdraw', id: { notIn: known } },
    });
    expect([row.entity_id, row.branch_id]).toStrictEqual([services.HAIRCUT, branches.B3]);
  });

  it('Scenario: Withdraw between two scheduled grids — the 8,000 row ends 2026-10-31, the 9,500 row is unchanged', async () => {
    const [branchRow] = await prisma.service_prices.findMany({
      where: { service_id: services.HAIRCUT, branch_id: branches.B3, employee_id: null },
    });
    await prisma.service_prices.update({
      where: { id: branchRow?.id ?? '' },
      data: { effective_to: new Date('2026-10-05T00:00:00Z') },
    });
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      amount: 9000n,
      from: '2026-10-06',
      to: '2026-10-31',
    });
    await addPrice(prisma, { service_id: services.HAIRCUT, amount: 9500n, from: '2026-11-01' });
    expect((await withdraw(ADMIN)).status).toBe(200);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-31'],
      ['aung', 1, 10000, '2026-09-01', null],
      ['branch', 1, 9500, '2026-11-01', null],
    ]);
  });

  it('Scenario: An end-only change is not a row to withdraw — 200, no row changes, no price.withdraw row', async () => {
    expect((await putPrices([{ price_amount: null }])).status).toBe(200);
    const before = await state();
    const res = await withdraw(ADMIN);
    expect(res.status).toBe(200);
    expect(await state()).toBe(before);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', '2026-10-05'],
    ]);
    // Writing the grid again sells Haircut at B3 again from that date.
    expect(
      (await putPrices([{ price_amount: 8000 }, { employee_id: KO_AUNG, price_amount: 10000 }]))
        .status,
    ).toBe(200);
    expect((await quote(KO_MIN, '2026-10-06')).sold).toBe(true);
  });

  it('a stopped cell stays stopped: sold again from 2026-10-10 and withdrawn, the 8,000 row still ends 2026-10-05', async () => {
    await putPrices([{ price_amount: null }]);
    await putPrices([{ price_amount: 9000 }], { effective_from: '2026-10-10' });
    expect((await withdraw(ADMIN, { effective_from: '2026-10-10' })).status).toBe(200);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', '2026-10-05'],
    ]);
  });

  it('Scenario: Today’s grid cannot be withdrawn — 422 grid_effective and no row changes', async () => {
    const before = await state();
    const res = await withdraw(ADMIN, { effective_from: '2026-10-05' });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.GRID_EFFECTIVE]);
    expect(await state()).toBe(before);
  });

  it('Scenario: A grid that has started — at 2026-10-06T09:00:00+06:30 the withdraw is 422 grid_effective', async () => {
    await putPrices([{ price_amount: 9000 }, { employee_id: KO_AUNG, price_amount: 10000 }]);
    const before = await state();
    s.clock?.set(new Date('2026-10-06T09:00:00+06:30'));
    const res = await withdraw(ADMIN);
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.GRID_EFFECTIVE]);
    expect(await state()).toBe(before);
  });

  it('a Home grid is withdrawn on its own: the shop grid of the same date stays', async () => {
    await putPrices([{ price_amount: 9000 }, { employee_id: KO_AUNG, price_amount: 10000 }]);
    await putPrices([{ price_amount: 12000 }], { location_type: 2 });
    expect((await withdraw(ADMIN, { location_type: 2 })).status).toBe(200);
    const rows = await rowsOf();
    expect(rows.filter((row) => row[1] === 2)).toStrictEqual([]);
    expect(rows.filter((row) => row[1] === 1 && row[3] === '2026-10-06')).toStrictEqual([
      ['branch', 1, 9000, '2026-10-06', null],
    ]);
  });
});

describe('catalogue.changed of a copy and a withdraw (task 4.9 · Part 2 §13 · API-RT-02)', () => {
  /** What reached the rooms, as `[rooms, envelope branch, entity]`, once the background handlers ran. */
  const delivered = () =>
    publisher.messages.map(({ rooms, envelope }) => [
      rooms,
      envelope.branch_id,
      envelope.data['entity'],
    ]);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

  it('Scenario: A copy B2 → B3 reaches branch:<B3> only (the target), and a repeat sends nothing', async () => {
    expect((await copy(ADMIN, branches.B2, branches.B3)).status).toBe(200);
    await vi.waitFor(() => expect(publisher.messages).toHaveLength(1));
    expect(delivered()).toStrictEqual([[[branchRoom(branches.B3)], branches.B3, 'prices']]);
    expect((await copy(ADMIN, branches.B2, branches.B3)).status).toBe(200);
    await settle();
    expect(publisher.messages).toHaveLength(1);
  });

  it('Scenario: A withdraw reaches branch:<B3> only, and one that finds nothing sends nothing', async () => {
    await putPrices([{ price_amount: 9000 }, { employee_id: KO_AUNG, price_amount: 10000 }]);
    await vi.waitFor(() => expect(publisher.messages).toHaveLength(1));
    publisher.clear();
    expect((await withdraw(ADMIN)).status).toBe(200);
    await vi.waitFor(() => expect(publisher.messages).toHaveLength(1));
    expect(delivered()).toStrictEqual([[[branchRoom(branches.B3)], branches.B3, 'prices']]);
    publisher.clear();
    expect((await withdraw(ADMIN)).status).toBe(200);
    await settle();
    expect(publisher.messages).toHaveLength(0);
  });
});
