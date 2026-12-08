import { Injectable } from '@nestjs/common';
import type { BusinessDate } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CommissionPlanReads } from '../../commission/index.js';
import { PeopleDirectory } from '../../people/index.js';
import type { FingerprintInputs } from '../calc/fingerprint.js';
import type { Category, EngineInput, SavedWork } from '../calc/payroll-engine.js';
import {
  type AttendanceExceptionRow,
  type AttendanceRecordRow,
  type LeaveRow,
  type RefundItemRow,
  type SaleServiceLine,
  type ShiftRow,
} from '../inputs/payroll-input-ports.js';
import { PAYROLL_PAGE, readAllPages } from '../inputs/payroll-input-limits.js';
import { PayrollInputRegistry } from '../inputs/payroll-input-registry.js';
import { PayrollCalcRepository } from '../repositories/payroll-calc.repository.js';
import { PayrollRunsRepository } from '../repositories/payroll-runs.repository.js';
import { SalaryReads, type SalaryReadRow } from '../salaries/salary-reads.js';

// The inputs of one Calculate (design D3 step 4 · D5): each read is one set-based statement for all employees
// (the sales lines and refund items in key-ordered pages, `PAYROLL_PAGE` rows a page, up to
// `PAYROLL_INPUT_ROW_CEILING`). `fingerprintInputs` hashes these same rows, so the stale read of task 4.13 and
// finalize use the same loader.

export interface LoadedInputs {
  readonly period: { readonly start: BusinessDate; readonly end: BusinessDate };
  readonly now: Date;
  readonly categories: ReadonlyMap<number, Category>;
  readonly salaries: readonly SalaryReadRow[];
  readonly assignments: EngineInput['assignments'];
  readonly lines: readonly SaleServiceLine[];
  readonly refunds: readonly RefundItemRow[];
  readonly originals: EngineInput['originals'];
  readonly reversed: ReadonlySet<string>;
  readonly exceptions: readonly AttendanceExceptionRow[];
  readonly records: readonly AttendanceRecordRow[];
  readonly shifts: readonly ShiftRow[];
  readonly leaves: readonly LeaveRow[];
  readonly carry: ReadonlyMap<string, bigint>;
  readonly statuses: ReadonlyMap<string, number>;
  readonly frozen_run_ids: readonly string[];
}

@Injectable()
export class PayrollCalcInputs {
  constructor(
    private readonly registry: PayrollInputRegistry,
    private readonly repository: PayrollCalcRepository,
    private readonly runs: PayrollRunsRepository,
    private readonly salaries: SalaryReads,
    private readonly commission: CommissionPlanReads,
    private readonly people: PeopleDirectory,
  ) {}

  /** `runId` is the run being calculated: its own old REVERSAL lines do not mark a refund as reversed. */
  async load(
    tx: Tx,
    input: { companyId: string; runId: string; start: BusinessDate; end: BusinessDate; now: Date },
    saved: SavedWork,
  ): Promise<LoadedInputs> {
    const { start, end, now } = input;
    const range = { from: start, to: end };
    const { sales, attendance, schedule, leave } = this.registry;
    const lines = await readAllPages(
      (cursor) => sales.serviceLines(tx, { ...range, cursor, limit: PAYROLL_PAGE, cutoff: now }),
      'payroll service lines',
    );
    const refunds = await readAllPages(
      (cursor) => sales.refundItems(tx, { ...range, cursor, limit: PAYROLL_PAGE }),
      'payroll refund items',
    );
    const originals = await this.runs.frozenEarnLines(
      tx,
      refunds.map((refund) => refund.sale_item_id),
    );
    const reversed = await this.runs.reversedRefundItemIds(
      tx,
      refunds.map((refund) => refund.refund_item_id),
      input.runId,
    );
    const [exceptions, records, shifts, leaves] = [
      await attendance.exceptions(tx, range),
      await attendance.records(tx, range),
      await schedule.shifts(tx, range),
      await leave.leaves(tx, range),
    ];
    const assignments = await this.commission.assignmentsInPeriod(tx, range);
    const carry = await this.repository.reversalOutstanding(tx, input.companyId);
    const salaryEmployees = await this.repository.salaryEmployeeIds(tx, { start, end });
    const salaries = await this.salaries.overlapping(tx, {
      employee_ids: salaryEmployees,
      ...range,
    });
    const named = new Set<string>([
      ...salaryEmployees,
      ...assignments.map((row) => row.employee_id),
      ...lines.map((row) => row.employee_id),
      ...exceptions.map((row) => row.employee_id),
      ...records.map((row) => row.employee_id),
      ...originals.map((row) => row.employee_id),
      ...carry.keys(),
      ...saved.manual.map((row) => row.employee_id),
    ]);
    const states = await this.people.employeeStates(tx, [...named]);
    return {
      period: { start, end },
      now,
      categories: await this.repository.systemCategories(tx, input.companyId),
      salaries,
      assignments,
      lines,
      refunds,
      originals,
      reversed,
      exceptions,
      records,
      shifts,
      leaves,
      carry,
      statuses: new Map(states.map((row) => [row.id, row.status])),
      frozen_run_ids: await this.repository.frozenRunIds(tx, input.companyId),
    };
  }
}

/** The engine's input from the loaded rows (the exceptions of type 1 – 3 with status 1 or 3 are the port's). */
export function engineInput(loaded: LoadedInputs, saved: SavedWork): EngineInput {
  return {
    period: loaded.period,
    categories: loaded.categories,
    salaries: loaded.salaries,
    assignments: loaded.assignments,
    lines: loaded.lines,
    refunds: loaded.refunds,
    originals: loaded.originals,
    reversed: loaded.reversed,
    attendance_employees: new Set([
      ...loaded.exceptions.map((row) => row.employee_id),
      ...loaded.records.map((row) => row.employee_id),
    ]),
    carry: loaded.carry,
    statuses: loaded.statuses,
    saved,
  };
}

/**
 * The ten groups of the fingerprint (P5-RULE-09 (c)): `sales` is the lines without the refunded amount, which is
 * part of `refunds` (a refund after Calculate changes `refunds` only). `receivables` waits for part 2 (task 4.5);
 * `settings` is the snapshot's settings. `payments` are not an input.
 */
export function fingerprintInputs(
  loaded: LoadedInputs,
  settings: Record<string, unknown>,
): FingerprintInputs {
  return {
    sales: loaded.lines.map(({ refunded_amount: _refunded, sale_item_id, ...rest }) => ({
      id: sale_item_id,
      ...rest,
    })),
    refunds: {
      items: loaded.refunds.map(({ refund_item_id, ...rest }) => ({ id: refund_item_id, ...rest })),
      lines: loaded.lines
        .filter((line) => line.refunded_amount > 0n)
        .map((line) => ({ id: line.sale_item_id, refunded_amount: line.refunded_amount })),
    },
    attendance: { exceptions: loaded.exceptions, records: loaded.records },
    leaves: loaded.leaves,
    shifts: loaded.shifts,
    salaries: loaded.salaries,
    assignments: loaded.assignments,
    receivables: [],
    settings,
    runs: loaded.frozen_run_ids,
  };
}
