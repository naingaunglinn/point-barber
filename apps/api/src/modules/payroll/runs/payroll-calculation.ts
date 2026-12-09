import { Injectable } from '@nestjs/common';
import {
  type Mmk,
  type PayrollWarning,
  PayrollRunStatus,
  businessDateOf,
  moneyToWire,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Audit, SettingsReader } from '../../platform/index.js';
import { fingerprint } from '../calc/fingerprint.js';
import { type EngineOutput, calculate } from '../calc/payroll-engine.js';
import { type EntryWarningFacts, runWarnings } from '../calc/warnings.js';
import {
  type EntryInsert,
  type LineInsert,
  PayrollCalcRepository,
  type ResultInsert,
  type ResultLineInsert,
} from '../repositories/payroll-calc.repository.js';
import { PayrollRunsRepository, type RunModel } from '../repositories/payroll-runs.repository.js';
import { PayrollCalcInputs, engineInput, fingerprintInputs } from './payroll-calc-inputs.js';

// Steps 3 – 6 of the Calculate transaction (design D3 · P5-RULE-06): the caller holds the shared payroll lock and
// the run row `FOR UPDATE` and has checked the status and the earlier-run guard. The settings and the inputs are
// read, the MANUAL lines and overrides are saved, the before-image goes to the audit row, the derived rows are
// deleted in order and rebuilt in batches (owner RN6 = A), and the run takes status 2 with its snapshot.

export const PAYROLL_RUN_CALCULATE = 'payroll.calculate';

/** The `payroll.*` settings the snapshot keeps (spec "Calculate is one synchronous transaction…"). */
const RULE_KEYS = [
  'payroll.period_type',
  'payroll.late_grace_minutes',
  'payroll.late_deduction_mode',
  'payroll.late_deduction_amount',
  'payroll.late_count_to_absent',
  'payroll.early_leave_deduction_mode',
  'payroll.early_leave_deduction_amount',
  'payroll.absent_daily_rate_basis',
  'payroll.absent_deduction_enabled',
  'payroll.unpaid_leave_deduction_enabled',
  'payroll.branch_allocation_basis',
  'payroll.manual_allocation',
] as const;

const wire = (value: bigint): number => moneyToWire(value as Mmk);
const percent = (value: number): string => value.toFixed(4);

@Injectable()
export class PayrollCalculation {
  constructor(
    private readonly inputs: PayrollCalcInputs,
    private readonly repository: PayrollCalcRepository,
    private readonly runs: PayrollRunsRepository,
    private readonly settings: SettingsReader,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** Rebuilds the derived rows of `run` and sets status 2; returns the stored run and the run warnings. */
  async rebuild(
    tx: Tx,
    input: { run: RunModel; actor: string },
  ): Promise<{ run: RunModel; warnings: PayrollWarning[] }> {
    const { run } = input;
    const now = this.clock.now();
    const start = businessDateOf(run.period_start);
    const end = businessDateOf(run.period_end);
    const values = await this.settings.effective(RULE_KEYS);
    const rules = Object.fromEntries(
      RULE_KEYS.map((key) => [key.slice('payroll.'.length), values[key]]),
    );
    const saved = await this.repository.savedWork(tx, run.id);
    const loaded = await this.inputs.load(
      tx,
      { companyId: run.company_id, runId: run.id, start, end, now },
      saved,
    );
    const out = calculate(engineInput(loaded, saved));
    const before = await this.runs.derivedRows(tx, run.id);
    await this.runs.deleteDerivedRows(tx, run.id);
    await this.write(tx, run.id, out, now);
    await this.repository.markCalculated(tx, run.id, {
      now,
      userId: input.actor,
      snapshot: {
        ...rules,
        // Part 2 (task 4.3) names the leave types the calculation used.
        leave_types: {},
        inputs_fingerprint: fingerprint(fingerprintInputs(loaded, rules)),
      },
    });
    const stored = await this.runs.findRun(tx, run.company_id, run.id);
    if (stored === null) throw new Error('payroll run vanished after its Calculate');
    await this.audit.emit({
      action: PAYROLL_RUN_CALCULATE,
      entity_type: 'payroll_runs',
      entity_id: run.id,
      before: { status: run.status, ...before },
      after: { status: PayrollRunStatus.CALCULATED, entries: out.entries.length },
    });
    return { run: stored, warnings: this.warnings(out, end, businessDateOf(now)) };
  }

  private async write(tx: Tx, runId: string, out: EngineOutput, now: Date): Promise<void> {
    const id = (): string => uuidV7(now.getTime());
    const resultIds = new Map(out.results.map((result) => [result.assignment_id, id()]));
    const results: ResultInsert[] = out.results.map((result) => ({
      id: resultIds.get(result.assignment_id) ?? '',
      payroll_run_id: runId,
      employee_id: result.employee_id,
      employee_commission_plan_id: result.assignment_id,
      commissionable_amount: result.commissionable_amount,
      commission_amount: result.commission_amount,
      effective_rate_percent: percent(result.effective_rate_percent),
      tier_breakdown: result.tier_breakdown.map((row) => ({
        ...row,
        from_amount: wire(row.from_amount),
        to_amount: row.to_amount === null ? null : wire(row.to_amount),
        base_amount: wire(row.base_amount),
        commission_amount: wire(row.commission_amount),
      })),
    }));
    const resultLines: ResultLineInsert[] = out.results.flatMap((result) => [
      ...result.earn_lines.map((line, index) => ({
        id: id(),
        commission_result_id: resultIds.get(result.assignment_id) ?? '',
        kind: 1,
        sale_item_id: line.sale_item_id,
        branch_id: line.branch_id,
        base_amount: line.base_amount,
        rate_percent: percent(result.effective_rate_percent),
        commission_amount: result.earn_commissions[index] ?? 0n,
      })),
      ...result.reversals.map((line) => ({
        id: id(),
        commission_result_id: resultIds.get(result.assignment_id) ?? '',
        kind: 2,
        refund_item_id: line.refund_item_id,
        original_line_id: line.original_line_id,
        branch_id: line.branch_id,
        base_amount: line.base_amount,
        rate_percent: line.rate_percent,
        commission_amount: line.commission_amount,
      })),
    ]);
    const entries: EntryInsert[] = [];
    const lines: LineInsert[] = [];
    for (const entry of out.entries) {
      const entryId = id();
      entries.push({
        id: entryId,
        payroll_run_id: runId,
        employee_id: entry.employee_id,
        basic_salary_amount: entry.basic_salary_amount,
        gross_amount: entry.gross_amount,
        deduction_amount: entry.deduction_amount,
        net_amount: entry.net_amount,
      });
      for (const line of entry.lines) {
        lines.push({
          id: line.keep?.id ?? id(),
          payroll_entry_id: entryId,
          category_id: line.category_id,
          kind: line.kind,
          source: line.source,
          description_mm: line.description_mm,
          description_en: line.description_en,
          amount: line.amount,
          auto_amount: line.auto_amount,
          override_reason: line.override_reason,
          override_by_user_id: line.override_by_user_id,
          commission_result_id:
            line.result_assignment_id === null
              ? null
              : (resultIds.get(line.result_assignment_id) ?? null),
          sort_order: line.sort_order,
          ...(line.keep === null ? {} : { created_at: line.keep.created_at }),
        });
      }
    }
    await this.repository.insertResults(tx, results);
    await this.repository.insertEntries(tx, entries);
    await this.repository.insertLines(tx, lines);
    await this.repository.insertResultLines(tx, resultLines);
  }

  /** The run warnings part 1 can know (`no_salary`, `capped`, `override_*`, `period_not_ended`); part 2 adds the rest. */
  private warnings(out: EngineOutput, periodEnd: string, today: string): PayrollWarning[] {
    const facts = (employee_id: string): EntryWarningFacts => {
      const entry = out.entries.find((row) => row.employee_id === employee_id);
      return {
        employee_id,
        open_exceptions: 0,
        no_salary: entry?.no_salary ?? false,
        capped: entry?.capped ?? false,
        override_stale: entry?.override_stale ?? false,
        override_dropped: out.override_dropped.includes(employee_id),
        resigned: entry?.resigned ?? false,
      };
    };
    const employees = new Set([
      ...out.entries.map((entry) => entry.employee_id),
      ...out.override_dropped,
    ]);
    return runWarnings({
      period_end: periodEnd,
      today,
      entries: [...employees].sort().map(facts),
      pending_leaves: 0,
      leavers: [],
      closings_open: null,
      reopened_not_recalculated: false,
    });
  }
}
