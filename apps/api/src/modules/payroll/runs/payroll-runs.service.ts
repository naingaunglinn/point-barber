import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  PayrollPeriodType,
  PayrollRunStatus,
  PayrollWarningCode,
  type PayrollRun,
  type PayrollRunCancel,
  type PayrollRunCreate,
  type PayrollRunListItem,
  type PayrollRunsQuery,
  type PayrollWarning,
  businessDateOf,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isPayrollRunOverlap } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7, isUuid } from '../../../common/http/uuid-v7.js';
import { CurrentCompany, DisplayNames } from '../../people/index.js';
import { Audit, SettingsReader } from '../../platform/index.js';
import { dayOf, periodValid } from '../calc/period.js';
import { PayrollLock } from '../payroll-lock/payroll-lock.js';
import { PayrollCalcRepository } from '../repositories/payroll-calc.repository.js';
import {
  PayrollRunsRepository,
  type RunModel,
  type RunTotals,
} from '../repositories/payroll-runs.repository.js';
import { type RunHolds, runActions } from './payroll-run-actions.js';
import { CALCULATE_STATUSES, assertReviewable } from './payroll-run-guard.js';
import { PayrollCalculation } from './payroll-calculation.js';
import { payrollRunEvents } from './payroll-run-events.js';
import { PayrollRunRecipients } from './payroll-run-recipients.js';
import { runRowOf, totalsRowOf, userIdsOf } from './payroll-run-row.js';
import { EMPTY_TOTALS, runDto, runListItemDto } from './payroll-run.mappers.js';

// The runs of P5.RUN.01 – 03 and 15 (add-payroll-runs design D1 · D3 · D4 · D8). Create relies on the exclusion
// `payroll_runs_no_overlap` (API-IDEM-05) behind the run-create lock (two racing creates deadlocked in the
// exclusion check — 500 on CI, 08/Dec/2026), cancel locks the run row first and checks after it (CG-DB-06); neither
// takes the payroll lock (it is Calculate's). The review writes come with later parts.

/** The audit actions of the endpoints (their @Audited lists name the same constants). */
export const PAYROLL_RUN_CREATE = 'payroll.run_create';
export const PAYROLL_RUN_CANCEL = 'payroll.cancel';

const ENTITY = 'payroll_runs';
const DAY_MS = 86_400_000;
const dayAfter = (date: string, days: number): string =>
  dayOf(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS);

@Injectable()
export class PayrollRuns {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: PayrollRunsRepository,
    private readonly company: CurrentCompany,
    private readonly settings: SettingsReader,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly recipients: PayrollRunRecipients,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
    private readonly lock: PayrollLock,
    private readonly calcRepository: PayrollCalcRepository,
    private readonly calculation: PayrollCalculation,
  ) {}

  /** P5.RUN.02 — 201 with the DRAFT run; `period_gap` is the one warning a create gives. */
  async create(body: PayrollRunCreate, actor: string, holds: RunHolds): Promise<PayrollRun> {
    const periodType =
      body.period_type ??
      ((await this.settings.effective(['payroll.period_type']))[
        'payroll.period_type'
      ] as PayrollPeriodType);
    if (!periodValid(periodType, body.period_start, body.period_end)) {
      throw new ProblemException(ErrorCode.PERIOD_INVALID, 422);
    }
    try {
      const { row, warnings } = await this.runner.run(async (tx) => {
        const companyId = await this.company.id(tx);
        await this.repository.lockRunCreate(tx, companyId);
        const range = { start: body.period_start, end: body.period_end };
        const overlap = await this.repository.overlappingRun(tx, companyId, range);
        if (overlap !== null) this.overlapping(overlap.id);
        const latest = await this.repository.latestPeriodEnd(tx, companyId);
        const now = this.clock.now();
        const id = uuidV7(now.getTime());
        await this.repository.insertRun(tx, {
          id,
          company_id: companyId,
          period_type: periodType,
          period_start: range.start,
          period_end: range.end,
          created_by_user_id: actor,
          now,
        });
        const created = await this.repository.findRun(tx, companyId, id);
        if (created === null) throw new Error('payroll run vanished after its insert');
        await this.audit.emit({
          action: PAYROLL_RUN_CREATE,
          entity_type: ENTITY,
          entity_id: id,
          after: {
            period_type: periodType,
            period_start: range.start,
            period_end: range.end,
            status: PayrollRunStatus.DRAFT,
          },
        });
        await this.announce(tx, created);
        return { row: created, warnings: gapWarnings(latest, range.start) };
      });
      return await this.present(row, EMPTY_TOTALS, holds, warnings);
    } catch (error) {
      if (!isPayrollRunOverlap(error)) throw error;
      // The exclusion decided a race: the transaction is gone, so the run to name is read in a new one.
      const overlap = await this.runner.run(async (tx) =>
        this.repository.overlappingRun(tx, await this.company.id(tx), {
          start: body.period_start,
          end: body.period_end,
        }),
      );
      if (overlap === null) throw error;
      return this.overlapping(overlap.id);
    }
  }

  /** P5.RUN.01 — newest period first; `total` is null (no count read, API-DATA-08). */
  async list(query: PayrollRunsQuery): Promise<CursorPage<PayrollRunListItem>> {
    return this.runner.run(async (tx) => {
      const rows = await this.repository.runPage(tx, await this.company.id(tx), {
        statuses: query.status ?? [],
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
        ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
        take: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const totals = await this.repository.totalsOf(
        tx,
        page.map((run) => run.id),
      );
      const last = page.at(-1);
      return {
        items: page.map((run) => runListItemDto(runRowOf(run), totalsOf(totals, run.id))),
        next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
        total: null,
      };
    });
  }

  /** P5.RUN.03 — 404 `not_found` for an unknown id or a run of another company. */
  async detail(id: string, holds: RunHolds): Promise<PayrollRun> {
    const { run, totals } = await this.runner.run(async (tx) => {
      const found = isUuid(id)
        ? await this.repository.findRun(tx, await this.company.id(tx), id)
        : null;
      if (found === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      return { run: found, totals: await this.repository.totalsOf(tx, [id]) };
    });
    return this.present(run, totalsOf(totals, id), holds, []);
  }

  /**
   * P5.RUN.04 — one READ COMMITTED transaction in the one lock order (D3 · CG-DB-06 · CG-DB-07): the shared
   * payroll lock, the run row `FOR UPDATE`, then the checks (status 1 / 2, no earlier run still open), then the
   * rebuild. A repeat on status 2 recalculates.
   */
  async calculate(id: string, actor: string, holds: RunHolds): Promise<PayrollRun> {
    const { run, totals, warnings } = await this.runner.run(async (tx) => {
      const companyId = await this.company.id(tx);
      if (!isUuid(id)) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      await this.lock.lockShared(tx);
      if (!(await this.repository.lockRun(tx, companyId, id))) {
        throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      }
      const current = await this.repository.findRun(tx, companyId, id);
      if (current === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      await assertReviewable(current, (userId) => this.nameOf(userId), CALCULATE_STATUSES);
      const earlier = await this.calcRepository.earlierOpenRun(tx, companyId, current.period_start);
      if (earlier !== null) {
        throw new ProblemException(ErrorCode.EARLIER_RUN_OPEN, 409, {
          context: { run_id: earlier.id },
        });
      }
      const done = await this.calculation.rebuild(tx, { run: current, actor });
      await this.announce(tx, done.run);
      return { ...done, totals: await this.repository.totalsOf(tx, [id]) };
    });
    return this.present(run, totalsOf(totals, id), holds, warnings);
  }

  private async nameOf(userId: string): Promise<string> {
    const names = await this.names.ofUsers([userId], await this.names.callerLocale());
    return names.get(userId) ?? '';
  }

  /**
   * P5.RUN.15 (owner RN6 = A) — the run row `FOR UPDATE`, then the checks: CANCELLED is a repeat (200, nothing
   * written), 3 – 5 is 409 `invalid_transition`; else the before-image goes to the audit row, the derived rows
   * are deleted in order and the run takes status 0.
   */
  async cancel(id: string, body: PayrollRunCancel, holds: RunHolds): Promise<PayrollRun> {
    const run = await this.runner.run(async (tx) => {
      const companyId = await this.company.id(tx);
      if (!isUuid(id) || !(await this.repository.lockRun(tx, companyId, id))) {
        throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      }
      const current = await this.repository.findRun(tx, companyId, id);
      if (current === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (current.status === PayrollRunStatus.CANCELLED) {
        this.audit.skip();
        return current;
      }
      if (
        current.status !== PayrollRunStatus.DRAFT &&
        current.status !== PayrollRunStatus.CALCULATED
      ) {
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: current.status },
        });
      }
      const before = await this.repository.derivedRows(tx, id);
      await this.repository.deleteDerivedRows(tx, id);
      await this.repository.markCancelled(tx, id, this.clock.now());
      const cancelled = await this.repository.findRun(tx, companyId, id);
      if (cancelled === null) throw new Error('payroll run vanished after its cancel');
      await this.audit.emit({
        action: PAYROLL_RUN_CANCEL,
        entity_type: ENTITY,
        entity_id: id,
        before: { status: current.status, ...before },
        after: { status: PayrollRunStatus.CANCELLED },
        reason: body.reason,
      });
      await this.announce(tx, cancelled);
      return cancelled;
    });
    return this.present(run, EMPTY_TOTALS, holds, []);
  }

  private async present(
    run: RunModel,
    totals: RunTotals,
    holds: RunHolds,
    warnings: readonly PayrollWarning[],
  ): Promise<PayrollRun> {
    const locale = await this.names.callerLocale();
    const names = await this.names.ofUsers(userIdsOf(run), locale);
    return runDto(
      runRowOf(run),
      totalsRowOf(totals),
      { user: (userId) => names.get(userId) ?? '' },
      warnings,
      runActions(run.status, holds),
    );
  }

  /** `payroll.run_updated` after commit, to the company-scope holders of a `payroll.*` code (D8). */
  private async announce(tx: Tx, run: RunModel): Promise<void> {
    const row = runRowOf(run);
    this.events.collect(
      payrollRunEvents.updated(
        {
          id: row.id,
          status: row.status,
          period_start: row.period_start,
          period_end: row.period_end,
        },
        await this.recipients.userIds(tx),
      ),
    );
  }

  private overlapping(runId: string): never {
    throw new ProblemException(ErrorCode.PERIOD_OVERLAP, 409, { context: { run_id: runId } });
  }
}

const totalsOf = (all: ReadonlyMap<string, RunTotals>, id: string): RunTotals =>
  all.get(id) ?? EMPTY_TOTALS;

/** `period_gap` when the new period starts after the day following the latest run's end (F-P5-04). */
function gapWarnings(latestEnd: Date | null, start: string): PayrollWarning[] {
  if (latestEnd === null) return [];
  const from = dayAfter(businessDateOf(latestEnd), 1);
  if (start <= from) return [];
  return [{ code: PayrollWarningCode.PERIOD_GAP, params: { from, to: dayAfter(start, -1) } }];
}
