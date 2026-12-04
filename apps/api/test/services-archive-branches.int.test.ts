import { randomUUID } from 'node:crypto';

import { type Mmk, ErrorCode, ScopeType, businessDateOf, moneyToWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type CatalogueBuilder, catalogueBuilder } from './helpers/catalogue.js';
import {
  type CatalogueSnapshot,
  restoreCatalogue,
  snapshotCatalogue,
} from './helpers/catalogue-reset.js';
import { revalidateJobs } from './helpers/branches.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-service-catalogue tasks 5.4, 5.5 and 6.1 – 6.3 — the archive P2.SVC.05 and the sale per branch P2.SVC.06
// with the close of the price rows as of today (services-pricing spec "Archive a service", "Archive and un-sell
// close the price rows as of today", "Sell a service at a branch and set its duration there", "The branch sale
// switch reaches only the caller's branches", "Writes on an archived row answer not found", "Service writes the
// website shows raise the site event", "Every catalogue write leaves one audit row"). Monday 05/Oct/2026 at
// 10:00 AM MMT on the fixture catalogue: Haircut 6,000 / 7,000 / 8,000 and Ko Aung's 10,000 at B3, all from
// 01/Sep/2026; Shave and Hair wash sold at B1 – B3 as well.
const { serviceCategories, branches, services, employees } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const API = '/api/v1';
const TODAY = '2026-10-05';

let t: SeededApp;
let build: CatalogueBuilder;
let snapshot: CatalogueSnapshot;
const cookies: Record<string, string> = {};

const ADMIN = 'E001';
const HNIN = 'E002';
const ZAW = 'E003';
const AUNG = 'E004';
const MIN = 'E005';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  build = await catalogueBuilder(t.prisma);
  snapshot = await snapshotCatalogue(t.prisma);
  // The seed Manager holds service.view and service.update; the archive reach scenario also needs the delete code
  // at branch scope, so Ma Hnin (B3) gets a test role with it.
  await assignRole(t.prisma, {
    name: 'Catalogue master (test)',
    employeeId: employees.E002,
    codes: ['service.create', 'service.delete'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B3],
  });
  for (const who of [ADMIN, HNIN, ZAW, AUNG, MIN] as const)
    cookies[who] = (await t.signIn(who)).cookie;
});
afterAll(() => t.close());
// audit_events is append-only: a test sees only the rows written since it started.
let known = new Set<string>();
let jobsBefore = 0;
beforeEach(async () => {
  known = new Set(
    (await t.prisma.audit_events.findMany({ select: { id: true } })).map((row) => row.id),
  );
  jobsBefore = (await revalidateJobs(t.prisma)).length;
});
afterEach(async () => {
  t.clock?.set(new Date(NOW));
  await restoreCatalogue(t.prisma, snapshot);
  await build.cleanup();
});

const call = (
  method: 'post' | 'patch' | 'put' | 'get',
  who: string,
  path: string,
  body?: object,
) => {
  const request = t.http[method](`${API}${path}`).set('Cookie', cookies[who] ?? '');
  return method === 'get' ? request : request.send(body ?? {});
};
const post = (who: string, path: string, body?: object) => call('post', who, path, body);
const patch = (who: string, path: string, body: object) => call('patch', who, path, body);
const put = (who: string, path: string, body: object) => call('put', who, path, body);
const get = (who: string, path: string) => call('get', who, path);

const newAudits = async (action: string) =>
  (await t.prisma.audit_events.findMany({ where: { action }, orderBy: { id: 'asc' } })).filter(
    (row) => !known.has(row.id),
  );
const newJobs = async () => (await revalidateJobs(t.prisma)).slice(jobsBefore);
const detail = async (id: string) => (await get(ADMIN, `/services/${id}`)).body;
const day = (value: Date | null) => (value === null ? null : businessDateOf(value));
const priceRows = async (serviceId: string, branchId: string) =>
  (
    await t.prisma.service_prices.findMany({
      where: { service_id: serviceId, branch_id: branchId },
      orderBy: [{ effective_from: 'asc' }, { price_amount: 'asc' }],
    })
  ).map((row) => ({
    id: row.id,
    amount: moneyToWire(row.price_amount as Mmk),
    employee: row.employee_id,
    from: day(row.effective_from),
    to: day(row.effective_to),
    archived: row.archived_at !== null,
  }));
const sale = (who: string, serviceId: string, branchId: string, minutes: number, sold = true) =>
  put(who, `/services/${serviceId}/branches`, {
    items: [{ branch_id: branchId, sold, duration_minutes: minutes }],
  });
const quote = async (item: string = services.HAIRCUT) =>
  (
    await post(MIN, '/prices/quote', {
      branch_id: branches.B3,
      location_type: 1,
      date: TODAY,
      employee_id: employees.E005,
      items: [{ service_id: item }],
    })
  ).body.items[0];
const pickerNames = async (branchId: string, who = AUNG) =>
  (await get(who, `/services?branch_id=${branchId}`)).body.items.map(
    (item: { name_en: string | null }) => item.name_en,
  );

describe('Archive and un-sell close the price rows as of today (task 5.4 · P2-RULE-04 · D-SVC-08 · D-PLT-15)', () => {
  it("Scenario: The open rows end today — the B3 branch row and Ko Aung's row, both from 01/Sep", async () => {
    const res = await sale(HNIN, services.HAIRCUT, branches.B3, 30, false);
    expect(res.status).toBe(200);
    expect(await priceRows(services.HAIRCUT, branches.B3)).toMatchObject([
      { amount: 8000, from: '2026-09-01', to: TODAY, archived: false },
      { amount: 10000, from: '2026-09-01', to: TODAY, archived: false, employee: employees.E004 },
    ]);
  });

  it('Scenario: A scheduled price is withdrawn — 9,000 from 06/Oct is archived, the 8,000 row keeps 05/Oct', async () => {
    await t.prisma.service_prices.updateMany({
      where: { service_id: services.HAIRCUT, branch_id: branches.B3, employee_id: null },
      data: { effective_to: new Date(`${TODAY}T00:00:00Z`) },
    });
    await build.price({
      branch_id: branches.B3,
      service_id: services.HAIRCUT,
      amount: 9000n,
      from: '2026-10-06',
    });
    expect((await sale(HNIN, services.HAIRCUT, branches.B3, 30, false)).status).toBe(200);
    const rows = await priceRows(services.HAIRCUT, branches.B3);
    expect(rows.find((row) => row.amount === 8000)).toMatchObject({ to: TODAY, archived: false });
    expect(rows.find((row) => row.amount === 9000)).toMatchObject({ archived: true });
  });

  it('Scenario: A price that started today — 8,500 from 05/Oct is archived, the ended 8,000 is unchanged', async () => {
    await t.prisma.service_prices.updateMany({
      where: { service_id: services.HAIRCUT, branch_id: branches.B3, employee_id: null },
      data: { effective_to: new Date('2026-10-04T00:00:00Z') },
    });
    await build.price({
      branch_id: branches.B3,
      service_id: services.HAIRCUT,
      amount: 8500n,
      from: TODAY,
    });
    expect((await sale(HNIN, services.HAIRCUT, branches.B3, 30, false)).status).toBe(200);
    const rows = await priceRows(services.HAIRCUT, branches.B3);
    expect(rows.find((row) => row.amount === 8500)).toMatchObject({ archived: true });
    expect(rows.find((row) => row.amount === 8000)).toMatchObject({
      to: '2026-10-04',
      archived: false,
    });
  });

  it('Scenario: Other branches keep their prices — B1 6,000 and B2 7,000 stay open', async () => {
    await sale(HNIN, services.HAIRCUT, branches.B3, 30, false);
    for (const [branch, amount] of [
      [branches.B1, 6000],
      [branches.B2, 7000],
    ] as const) {
      expect(await priceRows(services.HAIRCUT, branch)).toMatchObject([
        { amount, from: '2026-09-01', to: null, archived: false },
      ]);
    }
  });

  it('Scenario: Archive closes every branch — Shave 3,000 ends 05/Oct at B1, B2 and B3', async () => {
    expect((await post(ADMIN, `/services/${services.SHAVE}/archive`)).status).toBe(200);
    for (const branch of [branches.B1, branches.B2, branches.B3]) {
      expect(await priceRows(services.SHAVE, branch)).toMatchObject([
        { amount: 3000, from: '2026-09-01', to: TODAY, archived: false },
      ]);
    }
  });

  it('a row that ended before today stays as it is', async () => {
    await t.prisma.service_prices.updateMany({
      where: { service_id: services.SHAVE, branch_id: branches.B3 },
      data: { effective_to: new Date('2026-09-30T00:00:00Z') },
    });
    await post(ADMIN, `/services/${services.SHAVE}/archive`);
    expect(await priceRows(services.SHAVE, branches.B3)).toMatchObject([
      { to: '2026-09-30', archived: false },
    ]);
  });
});

describe('Archive a service (task 5.5 · P2.SVC.05 · D-DAT-05 · P4-RULE-18)', () => {
  it('Scenario: Hair wash is archived — 200 with archived_at, the list and the quote leave it out', async () => {
    const res = await post(ADMIN, `/services/${services.HAIR_WASH}/archive`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: services.HAIR_WASH, archived_at: NOW, warnings: [] });
    expect(await pickerNames(branches.B3)).toStrictEqual(['Haircut', 'Shave', 'Hair colour']);
    expect(await quote(services.HAIR_WASH)).toMatchObject({
      sold: false,
      reason: ErrorCode.SERVICE_INACTIVE,
    });
  });

  it('nothing is deleted: the price rows and the branch rows of the service stay', async () => {
    const prices = await t.prisma.service_prices.count({
      where: { service_id: services.HAIR_WASH },
    });
    const rows = await t.prisma.branch_services.count({
      where: { service_id: services.HAIR_WASH },
    });
    await post(ADMIN, `/services/${services.HAIR_WASH}/archive`);
    expect(await t.prisma.service_prices.count({ where: { service_id: services.HAIR_WASH } })).toBe(
      prices,
    );
    expect(
      await t.prisma.branch_services.count({ where: { service_id: services.HAIR_WASH } }),
    ).toBe(rows);
  });

  it('Scenario: Archive twice — 200 with the first archived_at, no second audit row, no second job', async () => {
    await post(ADMIN, `/services/${services.HAIR_WASH}/archive`);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const again = await post(ADMIN, `/services/${services.HAIR_WASH}/archive`);
    expect(again.status).toBe(200);
    expect(again.body.archived_at).toBe(NOW);
    expect(await newAudits('service.archive')).toHaveLength(1);
    expect(await newJobs()).toHaveLength(1);
  });

  it('one service.archive audit row with branch_id NULL and the closed price ids', async () => {
    await post(ADMIN, `/services/${services.SHAVE}/archive`);
    const [row, ...rest] = await newAudits('service.archive');
    expect(rest).toHaveLength(0);
    expect(row?.branch_id).toBeNull();
    expect(row?.entity_id).toBe(services.SHAVE);
    expect(JSON.stringify(row?.after_data)).toContain('closed');
  });

  it('Scenario: Archived rows are history — PATCH and a branch write answer 404, the name is free again', async () => {
    const before = await detail(services.HAIR_WASH);
    await post(ADMIN, `/services/${services.HAIR_WASH}/archive`);
    const edit = await patch(ADMIN, `/services/${services.HAIR_WASH}`, {
      name_en: 'Wash',
      expected_updated_at: before.updated_at,
    });
    expect([edit.status, edit.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    const branch = await sale(HNIN, services.HAIR_WASH, branches.B3, 10);
    expect([branch.status, branch.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    expect(
      (
        await t.prisma.branch_services.findFirstOrThrow({
          where: { service_id: services.HAIR_WASH, branch_id: branches.B3 },
        })
      ).status,
    ).toBe(1);
    const reused = await post(ADMIN, '/services', {
      category_id: serviceCategories.SERVICES,
      name_mm: before.name_mm,
      pricing_mode: 1,
    });
    expect(reused.status).toBe(201);
  });

  it('an unknown or malformed id is 404 too', async () => {
    for (const id of [randomUUID(), 'not-a-uuid']) {
      expect((await post(ADMIN, `/services/${id}/archive`)).status).toBe(404);
    }
  });

  it('Scenario: The reach — a branch manager 403 company_scope_required, Ko Aung 403 forbidden; nothing written', async () => {
    const manager = await post(HNIN, `/services/${services.HAIR_WASH}/archive`);
    expect([manager.status, manager.body.code]).toStrictEqual([
      403,
      ErrorCode.COMPANY_SCOPE_REQUIRED,
    ]);
    const barber = await post(AUNG, `/services/${services.HAIR_WASH}/archive`);
    expect([barber.status, barber.body.code, barber.body.context]).toStrictEqual([
      403,
      ErrorCode.FORBIDDEN,
      { required: 'service.delete' },
    ]);
    expect((await detail(services.HAIR_WASH)).archived_at).toBeNull();
    expect(await newAudits('service.archive')).toHaveLength(0);
    expect(await newJobs()).toHaveLength(0);
  });
});

describe('Sell a service at a branch (tasks 6.1 / 6.2 · P2.SVC.06 · P2-RULE-12)', () => {
  it('Scenario: A shorter Haircut at B3 — B1 and B2 keep 30 minutes, the quote takes 25', async () => {
    const res = await sale(HNIN, services.HAIRCUT, branches.B3, 25);
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([]);
    const minutes = async (branch: string) =>
      (
        await t.prisma.branch_services.findFirstOrThrow({
          where: { service_id: services.HAIRCUT, branch_id: branch },
        })
      ).duration_minutes;
    expect([
      await minutes(branches.B1),
      await minutes(branches.B2),
      await minutes(branches.B3),
    ]).toStrictEqual([30, 30, 25]);
    expect(await quote()).toMatchObject({ unit_price_amount: 8000, duration_minutes: 25 });
  });

  it('Scenario: Hair wash no longer sold at B3 — status 0, the B3 picker and quote, B1 unchanged', async () => {
    expect((await sale(HNIN, services.HAIR_WASH, branches.B3, 10, false)).status).toBe(200);
    expect(
      (
        await t.prisma.branch_services.findFirstOrThrow({
          where: { service_id: services.HAIR_WASH, branch_id: branches.B3 },
        })
      ).status,
    ).toBe(0);
    expect(await pickerNames(branches.B3)).not.toContain('Hair wash');
    expect(await pickerNames(branches.B1, ADMIN)).toContain('Hair wash');
    expect(await quote(services.HAIR_WASH)).toMatchObject({
      sold: false,
      reason: ErrorCode.NOT_SOLD_HERE,
    });
  });

  it('Scenario: Sold again the next day — the same row is ACTIVE and B3 is unpriced', async () => {
    await sale(HNIN, services.HAIR_WASH, branches.B3, 10, false);
    const row = await t.prisma.branch_services.findFirstOrThrow({
      where: { service_id: services.HAIR_WASH, branch_id: branches.B3 },
    });
    t.clock?.set(new Date('2026-10-06T10:00:00+06:30'));
    expect((await sale(HNIN, services.HAIR_WASH, branches.B3, 10, true)).status).toBe(200);
    const again = await t.prisma.branch_services.findFirstOrThrow({
      where: { service_id: services.HAIR_WASH, branch_id: branches.B3 },
    });
    expect([again.id, again.status]).toStrictEqual([row.id, 1]);
    const listed = (await get(ADMIN, `/services?branch_id=${branches.B3}&status=0&status=1`)).body
      .items as { id: string; unpriced_branch_ids?: string[] }[];
    expect(
      listed.find((item) => item.id === services.HAIR_WASH)?.unpriced_branch_ids,
    ).toStrictEqual([branches.B3]);
  });

  it('Scenario: A branch twice — 400 validation and nothing written', async () => {
    const res = await put(HNIN, `/services/${services.HAIRCUT}/branches`, {
      items: [
        { branch_id: branches.B3, sold: true, duration_minutes: 25 },
        { branch_id: branches.B3, sold: false, duration_minutes: 25 },
      ],
    });
    expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
    expect(await newAudits('service.branches_set')).toHaveLength(0);
  });

  it('a body that changes nothing writes nothing — no audit row, no job, the row keeps updated_at', async () => {
    const before = await t.prisma.branch_services.findFirstOrThrow({
      where: { service_id: services.HAIRCUT, branch_id: branches.B3 },
    });
    const res = await sale(HNIN, services.HAIRCUT, branches.B3, before.duration_minutes);
    expect(res.status).toBe(200);
    expect(
      (
        await t.prisma.branch_services.findFirstOrThrow({
          where: { service_id: services.HAIRCUT, branch_id: branches.B3 },
        })
      ).updated_at,
    ).toStrictEqual(before.updated_at);
    expect(await newAudits('service.branches_set')).toHaveLength(0);
    expect(await newJobs()).toHaveLength(0);
  });

  it('a branch without a row gets one: Kids haircut sold at B1 and B2 beside B3 — 200 with branch_ids [B1, B2, B3]', async () => {
    const kids = await build.category({ name_mm: 'ကလေး', name_en: 'Kids', sort_order: 2 });
    const service = await build.service({
      category_id: kids,
      name_mm: 'ကလေးဆံပင်ညှပ်',
      name_en: 'Kids haircut',
      sold_at: [{ branch_id: branches.B3, duration_minutes: 20 }],
    });
    const res = await put(ADMIN, `/services/${service}/branches`, {
      items: [
        { branch_id: branches.B1, sold: true, duration_minutes: 20 },
        { branch_id: branches.B2, sold: true, duration_minutes: 20 },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.branch_ids).toStrictEqual([branches.B1, branches.B2, branches.B3]);
    const audits = await newAudits('service.branches_set');
    expect(audits.map((row) => row.branch_id).sort()).toStrictEqual(
      [branches.B1, branches.B2].sort(),
    );
  });

  it("Scenario: A Manager's duration change — one service.branches_set row for B3, 30 → 25", async () => {
    await sale(HNIN, services.HAIRCUT, branches.B3, 25);
    const [row, ...rest] = await newAudits('service.branches_set');
    expect(rest).toHaveLength(0);
    expect(row?.branch_id).toBe(branches.B3);
    expect(JSON.stringify(row?.before_data)).toContain('30');
    expect(JSON.stringify(row?.after_data)).toContain('25');
  });
});

describe("The branch sale switch reaches only the caller's branches (task 6.1 · P2-RULE-01 · ADR-012)", () => {
  it('Scenario: Ko Zaw touches B3 — 403 out_of_scope naming items[1].branch_id, B1 unchanged', async () => {
    const res = await put(ZAW, `/services/${services.HAIRCUT}/branches`, {
      items: [
        { branch_id: branches.B1, sold: true, duration_minutes: 25 },
        { branch_id: branches.B3, sold: true, duration_minutes: 25 },
      ],
    });
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.OUT_OF_SCOPE]);
    expect(res.body.errors).toStrictEqual([
      { field: 'items[1].branch_id', code: ErrorCode.OUT_OF_SCOPE },
    ]);
    expect(
      (
        await t.prisma.branch_services.findFirstOrThrow({
          where: { service_id: services.HAIRCUT, branch_id: branches.B1 },
        })
      ).duration_minutes,
    ).toBe(30);
    expect(await newAudits('service.branches_set')).toHaveLength(0);
    expect(await newJobs()).toHaveLength(0);
  });

  it('Scenario: A barber — 403 forbidden with the code', async () => {
    const res = await sale(AUNG, services.HAIRCUT, branches.B3, 25);
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      403,
      ErrorCode.FORBIDDEN,
      { required: 'service.update' },
    ]);
  });

  it('the Admin with a branch id of no branch — 403 out_of_scope naming the item', async () => {
    const res = await put(ADMIN, `/services/${services.HAIRCUT}/branches`, {
      items: [
        { branch_id: branches.B3, sold: true, duration_minutes: 25 },
        { branch_id: randomUUID(), sold: true, duration_minutes: 25 },
      ],
    });
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.OUT_OF_SCOPE]);
    expect(res.body.errors).toStrictEqual([
      { field: 'items[1].branch_id', code: ErrorCode.OUT_OF_SCOPE },
    ]);
  });

  it('an unknown service is 404', async () => {
    expect((await sale(ADMIN, randomUUID(), branches.B3, 25)).status).toBe(404);
  });
});

describe('The site event of the service writes (task 6.3 · API-PUB-03 · D-WEB-01)', () => {
  it('Scenario: B3 duration — one job with ["services", "branch:B3"]', async () => {
    await sale(HNIN, services.HAIRCUT, branches.B3, 25);
    expect(await newJobs()).toStrictEqual([{ tags: ['services', 'branch:B3'] }]);
  });

  it('un-selling Hair wash at B3 refreshes B3 alone: ["services", "branch:B3"]', async () => {
    await sale(HNIN, services.HAIR_WASH, branches.B3, 10, false);
    expect(await newJobs()).toStrictEqual([{ tags: ['services', 'branch:B3'] }]);
  });

  it('Scenario: A rename of a service sold everywhere — all three branches', async () => {
    const row = await detail(services.HAIRCUT);
    const res = await patch(ADMIN, `/services/${services.HAIRCUT}`, {
      name_en: 'Haircut!',
      expected_updated_at: row.updated_at,
    });
    expect(res.status).toBe(200);
    expect(await newJobs()).toStrictEqual([
      { tags: ['services', 'branch:B1', 'branch:B2', 'branch:B3'] },
    ]);
  });

  it('an unchanged edit raises nothing', async () => {
    const row = await detail(services.HAIRCUT);
    await patch(ADMIN, `/services/${services.HAIRCUT}`, {
      name_mm: row.name_mm,
      expected_updated_at: row.updated_at,
    });
    expect(await newJobs()).toHaveLength(0);
  });

  it('an archive raises one job with the branches where the service was sold', async () => {
    await post(ADMIN, `/services/${services.SHAVE}/archive`);
    expect(await newJobs()).toStrictEqual([
      { tags: ['services', 'branch:B1', 'branch:B2', 'branch:B3'] },
    ]);
  });

  it('Scenario: Hidden from the website on create — no job; shown — one job for its branches', async () => {
    const hidden = await post(ADMIN, '/services', {
      category_id: serviceCategories.SERVICES,
      name_mm: 'ကလေးဆံပင်ညှပ်',
      pricing_mode: 1,
      show_on_website: false,
      branches: [{ branch_id: branches.B3, sold: true, duration_minutes: 20 }],
    });
    expect(hidden.status).toBe(201);
    expect(await newJobs()).toHaveLength(0);
    const shown = await post(ADMIN, '/services', {
      category_id: serviceCategories.SERVICES,
      name_mm: 'ကလေးမုတ်ဆိတ်',
      pricing_mode: 1,
      show_on_website: true,
      branches: [{ branch_id: branches.B3, sold: true, duration_minutes: 20 }],
    });
    expect(shown.status).toBe(201);
    expect(await newJobs()).toStrictEqual([{ tags: ['services', 'branch:B3'] }]);
  });

  it('a category write raises none', async () => {
    const id = await build.category({ name_mm: 'ကလေး', name_en: 'Kids', sort_order: 2 });
    const listed = (await get(ADMIN, '/service-categories')).body.items as {
      id: string;
      updated_at: string;
    }[];
    const row = listed.find((item) => item.id === id);
    const res = await patch(ADMIN, `/service-categories/${id}`, {
      name_en: 'Kids!',
      expected_updated_at: row?.updated_at,
    });
    expect(res.status).toBe(200);
    expect(await newJobs()).toHaveLength(0);
  });

  it('Scenario: A refused write — Ko Zaw out of scope — no job', async () => {
    await put(ZAW, `/services/${services.HAIRCUT}/branches`, {
      items: [{ branch_id: branches.B3, sold: true, duration_minutes: 25 }],
    });
    expect(await newJobs()).toHaveLength(0);
  });
});
