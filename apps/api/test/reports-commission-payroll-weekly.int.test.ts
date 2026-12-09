import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildPayrollRun } from './builders/payroll-calc.js';
import { buildEntry } from './builders/report-ops-payroll.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-reports-operations task 6.1 (last scenario) — a run of another period type is placed in the month of its
// `period_end` (design D3 item 2 · owner OP-M1 = A part b): a WEEKLY run of 28/Sep – 04/Oct, FINALIZED, belongs to
// October, so September has no final run (provisional) and October has one (final). Own file: runs of one company
// may not overlap, and RUN-SEP of the main file would.
let t: SeededApp;

beforeAll(async () => {
  t = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
  const weekly = await buildPayrollRun(t.prisma, {
    start: '2026-09-28',
    end: '2026-10-04',
    status: 3,
    calculatedAt: new Date('2026-10-05T09:00:00+06:30'),
  });
  await buildEntry(t.prisma, { run: weekly, employee: 'E005', basic: 60_000, gross: 60_000 });
}, 90_000);
afterAll(() => t.close());

describe('add-reports-operations · reports-dashboards · Report ⑦ places a run in the month of its period_end', () => {
  it('Scenario: a WEEKLY run ending on 04/Oct is October’s final row, September is provisional', async () => {
    const { cookie } = await t.signIn('E001');
    const res = await t.http
      .get('/api/v1/reports/commission-payroll?from=2026-09-01&to=2026-10-05')
      .set('Cookie', cookie);
    expect(res.status).toBe(200);
    const rows: Record<string, unknown>[] = res.body.detail.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      month: '2026-10',
      run_status: 3,
      provisional: false,
      gross: 60_000,
    });
    expect((rows[0]?.employee as { id: string }).id).toBe(FIXTURE_IDS.employees.E005);
    expect(res.body.flags).toStrictEqual([{ code: 'provisional_months', count: 1 }]);
    const metric = (key: string) =>
      res.body.summary.find((entry: { key: string }) => entry.key === key)?.value;
    expect(metric('gross_amount')).toBe(60_000);
  });
});
