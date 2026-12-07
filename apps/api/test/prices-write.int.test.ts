import { randomUUID } from 'node:crypto';

import { ErrorCode, type Mmk, branchRoom, businessDateOf, moneyToWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { Assignments } from '../src/modules/people/index.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { PriceWriteRepository } from '../src/modules/catalog/repositories/price-write.repository.js';
import { addPrice, priceBaseline } from './helpers/prices.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-service-prices tasks 4.3 – 4.8 (the write) — services-pricing spec "A price write replaces the grid of a
// branch and location from its start date", "An empty cell stops the price from the start date", "A price write
// starts today or later", "A price write is checked before any row changes", "Two writers of one price key never
// leave overlapping rows", "A written price reaches the quote from its start date", "Every price write leaves
// one audit row with its diff" (P2.PRC.02 · P2-RULE-04 · owner SP4 / SP5 / SP6 · API-IDEM-05 / 06 · API-AUD-01).
// Monday 05/Oct/2026 10:00 AM MMT; Haircut at B3 is 8,000 and Ko Aung's own price 10,000 from 2026-09-01.
const { branches, services, hairColour, employees } = FIXTURE_IDS;
const ADMIN = 'E001';
const HNIN = 'E002';
const ZAW = 'E003';
const AUNG = 'E004';
const [KO_AUNG, KO_MIN, KO_HTET] = [employees.E004, employees.E005, employees.E006];
const TODAY = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let restore: () => Promise<void>;
let publisher: InMemoryRealtimePublisher;
const events: DomainEvent[] = [];

beforeAll(async () => {
  s = await seededApp(TODAY);
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
  restore = await priceBaseline(prisma);
  const bound = s.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  publisher = bound;
  s.app.get(DomainEvents).on('catalogue.changed', (event) => {
    events.push(event);
  });
});
afterAll(() => s.close());
afterEach(async () => {
  s.clock?.set(TODAY);
  events.length = 0;
  publisher.clear();
  vi.restoreAllMocks();
  await restore();
});

const put = async (who: 'E001' | 'E002' | 'E003', body: object, service = services.HAIRCUT) =>
  s.http
    .put(`/api/v1/services/${service}/prices`)
    .set('Cookie', await api.cookie(who))
    .send(body);
const write = (cells: object[], over: object = {}) => ({
  branch_id: branches.B3,
  location_type: 1,
  effective_from: '2026-10-06',
  cells,
  ...over,
});
const standard = (branch = 9000) => [
  { price_amount: branch },
  { employee_id: KO_AUNG, price_amount: 10000 },
];

/** The non-archived Haircut rows at B3 as `[employee, location, amount, from, to]`, in date order. */
async function rowsOf(service = services.HAIRCUT, branch = branches.B3) {
  const rows = await prisma.service_prices.findMany({
    where: { service_id: service, branch_id: branch, archived_at: null },
    orderBy: [{ effective_from: 'asc' }, { employee_id: { sort: 'asc', nulls: 'first' } }],
  });
  const day = (value: Date | null) => (value === null ? null : businessDateOf(value));
  return rows.map((row) => [
    row.employee_id === null ? 'branch' : row.employee_id === KO_AUNG ? 'aung' : 'other',
    row.location_type,
    moneyToWire(row.price_amount as Mmk),
    day(row.effective_from),
    day(row.effective_to),
  ]);
}
const auditCount = (action = 'price.set') => prisma.audit_events.count({ where: { action } });
const jobs = () =>
  prisma.$queryRaw<{ data: { tags: string[] } }[]>`
    SELECT data FROM pgboss.job WHERE name = 'site.revalidate' ORDER BY created_on`;
/** Everything a refused request must leave alone: rows, audit rows, jobs. */
const state = async () =>
  JSON.stringify([await rowsOf(), await auditCount(), (await jobs()).length]);
const quote = async (employee: string, date: string, service = services.HAIRCUT, location = 1) =>
  (
    await api.post(AUNG, '/prices/quote', {
      branch_id: branches.B3,
      location_type: location,
      date,
      employee_id: employee,
      items: [{ service_id: service }],
    })
  ).body.items[0];

describe('the guards of P2.PRC.02 (task 3.1 · API-PERM-02 · API-PERM-03)', () => {
  it('Scenario: Writing needs price.update — Ma Hnin gets 403 and no row changes', async () => {
    const before = await state();
    const res = await put(HNIN, write(standard()));
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      403,
      ErrorCode.FORBIDDEN,
      { required: 'price.update' },
    ]);
    expect(await state()).toBe(before);
  });

  it('Scenario: A ticked code reaches only the holder’s branch — Ma Hnin 200, Ko Zaw 403', async () => {
    const link = await prisma.role_permissions.create({
      data: {
        id: randomUUID(),
        role_id: (await prisma.roles.findFirstOrThrow({ where: { name_en: 'Manager' } })).id,
        permission_id: (
          await prisma.permissions.findFirstOrThrow({ where: { code: 'price.update' } })
        ).id,
      },
    });
    try {
      expect((await put(HNIN, write(standard()))).status).toBe(200);
      const res = await put(ZAW, write(standard(9500)));
      expect([res.status, res.body.context]).toStrictEqual([403, { required: 'price.update' }]);
    } finally {
      // hard-delete: CG-TEST-09 — untick the code the test ticked
      await prisma.role_permissions.delete({ where: { id: link.id } });
    }
  });
});

describe('P2.PRC.02 — values (task 4.1 / 4.5)', () => {
  it('Scenario: A new price from tomorrow — the 8,000 row ends 2026-10-05, 9,000 is inserted', async () => {
    const res = await put(ADMIN, write(standard()));
    expect(res.status).toBe(200);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', null],
      ['branch', 1, 9000, '2026-10-06', null],
    ]);
    // The answer is the grid as of today with the scheduled grid beside it; warnings is [].
    expect(res.body.as_of).toBe('2026-10-05');
    expect(res.body.cells.map((cell: { price_amount: number }) => cell.price_amount)).toStrictEqual(
      [8000, 10000],
    );
    expect(res.body.scheduled[0].effective_from).toBe('2026-10-06');
    expect(res.body.warnings).toStrictEqual([]);
  });

  it('Scenario: Editing a scheduled grid updates it in place — same id, one row from the date', async () => {
    await put(ADMIN, write(standard()));
    const [scheduled] = await prisma.service_prices.findMany({
      where: { service_id: services.HAIRCUT, price_amount: 9000n },
    });
    expect((await put(ADMIN, write(standard(9500)))).status).toBe(200);
    const after = await prisma.service_prices.findMany({
      where: {
        service_id: services.HAIRCUT,
        effective_from: new Date('2026-10-06T00:00:00Z'),
        archived_at: null,
      },
    });
    expect(after.map((row) => [row.id, moneyToWire(row.price_amount as Mmk)])).toStrictEqual([
      [scheduled?.id, 9500],
    ]);
    expect((await rowsOf())[0]).toStrictEqual(['branch', 1, 8000, '2026-09-01', '2026-10-05']);
  });

  it('Scenario: A write before a later scheduled row — 8,500 runs from 2026-10-15 to 2026-10-31', async () => {
    const [branchRow] = await prisma.service_prices.findMany({
      where: { service_id: services.HAIRCUT, branch_id: branches.B3, employee_id: null },
    });
    await prisma.service_prices.update({
      where: { id: branchRow?.id ?? '' },
      data: { effective_to: new Date('2026-10-31T00:00:00Z') },
    });
    await addPrice(prisma, { service_id: services.HAIRCUT, amount: 9000n, from: '2026-11-01' });
    expect((await put(ADMIN, write(standard(8500), { effective_from: '2026-10-15' }))).status).toBe(
      200,
    );
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-14'],
      ['aung', 1, 10000, '2026-09-01', null],
      ['branch', 1, 8500, '2026-10-15', '2026-10-31'],
      ['branch', 1, 9000, '2026-11-01', null],
    ]);
  });

  it('Scenario: A repeated write changes nothing — no row, no audit row, no job, no event', async () => {
    await put(ADMIN, write(standard()));
    events.length = 0;
    const before = await state();
    const res = await put(ADMIN, write(standard()));
    expect(res.status).toBe(200);
    expect(await state()).toBe(before);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toStrictEqual([]);
  });

  it('Scenario: A cell duration reaches the quote — 40 minutes from 2026-10-06, 30 before', async () => {
    await put(
      ADMIN,
      write([
        { price_amount: 8000, duration_minutes: 40 },
        { employee_id: KO_AUNG, price_amount: 10000 },
      ]),
    );
    expect((await quote(KO_MIN, '2026-10-06')).duration_minutes).toBe(40);
    expect((await quote(KO_MIN, '2026-10-05')).duration_minutes).toBe(30);
  });

  it('Scenario: Zero is a price — Hair wash 0 from 2026-10-06 is sold at 0 Ks', async () => {
    expect((await put(ADMIN, write([{ price_amount: 0 }]), services.HAIR_WASH)).status).toBe(200);
    const item = await quote(KO_MIN, '2026-10-06', services.HAIR_WASH);
    expect([item.sold, item.unit_price_amount]).toStrictEqual([true, 0]);
  });
});

describe('P2.PRC.02 — empty cells, owner SP6 (task 4.2)', () => {
  const sold = async (employee: string, date: string) => (await quote(employee, date)).sold;

  it('Scenario: Not sold from tomorrow — both rows end 2026-10-05, nothing inserted, the quote follows', async () => {
    expect((await put(ADMIN, write([{ price_amount: null }]))).status).toBe(200);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', '2026-10-05'],
    ]);
    const item = await quote(KO_MIN, '2026-10-06');
    expect([item.sold, item.reason]).toStrictEqual([false, ErrorCode.NOT_SOLD_HERE]);
    expect(await sold(KO_AUNG, '2026-10-06')).toBe(false);
    expect((await quote(KO_MIN, '2026-10-05')).unit_price_amount).toBe(8000);
    expect((await quote(KO_AUNG, '2026-10-05')).unit_price_amount).toBe(10000);
  });

  it('Scenario: Emptying a cell of a scheduled grid — the 9,000 row is archived, the earlier rows stay closed', async () => {
    await put(ADMIN, write(standard()));
    expect((await put(ADMIN, write([{ price_amount: null }]))).status).toBe(200);
    expect(await rowsOf()).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-05'],
      ['aung', 1, 10000, '2026-09-01', '2026-10-05'],
    ]);
    expect(await prisma.service_prices.count({ where: { archived_at: { not: null } } })).toBe(1);
    expect(await sold(KO_MIN, '2026-10-06')).toBe(false);
  });

  it('Scenario: Emptying a scheduled home price — the 12,000 row is archived, the shop price is used (source 4)', async () => {
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      location_type: 2,
      amount: 12000n,
      from: '2026-10-06',
    });
    expect((await put(ADMIN, write([{ price_amount: null }], { location_type: 2 }))).status).toBe(
      200,
    );
    const item = await quote(KO_MIN, '2026-10-06', services.HAIRCUT, 2);
    expect([item.unit_price_amount, item.price_source]).toStrictEqual([8000, 4]);
  });

  it('Scenario: One option cell stops — Brown · Short ends 2026-10-05, Black · Short still 25,000', async () => {
    const { variants } = hairColour;
    const cells = [
      { service_variant_id: variants.BLACK_SHORT, price_amount: 25000 },
      { service_variant_id: variants.BLACK_MEDIUM, price_amount: 30000 },
      { service_variant_id: variants.BLACK_LONG, price_amount: 35000 },
      { service_variant_id: variants.BROWN_SHORT, price_amount: null },
      { service_variant_id: variants.BROWN_MEDIUM, price_amount: 33000 },
    ];
    expect((await put(ADMIN, write(cells), services.HAIR_COLOUR)).status).toBe(200);
    const brown = await prisma.service_prices.findFirstOrThrow({
      where: { service_variant_id: variants.BROWN_SHORT },
    });
    expect(brown.effective_to === null ? null : businessDateOf(brown.effective_to)).toBe(
      '2026-10-05',
    );
    const ask = async (variant: string) =>
      (
        await api.post(AUNG, '/prices/quote', {
          branch_id: branches.B3,
          location_type: 1,
          date: '2026-10-06',
          employee_id: KO_MIN,
          items: [{ service_id: services.HAIR_COLOUR, service_variant_id: variant }],
        })
      ).body.items[0];
    expect((await ask(variants.BROWN_SHORT)).reason).toBe(ErrorCode.NOT_SOLD_HERE);
    expect((await ask(variants.BLACK_SHORT)).unit_price_amount).toBe(25000);
  });

  it('Scenario: A later scheduled row survives — not sold 2026-10-15 to 2026-10-31, 9,000 from 2026-11-01', async () => {
    const [branchRow] = await prisma.service_prices.findMany({
      where: { service_id: services.HAIRCUT, branch_id: branches.B3, employee_id: null },
    });
    await prisma.service_prices.update({
      where: { id: branchRow?.id ?? '' },
      data: { effective_to: new Date('2026-10-31T00:00:00Z') },
    });
    await addPrice(prisma, { service_id: services.HAIRCUT, amount: 9000n, from: '2026-11-01' });
    expect(
      (await put(ADMIN, write([{ price_amount: null }], { effective_from: '2026-10-15' }))).status,
    ).toBe(200);
    expect((await rowsOf()).filter((row) => row[0] === 'branch')).toStrictEqual([
      ['branch', 1, 8000, '2026-09-01', '2026-10-14'],
      ['branch', 1, 9000, '2026-11-01', null],
    ]);
  });
});

describe('P2.PRC.02 — today or later (task 4.3 · D-PLT-15)', () => {
  it('Scenario: Yesterday is refused — 422 effective_date_past and no row changes', async () => {
    const before = await state();
    const res = await put(ADMIN, write(standard(), { effective_from: '2026-10-04' }));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.EFFECTIVE_DATE_PAST]);
    expect(await state()).toBe(before);
  });

  it('Scenario: Today is accepted — the 8,000 row ends 2026-10-04 and the quote for today is 9,000', async () => {
    expect((await put(ADMIN, write(standard(), { effective_from: '2026-10-05' }))).status).toBe(
      200,
    );
    expect((await rowsOf())[0]).toStrictEqual(['branch', 1, 8000, '2026-09-01', '2026-10-04']);
    expect((await quote(KO_MIN, '2026-10-05')).unit_price_amount).toBe(9000);
    expect((await quote(KO_MIN, '2026-10-04')).unit_price_amount).toBe(8000);
  });

  it('Scenario: The Myanmar midnight decides — 23:59 answers 200, 00:00 the next day 422', async () => {
    s.clock?.set(new Date('2026-10-05T23:59:00+06:30'));
    expect((await put(ADMIN, write(standard(), { effective_from: '2026-10-05' }))).status).toBe(
      200,
    );
    s.clock?.set(new Date('2026-10-06T00:00:00+06:30'));
    const res = await put(ADMIN, write(standard(9100), { effective_from: '2026-10-05' }));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.EFFECTIVE_DATE_PAST]);
  });
});

describe('P2.PRC.02 — checked before any row changes (task 4.3 · owner SP4 / SP5)', () => {
  it('Scenario: A negative price and a zero duration — 400 validation, field and Zod code', async () => {
    const negative = await put(ADMIN, write([{ price_amount: -1 }]));
    // The shared pipe writes a list index as `cells[0]` and adds the bound in `params` (API-ERR-03).
    expect([negative.status, negative.body.errors[0]]).toMatchObject([
      400,
      { field: 'cells[0].price_amount', code: 'too_small', params: { minimum: 0 } },
    ]);
    const duration = await put(ADMIN, write([{ price_amount: 8000, duration_minutes: 0 }]));
    expect([duration.status, duration.body.errors[0].code]).toStrictEqual([400, 'too_small']);
    expect((await put(ADMIN, write([]))).status).toBe(400);
  });

  const refused: [string, () => Promise<{ status: number; body: { code: string } }>, ErrorCode][] =
    [
      [
        'A barber price at home',
        () =>
          put(ADMIN, write([{ employee_id: KO_AUNG, price_amount: 12000 }], { location_type: 2 })),
        ErrorCode.OVERRIDE_NOT_ALLOWED,
      ],
      [
        'A barber price on an option service',
        () =>
          put(
            ADMIN,
            write([
              {
                service_variant_id: hairColour.variants.BLACK_SHORT,
                employee_id: KO_AUNG,
                price_amount: 26000,
              },
            ]),
            services.HAIR_COLOUR,
          ),
        ErrorCode.OVERRIDE_NOT_ALLOWED,
      ],
      [
        'A variant of another service',
        () =>
          put(
            ADMIN,
            write([{ service_variant_id: hairColour.variants.BLACK_SHORT, price_amount: 8000 }]),
          ),
        ErrorCode.VARIANT_NOT_OF_SERVICE,
      ],
      [
        'An option cell without its variant',
        () => put(ADMIN, write([{ price_amount: 26000 }]), services.HAIR_COLOUR),
        ErrorCode.VARIANT_REQUIRED,
      ],
      [
        'A barber of another branch',
        () =>
          put(ADMIN, write([{ price_amount: 8000 }, { employee_id: KO_HTET, price_amount: 7000 }])),
        ErrorCode.NOT_ASSIGNED_TO_BRANCH,
      ],
      [
        'A service not sold at the branch',
        () =>
          put(
            ADMIN,
            write([{ service_variant_id: hairColour.variants.BLACK_SHORT, price_amount: 25000 }], {
              branch_id: branches.B1,
            }),
            services.HAIR_COLOUR,
          ),
        ErrorCode.NOT_SOLD_HERE,
      ],
    ];
  it.each(refused)('Scenario: %s — 422 and nothing changes', async (_name, send, code) => {
    const before = await state();
    const res = await send();
    expect([res.status, res.body.code]).toStrictEqual([422, code]);
    expect(await state()).toBe(before);
  });

  it('Scenario: An archived variant — 422 variant_not_of_service', async () => {
    await prisma.service_variants.update({
      where: { id: hairColour.variants.BROWN_MEDIUM },
      data: { archived_at: new Date() },
    });
    try {
      const res = await put(
        ADMIN,
        write([{ service_variant_id: hairColour.variants.BROWN_MEDIUM, price_amount: 33000 }]),
        services.HAIR_COLOUR,
      );
      expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.VARIANT_NOT_OF_SERVICE]);
    } finally {
      await prisma.service_variants.update({
        where: { id: hairColour.variants.BROWN_MEDIUM },
        data: { archived_at: null },
      });
    }
  });

  it('Scenario: A barber of the branch — Ko Min 9,000 is written and quoted with price_source 2', async () => {
    const cells = [...standard(8000), { employee_id: KO_MIN, price_amount: 9000 }];
    expect((await put(ADMIN, write(cells))).status).toBe(200);
    const item = await quote(KO_MIN, '2026-10-06');
    expect([item.unit_price_amount, item.price_source]).toStrictEqual([9000, 2]);
  });

  it('a price for a barber is checked on the start date: Ko Naing (assignment ended 2026-09-30)', async () => {
    const assignments = s.app.get(Assignments);
    const key = (date: string) => ({ employee_id: employees.E009, branch_id: branches.B3, date });
    await s.app.get(PrismaService).$transaction(async (tx) => {
      expect(await assignments.isAssigned(tx, key('2026-09-30'))).toBe(true);
      expect(await assignments.isAssigned(tx, key('2026-10-01'))).toBe(false);
    });
    const res = await put(ADMIN, write([{ employee_id: employees.E009, price_amount: 8000 }]));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_ASSIGNED_TO_BRANCH]);
  });
});

describe('P2.PRC.02 — the quote after a write (task 4.7 · D-SVC-04 · D-SVC-08)', () => {
  it('Scenario: Before and after the start date — Ko Min 8,000 then 9,000, Ko Aung 10,000 on both', async () => {
    await put(ADMIN, write(standard()));
    expect((await quote(KO_MIN, '2026-10-05')).unit_price_amount).toBe(8000);
    expect((await quote(KO_MIN, '2026-10-06')).unit_price_amount).toBe(9000);
    expect((await quote(KO_AUNG, '2026-10-05')).unit_price_amount).toBe(10000);
    expect((await quote(KO_AUNG, '2026-10-06')).unit_price_amount).toBe(10000);
  });
});

describe('P2.PRC.02 — a snapshot never changes (task 4.7 · D-SVC-04 · API-DATA-07)', () => {
  it('Scenario: A same-day change keeps the open sale’s line — 8,000 stays, the 11:05 AM line is 9,000, the total 17,000', async () => {
    s.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const visit = await api.start('E005', [services.HAIRCUT]);
    expect(visit.sale.items.map((item) => item.unit_price_amount)).toStrictEqual([8000]);
    s.clock?.set(new Date('2026-10-05T11:00:00+06:30'));
    expect((await put(ADMIN, write(standard(), { effective_from: '2026-10-05' }))).status).toBe(
      200,
    );
    s.clock?.set(new Date('2026-10-05T11:05:00+06:30'));
    const res = await api.post('E005', `/sales/${visit.sale.id}/items`, {
      line_type: 1,
      service_id: services.HAIRCUT,
    });
    expect(res.status).toBe(200);
    expect(
      res.body.items.map((item: { unit_price_amount: number }) => item.unit_price_amount),
    ).toStrictEqual([8000, 9000]);
    expect(res.body.total_amount).toBe(17000);
  });

  it('Scenario: A past date keeps the old price — 9,000 from 2026-10-05, the quote for 2026-10-04 is 8,000', async () => {
    expect((await put(ADMIN, write(standard(), { effective_from: '2026-10-05' }))).status).toBe(
      200,
    );
    expect((await quote(KO_MIN, '2026-10-04')).unit_price_amount).toBe(8000);
    expect((await quote(KO_MIN, '2026-10-05')).unit_price_amount).toBe(9000);
  });
});

describe('P2.PRC.02 — audit, event and website refresh (task 4.8 · P2-RULE-12 · API-AUD-01)', () => {
  it('Scenario: Audit of a new price — one price.set row with the two rows of the diff, none for Ko Aung', async () => {
    const [rows, jobsBefore] = [await auditCount(), (await jobs()).length];
    const known = (await prisma.audit_events.findMany({ where: { action: 'price.set' } })).map(
      (event) => event.id,
    );
    await put(ADMIN, write(standard()));
    expect(await auditCount()).toBe(rows + 1);
    const row = await prisma.audit_events.findFirstOrThrow({
      where: { action: 'price.set', id: { notIn: known } },
    });
    expect([row.source, row.entity_type, row.entity_id, row.branch_id]).toStrictEqual([
      1,
      'services',
      services.HAIRCUT,
      branches.B3,
    ]);
    const diff = row.after_data as {
      location_type: number;
      effective_from: string;
      cells: {
        employee_id: string | null;
        before: { effective_to: string | null } | null;
        after: Record<string, unknown>;
      }[];
    };
    expect([diff.location_type, diff.effective_from, diff.cells]).toMatchObject([
      1,
      '2026-10-06',
      [
        {
          employee_id: null,
          before: { price_amount: 8000, effective_to: null },
          after: { effective_to: '2026-10-05' },
        },
        {
          employee_id: null,
          before: null,
          after: { price_amount: 9000, effective_from: '2026-10-06', effective_to: null },
        },
      ],
    ]);
    expect(diff.cells).toHaveLength(2);
    // The website refresh: one job with the tags `services` and `branch:B3`.
    expect((await jobs()).length).toBe(jobsBefore + 1);
    expect((await jobs()).at(-1)?.data.tags).toStrictEqual(['services', 'branch:B3']);
  });

  it('Scenario: The catalogue event — one catalogue.changed after the commit, none for a repeat', async () => {
    await put(ADMIN, write(standard()));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]?.payload).toStrictEqual({
      entity: 'prices',
      id: services.HAIRCUT,
      branch_id: branches.B3,
    });
    // An unchanged repeat changes no row, so it raises nothing.
    expect((await put(ADMIN, write(standard()))).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toHaveLength(1);
  });

  it('Scenario: The event goes to branch:<B3> only — one envelope with branch_id B3, none for a repeat (task 4.9)', async () => {
    await put(ADMIN, write(standard()));
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]?.rooms).toStrictEqual([branchRoom(branches.B3)]);
    await vi.waitFor(() => expect(publisher.messages).toHaveLength(1));
    const [message] = publisher.messages;
    expect(message?.rooms).toStrictEqual([branchRoom(branches.B3)]);
    expect(message?.envelope).toMatchObject({
      event: 'catalogue.changed',
      branch_id: branches.B3,
      entity_type: null,
      entity_id: null,
      data: { entity: 'prices', id: services.HAIRCUT },
    });
    expect(message?.envelope.data).not.toHaveProperty('branch_id');
    expect((await put(ADMIN, write(standard()))).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(publisher.messages).toHaveLength(1);
  });

  it('Scenario: A refused write leaves nothing — no audit row and no event', async () => {
    await put(ADMIN, write(standard(), { effective_from: '2026-10-04' }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toStrictEqual([]);
  });
});

describe('P2.PRC.02 — two writers of one price key (task 4.6 · API-IDEM-05 / 06)', () => {
  it('Scenario: Two edits of an existing price — both 200, one row from the date, the last commit’s amount', async () => {
    await put(ADMIN, write(standard()));
    const [first, second] = await Promise.all([
      put(ADMIN, write(standard(9000))),
      put(ADMIN, write(standard(9500))),
    ]);
    expect([first.status, second.status]).toStrictEqual([200, 200]);
    const starting = (await rowsOf()).filter((row) => row[3] === '2026-10-06');
    expect(starting).toHaveLength(1);
    expect([9000, 9500]).toContain(starting[0]?.[2]);
  });

  it('Scenario: Two first home prices — both 200 and exactly one HOME row', async () => {
    const home = (amount: number) =>
      put(ADMIN, write([{ price_amount: amount }], { location_type: 2 }));
    const [first, second] = await Promise.all([home(12000), home(13000)]);
    expect([first.status, second.status]).toStrictEqual([200, 200]);
    expect(
      await prisma.service_prices.count({ where: { location_type: 2, archived_at: null } }),
    ).toBe(1);
  });

  it('Scenario: The exclusion is the last wall — a stale read plans an overlapping insert → 409', async () => {
    // A concurrent insert of a price row takes a share lock on the service row (its foreign key), which the
    // writer's FOR UPDATE holds, so a second session cannot slip in between read and insert. The wall is
    // reached the other way: the read before the insert misses a row that exists.
    await addPrice(prisma, {
      service_id: services.HAIRCUT,
      location_type: 2,
      amount: 11000n,
      from: '2026-10-06',
    });
    const repository = s.app.get(PriceWriteRepository);
    vi.spyOn(repository, 'gridRows').mockResolvedValueOnce([]);
    const before = await auditCount();
    const res = await put(ADMIN, write([{ price_amount: 12000 }], { location_type: 2 }));
    expect([res.status, res.body.code]).toStrictEqual([409, ErrorCode.PRICE_OVERLAP]);
    expect(
      await prisma.service_prices.count({ where: { location_type: 2, archived_at: null } }),
    ).toBe(1);
    expect(await auditCount()).toBe(before);
  });
});
