import { randomUUID } from 'node:crypto';

import { ErrorCode, LocationType, SaleItemLineType, VisitStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Eligibility } from '../src/modules/catalog/index.js';
import { homeAllowed, homeServiceSettings } from './builders/home-service.js';
import { homeVisit } from './builders/home-visit.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-home-service-visits tasks 1.5 and 3.3 – 3.4 (tests first — P4-RULE-04 · P2-RULE-06 · D-SVC-06 · D-EMP-05): the
// boundaries of `Eligibility.isHomeAllowed` (the cases `transport-line-writer.int.test.ts` lacks) and the visits spec "On a HOME
// visit the performer must be allowed at home for each service, or the line is refused". Monday 05/Oct/2026 10:00 AM at B3.
const { branches, employees, services } = FIXTURE_IDS;
const AUNG = 'E004';
const MIN = 'E005';

let s: SeededApp;
let api: WalkinHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  api = walkinHttp(s);
  await homeServiceSettings(s, { b3: 6000 });
  await homeAllowed(s, 'E004', 'HAIRCUT');
});
afterAll(() => s.close());

const allowed = (employee: string, service: string, date = '2026-10-05') =>
  s.app.get(Eligibility).isHomeAllowed(s.prisma, {
    employee_id: employee,
    branch_id: branches.B3,
    service_id: service,
    date,
  });
/** Ko Aung's Haircut row at B3 (the fixture row, changed by `homeAllowed`). */
const aungHaircutRow = () =>
  s.prisma.employee_service_eligibilities.findFirstOrThrow({
    where: {
      employee_id: employees.E004,
      branch_id: branches.B3,
      service_id: services.HAIRCUT,
      archived_at: null,
    },
  });
const window = (from: string, to: string | null) => homeAllowed(s, 'E004', 'HAIRCUT', { from, to });

describe('Eligibility.isHomeAllowed — the boundaries (task 1.5 · R6 · P2-RULE-06)', () => {
  it('Scenario: Ko Aung Haircut true, Ko Aung Shave false, Ko Min Haircut false, a barber with no row false', async () => {
    expect(await allowed(employees.E004, services.HAIRCUT)).toBe(true);
    expect(await allowed(employees.E004, services.SHAVE)).toBe(false);
    expect(await allowed(employees.E005, services.HAIRCUT)).toBe(false);
    expect(await allowed(employees.E009, services.HAIRCUT)).toBe(false);
  });

  it('Scenario: a row ending 2026-10-04 is false for 05/Oct and true for 04/Oct; ending 2026-10-05 it is true for 05/Oct', async () => {
    await window('2026-09-01', '2026-10-04');
    expect(await allowed(employees.E004, services.HAIRCUT, '2026-10-05')).toBe(false);
    expect(await allowed(employees.E004, services.HAIRCUT, '2026-10-04')).toBe(true);
    await window('2026-09-01', '2026-10-05');
    expect(await allowed(employees.E004, services.HAIRCUT, '2026-10-05')).toBe(true);
    await window('2026-09-01', null);
  });

  it('Scenario: a row starting 2026-10-05 is false for 04/Oct and true for 05/Oct', async () => {
    await window('2026-10-05', null);
    expect(await allowed(employees.E004, services.HAIRCUT, '2026-10-04')).toBe(false);
    expect(await allowed(employees.E004, services.HAIRCUT, '2026-10-05')).toBe(true);
    await window('2026-09-01', null);
  });
});

describe('On a HOME visit the performer must be allowed at home for each service (R6 · P4-RULE-04 · task 3.3 / 3.4)', () => {
  const saleOf = async (id: string) => (await api.get(AUNG, `/sales/${id}`)).body;
  const lines = (sale: { items: { line_type: number }[] }) => sale.items.map((i) => i.line_type);

  it('Scenario: Ko Min cannot do Haircut at home — 422 not_eligible, the sale keeps the fee only, 6,000', async () => {
    const visit = await homeVisit(s, api, MIN);
    const res = await api.post(MIN, `/sales/${visit.sale.id}/items`, {
      line_type: 1,
      service_id: services.HAIRCUT,
    });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_ELIGIBLE]);
    const sale = (await api.get(MIN, `/sales/${visit.sale.id}`)).body;
    expect([lines(sale), sale.total_amount]).toStrictEqual([
      [SaleItemLineType.TRANSPORT_FEE],
      6000,
    ]);
  });

  it('Scenario: Ko Aung can do Haircut but not Shave at home — Shave 422 and unchanged, then Haircut 200 with 8,000', async () => {
    const visit = await homeVisit(s, api, AUNG);
    const shave = await api.post(AUNG, `/sales/${visit.sale.id}/items`, {
      line_type: 1,
      service_id: services.SHAVE,
    });
    expect([shave.status, shave.body.code]).toStrictEqual([422, ErrorCode.NOT_ELIGIBLE]);
    expect((await saleOf(visit.sale.id)).total_amount).toBe(6000);
    const haircut = await api.post(AUNG, `/sales/${visit.sale.id}/items`, {
      line_type: 1,
      service_id: services.HAIRCUT,
    });
    expect(haircut.status).toBe(200);
    expect(
      (await saleOf(visit.sale.id)).items.map(
        (i: { unit_price_amount: number }) => i.unit_price_amount,
      ),
    ).toStrictEqual([8000, 6000]);
  });

  it('Scenario: A refused item rolls the START back — no visit, no sale, no lines, no STARTED visit of Ko Aung', async () => {
    const started = () =>
      s.prisma.visits.count({
        where: { performed_by_employee_id: employees.E004, status: VisitStatus.STARTED },
      });
    const before = {
      visits: await s.prisma.visits.count(),
      sales: await s.prisma.sales.count(),
      items: await s.prisma.sale_items.count(),
      started: await started(),
    };
    const res = await api.post(
      AUNG,
      '/visits',
      {
        branch_id: branches.B3,
        location_type: LocationType.HOME,
        home_address: 'No. 7, Test Lane, Yangon',
        items: [{ service_id: services.HAIRCUT }, { service_id: services.SHAVE }],
      },
      randomUUID(),
    );
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_ELIGIBLE]);
    expect({
      visits: await s.prisma.visits.count(),
      sales: await s.prisma.sales.count(),
      items: await s.prisma.sale_items.count(),
      started: await started(),
    }).toStrictEqual(before);
  });

  it('Scenario: the row is judged on the service day — ending 04/Oct is 422, ending 05/Oct is 200 with 8,000', async () => {
    const visit = await homeVisit(s, api, AUNG);
    const add = () =>
      api.post(AUNG, `/sales/${visit.sale.id}/items`, {
        line_type: 1,
        service_id: services.HAIRCUT,
      });
    await window('2026-09-01', '2026-10-04');
    expect((await add()).body.code).toBe(ErrorCode.NOT_ELIGIBLE);
    await window('2026-09-01', '2026-10-05');
    const ok = await add();
    expect(ok.status).toBe(200);
    expect((await saleOf(visit.sale.id)).items[0]?.unit_price_amount).toBe(8000);
    await window('2026-09-01', null);
    expect((await aungHaircutRow()).effective_to).toBeNull();
  });

  it('Scenario: a shop visit keeps the warning — Ko Min Shave un-ticked from 05/Oct is 200, 3,000, warnings not_eligible', async () => {
    const shop = await api.start(MIN, []);
    const row = await s.prisma.employee_service_eligibilities.findFirstOrThrow({
      where: { employee_id: employees.E005, branch_id: branches.B3, service_id: services.SHAVE },
    });
    await s.prisma.employee_service_eligibilities.update({
      where: { id: row.id },
      data: { effective_to: new Date('2026-10-04T00:00:00Z') },
    });
    const res = await api.post(MIN, `/sales/${shop.sale.id}/items`, {
      line_type: 1,
      service_id: services.SHAVE,
    });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([
      { code: 'not_eligible', params: { service_id: services.SHAVE } },
    ]);
    expect(res.body.items[0].unit_price_amount).toBe(3000);
  });
});
