import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Mmk,
  type Salary,
  type SalarySet,
  businessDateOf,
  moneyToWire,
  toMmtIsoMillis,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import { isAssignmentOverlap } from '../../../common/database/errors.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { zawgyiCheck } from '../../../common/http/zawgyi-check.js';
import { DisplayNames, PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { PayrollLock } from '../payroll-lock/payroll-lock.js';
import { SalariesRepository, type SalaryRecord } from '../repositories/salaries.repository.js';
import { assertNotSelf } from './assert-not-self.js';
import { type SalaryRowView, dayBefore, planSalarySet } from './plan-salary-set.js';

// Salaries — set, withdraw and the history (add-salaries-pay-tab design D1 · D3 · D9 · P5.EPY.02 – 04).
// Lock order of every write (API-IDEM-06 · CG-DB-06, READ COMMITTED): `assertNotSelf` (no lock), then the
// shared payroll lock with the date check (`PayrollLock.assertOpenFrom`), the employee row `FOR UPDATE`,
// the employee's non-archived rows `FOR UPDATE` in `effective_from` order; every state check comes after
// the locks. Nothing here is logged: an amount is never written to a log line (P5-RULE-17 · CG-OBS-03).

export const SALARY_SET = 'payroll.salary_set';
export const SALARY_WITHDRAW = 'payroll.salary_withdraw';
export const SALARY_ENTITY = 'employee_salaries';

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** The audit image of a salary row (the amount a JSON integer, the dates `YYYY-MM-DD`). */
function image(employeeId: string, row: SalaryRowView): Record<string, unknown> {
  return {
    employee_id: employeeId,
    basic_salary_amount: moneyToWire(row.basic_salary_amount as Mmk),
    effective_from: row.effective_from,
    effective_to: row.effective_to,
    note: row.note,
  };
}

/** A stored row in the shape the plan and the audit image read (dates as text). */
function viewOf(row: SalaryRecord): SalaryRowView {
  return {
    id: row.id,
    basic_salary_amount: row.basic_salary_amount,
    effective_from: businessDateOf(row.effective_from),
    effective_to: row.effective_to === null ? null : businessDateOf(row.effective_to),
    note: row.note,
  };
}

export interface SetResult {
  readonly salary: Salary;
  readonly created: boolean;
}

@Injectable()
export class Salaries {
  constructor(
    private readonly repository: SalariesRepository,
    private readonly lock: PayrollLock,
    private readonly directory: PeopleDirectory,
    private readonly names: DisplayNames,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** P5.EPY.02 — the non-archived rows, newest first, with `current` and `locked`; 404 for no employee. */
  async history(db: Tx, employeeId: string): Promise<Salary[]> {
    await this.assertEmployee(db, employeeId);
    return this.items(db, await this.repository.rowsOf(db, employeeId));
  }

  /**
   * P5.EPY.03 — the same start date updates the row in place (200), otherwise the row in force is closed the
   * day before and a new row is inserted (201). The date check uses the sent `effective_from`, so an
   * in-place update inside a frozen period is refused too. Zawgyi in `note` is 400 `zawgyi_text` before the
   * employee is looked up (API-SHAPE-05 · design "Order of checks").
   */
  async set(tx: Tx, employeeId: string, body: SalarySet, actor: Actor): Promise<SetResult> {
    zawgyiCheck({ note: body.note });
    await this.assertEmployee(tx, employeeId);
    assertNotSelf(actor, employeeId);
    await this.lock.assertOpenFrom(tx, body.effective_from, employeeId);
    await this.lockEmployee(tx, employeeId);
    const rows = await this.repository.lockRows(tx, employeeId);
    const plan = planSalarySet(rows, {
      effective_from: body.effective_from,
      basic_salary_amount: BigInt(body.basic_salary_amount),
      note: body.note,
    });
    const now = this.clock.now();
    if (plan.kind === 'noop') {
      this.audit.skip();
      return { salary: await this.rowOf(tx, employeeId, body.effective_from), created: false };
    }
    try {
      if (plan.kind === 'update') {
        const before = rows.find((one) => one.id === plan.id);
        const after = await this.repository.update(tx, plan.id, {
          basic_salary_amount: plan.basic_salary_amount,
          note: plan.note,
          set_by_user_id: actor.user_id,
          now,
        });
        await this.emitSet(
          before === undefined ? null : image(employeeId, before),
          image(employeeId, viewOf(after)),
          after.id,
        );
        return { salary: (await this.present(tx, [after]))[0] as Salary, created: false };
      }
      // The exclusion is checked per statement: the row in force is closed before the new row goes in.
      if (plan.closePrevious !== null) {
        await this.repository.close(
          tx,
          plan.closePrevious.id,
          plan.closePrevious.effective_to,
          now,
        );
      }
      const row = await this.repository.insert(tx, {
        id: uuidV7(now.getTime()),
        employee_id: employeeId,
        basic_salary_amount: BigInt(body.basic_salary_amount),
        effective_from: body.effective_from,
        effective_to: plan.effective_to,
        set_by_user_id: actor.user_id,
        note: body.note ?? null,
        now,
      });
      await this.emitSet(
        null,
        { ...image(employeeId, viewOf(row)), closed_previous: plan.closePrevious },
        row.id,
      );
      return { salary: (await this.present(tx, [row]))[0] as Salary, created: true };
    } catch (error) {
      // A writer that bypassed the employee lock: the database exclusion is the last line (design D1).
      if (isAssignmentOverlap(error)) throw new ProblemException(ErrorCode.CONFLICT, 409);
      throw error;
    }
  }

  /**
   * P5.EPY.04 — archives the row first, then re-links the previous row only when it ends the day before the
   * withdrawn row starts (the row the set closed — recorded reading 20); any other previous row is left.
   * A repeat on an archived row is 200 with nothing written (API-IDEM-02).
   */
  async withdraw(
    tx: Tx,
    employeeId: string,
    salaryId: string,
    reason: string,
    actor: Actor,
  ): Promise<Salary[]> {
    await this.assertEmployee(tx, employeeId);
    assertNotSelf(actor, employeeId);
    const peek = isUuid(salaryId) ? await this.repository.find(tx, salaryId) : null;
    if (peek === null || peek.employee_id !== employeeId) throw notFound();
    if (peek.archived_at !== null) return this.replay(tx, employeeId);
    await this.lock.assertOpenFrom(tx, businessDateOf(peek.effective_from), employeeId);
    await this.lockEmployee(tx, employeeId);
    const rows = await this.repository.lockRows(tx, employeeId);
    const row = rows.find((one) => one.id === salaryId);
    if (row === undefined) return this.replay(tx, employeeId); // archived by another request meanwhile
    const previous = rows.filter((one) => one.effective_from < row.effective_from).at(-1);
    const next = rows.find((one) => one.effective_from > row.effective_from);
    const relink =
      previous !== undefined && previous.effective_to === dayBefore(row.effective_from)
        ? {
            id: previous.id,
            effective_to: next === undefined ? null : dayBefore(next.effective_from),
          }
        : null;
    const now = this.clock.now();
    // Archive first, then re-link: the reverse order is refused by the exclusion (DB Part 5 v1.2).
    await this.repository.archive(tx, salaryId, { user_id: actor.user_id, reason, now });
    if (relink !== null) await this.repository.relink(tx, relink.id, relink.effective_to, now);
    await this.audit.emit({
      action: SALARY_WITHDRAW,
      entity_type: SALARY_ENTITY,
      entity_id: salaryId,
      branch_id: null,
      before: image(employeeId, row),
      after: { archived_at: toMmtIsoMillis(now), previous: relink },
      reason,
    });
    return this.items(tx, await this.repository.rowsOf(tx, employeeId));
  }

  private async replay(tx: Tx, employeeId: string): Promise<Salary[]> {
    this.audit.skip();
    return this.items(tx, await this.repository.rowsOf(tx, employeeId));
  }

  private emitSet(
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
    id: string,
  ): Promise<void> {
    return this.audit.emit({
      action: SALARY_SET,
      entity_type: SALARY_ENTITY,
      entity_id: id,
      branch_id: null,
      before,
      after,
    });
  }

  /** 404 `not_found` for an id that is no employee (a bad id included). */
  private async assertEmployee(db: Tx, employeeId: string): Promise<void> {
    const found = isUuid(employeeId) ? await this.directory.employeeStates(db, [employeeId]) : [];
    if (found.length === 0) throw notFound();
  }

  private async lockEmployee(tx: Tx, employeeId: string): Promise<void> {
    if (!(await this.repository.lockEmployee(tx, employeeId))) throw notFound();
  }

  /** The stored row of `from` — the answer of an identical repeat. */
  private async rowOf(tx: Tx, employeeId: string, from: string): Promise<Salary> {
    const row = (await this.repository.rowsOf(tx, employeeId)).find(
      (one) => businessDateOf(one.effective_from) === from,
    );
    if (row === undefined) throw new Error('the salary row of an identical repeat is missing');
    return (await this.present(tx, [row]))[0] as Salary;
  }

  private async items(db: Tx, ascending: readonly SalaryRecord[]): Promise<Salary[]> {
    return this.present(db, [...ascending].reverse());
  }

  /** The DTOs of `rows`, in the order given: the names in one read, `locked` from one lookup. */
  private async present(db: Tx, rows: readonly SalaryRecord[]): Promise<Salary[]> {
    if (rows.length === 0) return [];
    const [locale, frozenEnd] = [
      await this.names.callerLocale(),
      await this.lock.lastFinalizedEnd(db),
    ];
    const users = await this.names.ofUsers(
      rows.map((row) => row.set_by_user_id),
      locale,
    );
    const today = businessDateOf(this.clock.now());
    return rows.map((row) => {
      const from = businessDateOf(row.effective_from);
      const to = row.effective_to === null ? null : businessDateOf(row.effective_to);
      return {
        id: row.id,
        employee_id: row.employee_id,
        basic_salary_amount: moneyToWire(row.basic_salary_amount as Mmk),
        effective_from: from,
        effective_to: to,
        set_by: { user_id: row.set_by_user_id, display_name: users.get(row.set_by_user_id) ?? '' },
        note: row.note,
        current: from <= today && (to === null || to >= today),
        locked: frozenEnd !== null && from <= frozenEnd,
        created_at: toMmtIsoMillis(row.created_at),
        updated_at: toMmtIsoMillis(row.updated_at),
      };
    });
  }
}
