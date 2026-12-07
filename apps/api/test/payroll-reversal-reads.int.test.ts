import { randomUUID } from 'node:crypto';

import { CommissionResultLineKind, PayrollRunStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PayrollRunsRepository } from '../src/modules/payroll/repositories/payroll-runs.repository.js';
import {
  buildAssignment,
  buildCommissionPlan,
  buildCommissionResult,
  buildFinalizedRun,
  buildSaleLine,
} from './builders/commission.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-payroll-runs task 3.8 — the two reads behind the REVERSAL rule (P5-RULE-02 · D-COM-04): the EARN lines
// that sit in a FINALIZED / PUBLISHED / PAID run (a CALCULATED or DRAFT run's are not originals), and the refund
// items another run already reversed (`commission_result_lines_one_reversal`; the run being recalculated is
// not counted against itself). Fresh database: frozen runs would refuse other tests.
const { B3 } = FIXTURE_IDS.branches;

let s: SeededApp;
let run: TransactionRunner;
let repository: PayrollRunsRepository;
const ids: Record<string, string> = {};

const earn = (resultId: string, itemId: string, branch: string) =>
  s.prisma.commission_result_lines.create({
    data: {
      id: randomUUID(),
      commission_result_id: resultId,
      kind: CommissionResultLineKind.EARN,
      sale_item_id: itemId,
      branch_id: branch,
      base_amount: 10_000n,
      rate_percent: '15.0441',
      commission_amount: 1_504n,
    },
  });

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  run = s.app.get(TransactionRunner);
  repository = s.app.get(PayrollRunsRepository);
  const { planId } = await buildCommissionPlan(s.prisma);
  ids.assignment = await buildAssignment(s.prisma, {
    employee: 'E004',
    plan: planId,
    from: '2026-09-01',
  });
  const frozen = await buildSaleLine(s.prisma, {
    branch: B3,
    employee: 'E004',
    amount: 10_000,
    refund: 4_000,
  });
  const working = await buildSaleLine(s.prisma, { branch: B3, employee: 'E004', amount: 8_000 });
  ids.frozenItem = frozen.itemId;
  ids.workingItem = working.itemId;
  ids.refundItem = frozen.refundItemId ?? '';
  // September is FINALIZED with the EARN of the frozen line; the October run is CALCULATED with the other one.
  const september = await buildFinalizedRun(s.prisma, { status: PayrollRunStatus.FINALIZED });
  ids.october = await buildFinalizedRun(s.prisma, {
    start: '2026-10-01',
    end: '2026-10-31',
    status: PayrollRunStatus.CALCULATED,
  });
  const septResult = await buildCommissionResult(s.prisma, {
    run: september,
    employee: 'E004',
    assignment: ids.assignment,
  });
  const octResult = await buildCommissionResult(s.prisma, {
    run: ids.october,
    employee: 'E004',
    assignment: ids.assignment,
  });
  ids.septResult = septResult;
  await earn(septResult, frozen.itemId, B3);
  await earn(octResult, working.itemId, B3);
});
afterAll(() => s.close());

describe('add-payroll-runs · PayrollRunsRepository.frozenEarnLines', () => {
  it('returns the EARN line of the frozen run with its assignment, branch, stored rate and calculated_at', async () => {
    const rows = await run.run((tx) =>
      repository.frozenEarnLines(tx, [ids.frozenItem ?? '', ids.workingItem ?? '']),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sale_item_id: ids.frozenItem,
      employee_commission_plan_id: ids.assignment,
      employee_id: FIXTURE_IDS.employees.E004,
      branch_id: B3,
      rate_percent: '15.0441',
    });
    expect(rows[0]?.run_calculated_at).toStrictEqual(new Date('2026-10-02T10:00:00+06:30'));
  });

  it('an empty id list is no statement and no rows', async () => {
    expect(await run.run((tx) => repository.frozenEarnLines(tx, []))).toStrictEqual([]);
  });
});

describe('add-payroll-runs · PayrollRunsRepository.reversedRefundItemIds', () => {
  it('a refund item with a REVERSAL line in another run is reported; in the run named it is not', async () => {
    const reverse = await s.prisma.commission_result_lines.findFirstOrThrow({
      where: { sale_item_id: ids.frozenItem },
      select: { id: true },
    });
    await s.prisma.commission_result_lines.create({
      data: {
        id: randomUUID(),
        commission_result_id: ids.septResult ?? '',
        kind: CommissionResultLineKind.REVERSAL,
        refund_item_id: ids.refundItem ?? '',
        original_line_id: reverse.id,
        branch_id: B3,
        base_amount: -4_000n,
        rate_percent: '15.0441',
        commission_amount: -602n,
      },
    });
    const ofOctober = await run.run((tx) =>
      repository.reversedRefundItemIds(tx, [ids.refundItem ?? ''], ids.october ?? ''),
    );
    expect([...ofOctober]).toStrictEqual([ids.refundItem]);
    const september = await s.prisma.commission_results.findFirstOrThrow({
      where: { id: ids.septResult },
      select: { payroll_run_id: true },
    });
    const ofSeptember = await run.run((tx) =>
      repository.reversedRefundItemIds(tx, [ids.refundItem ?? ''], september.payroll_run_id),
    );
    expect(ofSeptember.size).toBe(0);
  });

  it('an empty id list gives an empty set', async () => {
    expect(
      (await run.run((tx) => repository.reversedRefundItemIds(tx, [], ids.october ?? ''))).size,
    ).toBe(0);
  });
});
