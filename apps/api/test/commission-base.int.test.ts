import { SaleItemLineType, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CommissionRegistry, type CommissionableRequest } from '../src/modules/commission/index.js';
import { buildSaleLine } from './builders/commission.js';
import { expectQueryCount } from './helpers/query-count.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 4.1 — spec "Preview base — commissionable service sales" (P5.CMS.01 · P5-RULE-02 ·
// D-COM-02 · D-COM-03), on real tables through the `CommissionableSales` port that `sales` registers. A finished
// sale cannot lose its lines (`finished_immutable`), so the rows are never cleaned: each scenario reads its own
// employee or its own months, and no scenario adds a row to another's window.
const { branches, employees } = FIXTURE_IDS;
let t: SeededApp;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
});
afterAll(async () => {
  await t.close();
});

const at = (day: string, time = '12:00:00') => new Date(`${day}T${time}+06:30`);
const line = (
  employee: 'E001' | 'E003' | 'E004' | 'E005' | 'E006' | 'E007' | 'E008' | 'E009',
  amount: number,
  day: string,
  more: Partial<Parameters<typeof buildSaleLine>[1]> = {},
) =>
  buildSaleLine(t.prisma, {
    branch: branches.B3,
    employee,
    amount,
    finishedAt: at(day),
    ...more,
  });

const ask = async (
  employee: keyof typeof employees,
  from: string,
  to: string,
  more: Partial<CommissionableRequest> = {},
): Promise<bigint> => {
  const request = {
    key: 'r',
    employee_id: employees[employee],
    branch_id: null,
    from,
    to,
    ...more,
  };
  const result = await t.app.get(CommissionRegistry).sales.base(t.prisma, [request]);
  return result.get('r') ?? -1n;
};

describe('add-commission-plans · commission · Preview base', () => {
  it('Scenario: September at B3 — Ko Min 27,000 and Ko Aung 32,000 in one statement', async () => {
    await line('E005', 8_000, '2026-09-01');
    await line('E005', 8_000, '2026-09-14');
    await line('E005', 3_000, '2026-09-14');
    await line('E005', 8_000, '2026-09-25');
    await line('E004', 10_000, '2026-09-07');
    await line('E004', 10_000, '2026-09-21');
    await line('E004', 10_000, '2026-09-28');
    await line('E004', 3_000, '2026-09-28', { refund: 3_000 }); // the Shave, refunded on 29/Sep
    await line('E004', 2_000, '2026-09-28');
    const requests: CommissionableRequest[] = [
      {
        key: 'min',
        employee_id: employees.E005,
        branch_id: null,
        from: '2026-09-01',
        to: '2026-09-30',
      },
      {
        key: 'aung',
        employee_id: employees.E004,
        branch_id: null,
        from: '2026-09-01',
        to: '2026-09-30',
      },
    ];
    const port = t.app.get(CommissionRegistry).sales;
    const { count } = await expectQueryCount(() => port.base(t.prisma, requests), 1);
    expect(count).toBe(1);
    const bases = await port.base(t.prisma, requests);
    expect(bases.get('min')).toBe(27_000n);
    expect(bases.get('aung')).toBe(32_000n);
  });

  it('Scenario: What does not count — only the Haircut line grows the base by 10,000', async () => {
    await line('E007', 10_000, '2026-08-10');
    await line('E007', 3_000, '2026-08-10', { lineType: SaleItemLineType.TRANSPORT_FEE });
    await line('E007', 5_000, '2026-08-10', { lineType: SaleItemLineType.PRODUCT });
    await line('E007', 10_000, '2026-08-10', { status: SaleStatus.OPEN });
    await line('E007', 10_000, '2026-08-10', { status: SaleStatus.CANCELLED });
    await line('E007', 10_000, '2026-08-10', { removed: true });
    expect(await ask('E007', '2026-08-01', '2026-08-31')).toBe(10_000n);
  });

  it('Scenario: Refunds reduce the line — 10,000 − 4,000 = 6,000 and a full refund is 0, never negative', async () => {
    await line('E008', 10_000, '2026-07-10', { refund: 4_000 });
    expect(await ask('E008', '2026-07-01', '2026-07-31')).toBe(6_000n);
    await line('E008', 10_000, '2026-07-11', { refund: 10_000 });
    expect(await ask('E008', '2026-07-01', '2026-07-31')).toBe(6_000n);
  });

  it('Scenario: Discounted line — 10,000 with a 2,000 discount counts 8,000', async () => {
    await line('E009', 10_000, '2026-06-10', { discount: 2_000 });
    expect(await ask('E009', '2026-06-01', '2026-06-30')).toBe(8_000n);
  });

  it('Scenario: Effective performer — the PERFORMER adjustment moves 8,000 to the new barber', async () => {
    await line('E001', 8_000, '2026-05-25', { performerAdjustment: 'E003' });
    expect(await ask('E001', '2026-05-01', '2026-05-31')).toBe(0n);
    expect(await ask('E003', '2026-05-01', '2026-05-31')).toBe(8_000n);
  });

  it('Scenario: Branch scope — an all-branch request adds the branches, a branch request counts one', async () => {
    await line('E006', 6_000, '2026-04-10', { branch: branches.B1, branchCode: 'B1' });
    await line('E006', 8_000, '2026-04-10');
    expect(await ask('E006', '2026-04-01', '2026-04-30')).toBe(14_000n);
    expect(await ask('E006', '2026-04-01', '2026-04-30', { branch_id: branches.B1 })).toBe(6_000n);
    expect(await ask('E006', '2026-04-01', '2026-04-30', { branch_id: branches.B3 })).toBe(8_000n);
  });

  it('Scenario: The window is the business date — 20/Sep 11:59 PM counts, 21/Sep 12:01 AM does not', async () => {
    await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E003',
      amount: 10_000,
      finishedAt: at('2026-03-20', '23:59:00'),
    });
    await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E003',
      amount: 10_000,
      finishedAt: at('2026-03-21', '00:01:00'),
    });
    expect(await ask('E003', '2026-03-01', '2026-03-20')).toBe(10_000n);
    expect(await ask('E003', '2026-03-21', '2026-03-31')).toBe(10_000n);
  });

  it('Scenario: the before bound is on finished_at — only sales finished before the instant count', async () => {
    await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E003',
      amount: 5_000,
      finishedAt: at('2026-02-10', '10:00:00'),
    });
    await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E003',
      amount: 7_000,
      finishedAt: at('2026-02-10', '15:00:00'),
    });
    expect(await ask('E003', '2026-02-01', '2026-02-28')).toBe(12_000n);
    expect(
      await ask('E003', '2026-02-01', '2026-02-28', { before: at('2026-02-10', '12:00:00') }),
    ).toBe(5_000n);
  });

  it('Scenario: an empty request list sends no statement and answers an empty map', async () => {
    const port = t.app.get(CommissionRegistry).sales;
    const { count } = await expectQueryCount(() => port.base(t.prisma, []), 0);
    expect(count).toBe(0);
    expect((await port.base(t.prisma, [])).size).toBe(0);
  });

  it('Scenario: a request without sales answers 0, not a missing key', async () => {
    expect(await ask('E008', '2025-01-01', '2025-01-31')).toBe(0n);
  });
});
