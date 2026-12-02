import { type Mmk, AllocationBasis, moneyToWire, sumMoney } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type AllocationBranchInput, allocate } from './allocate.js';

// add-payroll-runs task 1.9 — the scenarios of "Each entry has a branch-allocation preview" (owner RN5 = A).

const mmk = (value: number): Mmk => BigInt(value) as Mmk;
const branch = (
  code: string,
  members: Partial<Omit<AllocationBranchInput, 'branch_id' | 'code'>> = {},
): AllocationBranchInput => ({
  branch_id: `id-${code}`,
  code,
  earn_commission: 0n,
  attendance_minutes: 0n,
  scheduled_minutes: 0n,
  manual_share: 0n,
  ...members,
});
const primary = (code: string) => ({ branch_id: `id-${code}`, code });
const rowsOf = (result: ReturnType<typeof allocate>) =>
  result.rows.map((row) => [row.branch_id, moneyToWire(row.allocated_gross_amount), row.ratio]);

describe('allocate (task 1.9)', () => {
  it('one branch: the whole gross, ratio 1.0000', () => {
    const result = allocate(
      {
        gross: mmk(304_050),
        commission_amount: mmk(4_050),
        branches: [branch('B3', { earn_commission: 4_050n, attendance_minutes: 9_000n })],
        primary_branch: primary('B3'),
      },
      AllocationBasis.ATTENDANCE_HOURS,
    );
    expect(result.snapshot).toBe(false);
    expect(result.basis).toBe(AllocationBasis.ATTENDANCE_HOURS);
    expect(rowsOf(result)).toStrictEqual([['id-B3', 304_050, '1.0000']]);
  });

  it('manual percent 50 / 50 with commission by sale branch: 300,900 / 301,200', () => {
    const result = allocate(
      {
        gross: mmk(602_100),
        commission_amount: mmk(2_100),
        branches: [
          branch('B1', { earn_commission: 900n, manual_share: 50n }),
          branch('B3', { earn_commission: 1_200n, manual_share: 50n }),
        ],
        primary_branch: primary('B1'),
      },
      AllocationBasis.MANUAL_PERCENT,
    );
    expect(rowsOf(result)).toStrictEqual([
      ['id-B1', 300_900, '0.4998'],
      ['id-B3', 301_200, '0.5002'],
    ]);
  });

  it('a MANUAL COMMISSION earning of 1,000 follows the EARN lines: 429 / 571', () => {
    const result = allocate(
      {
        gross: mmk(603_100),
        commission_amount: mmk(3_100), // the AUTO 2,100 and the MANUAL 1,000
        branches: [
          branch('B1', { earn_commission: 900n, manual_share: 50n }),
          branch('B3', { earn_commission: 1_200n, manual_share: 50n }),
        ],
        primary_branch: primary('B1'),
      },
      AllocationBasis.MANUAL_PERCENT,
    );
    expect(rowsOf(result)).toStrictEqual([
      ['id-B1', 301_329, '0.4996'],
      ['id-B3', 301_771, '0.5004'],
    ]);
  });

  it('the same earning with no EARN line belongs to the rest: 200,500 / 200,500', () => {
    const result = allocate(
      {
        gross: mmk(401_000),
        commission_amount: mmk(1_000),
        branches: [branch('B1', { manual_share: 50n }), branch('B3', { manual_share: 50n })],
        primary_branch: primary('B1'),
      },
      AllocationBasis.MANUAL_PERCENT,
    );
    expect(rowsOf(result)).toStrictEqual([
      ['id-B1', 200_500, '0.5000'],
      ['id-B3', 200_500, '0.5000'],
    ]);
  });

  it('attendance minutes: the remainder goes to the first branch code, the last ratio absorbs', () => {
    const result = allocate(
      {
        gross: mmk(100_000),
        commission_amount: 0n as Mmk,
        // given out of order on purpose — rows and ties follow the branch code
        branches: [
          branch('B3', { attendance_minutes: 60n }),
          branch('B1', { attendance_minutes: 60n }),
          branch('B2', { attendance_minutes: 60n }),
        ],
        primary_branch: primary('B1'),
      },
      AllocationBasis.ATTENDANCE_HOURS,
    );
    expect(rowsOf(result)).toStrictEqual([
      ['id-B1', 33_334, '0.3333'],
      ['id-B2', 33_333, '0.3333'],
      ['id-B3', 33_333, '0.3334'],
    ]);
  });

  it('scheduled hours use the shift minutes', () => {
    const result = allocate(
      {
        gross: mmk(90_000),
        commission_amount: 0n as Mmk,
        branches: [
          branch('B1', { scheduled_minutes: 120n, attendance_minutes: 999n }),
          branch('B2', { scheduled_minutes: 60n }),
        ],
        primary_branch: primary('B1'),
      },
      AllocationBasis.SCHEDULED_HOURS,
    );
    expect(result.basis).toBe(AllocationBasis.SCHEDULED_HOURS);
    expect(rowsOf(result)).toStrictEqual([
      ['id-B1', 60_000, '0.6667'],
      ['id-B2', 30_000, '0.3333'],
    ]);
  });

  it('no minutes: basis 4 and one row at the primary branch', () => {
    const result = allocate(
      {
        gross: mmk(250_000),
        commission_amount: 0n as Mmk,
        branches: [],
        primary_branch: primary('B3'),
      },
      AllocationBasis.ATTENDANCE_HOURS,
    );
    expect(result.basis).toBe(AllocationBasis.PRIMARY_BRANCH);
    expect(rowsOf(result)).toStrictEqual([['id-B3', 250_000, '1.0000']]);
  });

  it('gross 0: no rows', () => {
    const result = allocate(
      {
        gross: 0n as Mmk,
        commission_amount: 0n as Mmk,
        branches: [branch('B1', { attendance_minutes: 60n })],
        primary_branch: primary('B1'),
      },
      AllocationBasis.ATTENDANCE_HOURS,
    );
    expect(result.rows).toStrictEqual([]);
  });

  it('a branch with 0 allocated gets no row, and the amounts always add up to the gross', () => {
    const result = allocate(
      {
        gross: mmk(1),
        commission_amount: 0n as Mmk,
        branches: [
          branch('B1', { attendance_minutes: 1n }),
          branch('B2', { attendance_minutes: 1n }),
          branch('B3', { attendance_minutes: 1n }),
        ],
        primary_branch: primary('B1'),
      },
      AllocationBasis.ATTENDANCE_HOURS,
    );
    expect(rowsOf(result)).toStrictEqual([['id-B1', 1, '1.0000']]);
  });

  it('the ratios add up to 1.0000 over many shapes', () => {
    for (const gross of [7, 1_001, 99_999, 123_457]) {
      const result = allocate(
        {
          gross: mmk(gross),
          commission_amount: 0n as Mmk,
          branches: [
            branch('B1', { attendance_minutes: 7n }),
            branch('B2', { attendance_minutes: 11n }),
            branch('B3', { attendance_minutes: 13n }),
          ],
          primary_branch: primary('B1'),
        },
        AllocationBasis.ATTENDANCE_HOURS,
      );
      const total = result.rows.reduce(
        (sum, row) => sumMoney([sum, row.allocated_gross_amount]),
        0n as Mmk,
      );
      const ratios = result.rows.reduce((sum, row) => sum + Number(row.ratio.replace('.', '')), 0);
      expect([total, ratios]).toStrictEqual([BigInt(gross), 10_000]);
    }
  });
});
