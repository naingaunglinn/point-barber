import { Injectable } from '@nestjs/common';
import {
  CashOutAccountingType,
  type CashOut,
  type CashOutListItem,
  type CashOutReduced,
  type CashReturn,
  DailyClosingStatus,
  type Mmk,
  businessDateOf,
  moneyToWire,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import { GrantSet, reaches } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { Expenses } from '../../finance/index.js';
import { DisplayNames } from '../../people/index.js';
import { DayLock } from '../day-lock/day-lock.js';
import { ReceivableLedgerRegistry } from '../ports/receivable-ledger.js';
import { CashOutReasons } from '../reasons/cash-out-reasons.js';
import { dayKeyOf } from '../repositories/daily-closings.repository.js';
import type { CashOutRow } from '../repositories/cash-outs.repository.js';
import {
  type CashReturnRow,
  CashReturnsRepository,
} from '../repositories/cash-returns.repository.js';
import {
  actionsOf,
  ageDays,
  type EmployeeViewer,
  cashOutState,
  isEmployeeVisible,
  outstandingAmount,
  returnedAmount,
} from '../rules/cash-out-rules.js';

// The one place that turns rows into `CashOut`, `CashOutListItem`, `CashOutReduced` and `CashReturn` of OpenAPI
// Part 7 (design D7 · CG-API-04 · P7-RULE-01). Every form is built from batches (the returns, the names, the
// reasons, the day statuses, the expense and receivable links — one read each, no query per row, CG-PERF-02), and
// the masking of the staff-advance taker runs here and nowhere else.

export interface PresentLinks {
  readonly receivable_id?: string | null;
  readonly expense_id?: string | null;
}

/** `payroll.view` or `receivable.issue` held at company scope (a branch-scope assignment counts as not held). */
export function holdsPrivateCode(grants: GrantSet | undefined): boolean {
  return (
    grants?.isCompany('payroll.view') === true || grants?.isCompany('receivable.issue') === true
  );
}

@Injectable()
export class CashOutPresenter {
  constructor(
    private readonly names: DisplayNames,
    private readonly reasons: CashOutReasons,
    private readonly dayLock: DayLock,
    private readonly clock: Clock,
    private readonly returns: CashReturnsRepository,
    private readonly expenses: Expenses,
    private readonly ledger: ReceivableLedgerRegistry,
  ) {}

  /** One cash out; `links` are the ids a create already holds, so no read of them is made. */
  async present(db: Tx, row: CashOutRow, links?: PresentLinks): Promise<CashOut> {
    const [one] = await this.presentMany(
      db,
      [row],
      links === undefined ? undefined : new Map([[row.id, links]]),
    );
    if (one === undefined) throw new Error('a cash out was not presented');
    return one;
  }

  /** `CashOutListItem` of each row, in the order given (P7.CSO.01). */
  async presentList(
    db: Tx,
    rows: readonly CashOutRow[],
    viewer?: EmployeeViewer,
  ): Promise<CashOutListItem[]> {
    const full = await this.presentMany(db, rows, undefined, viewer);
    return full.map(
      ({
        id,
        branch_id,
        reason,
        accounting_type,
        amount,
        note,
        occurred_at,
        business_date,
        recorded_by,
        taken_by,
        employee,
        employee_hidden,
        returned_amount,
        outstanding_amount,
        state,
      }) => ({
        id,
        branch_id,
        reason,
        accounting_type,
        amount,
        note,
        occurred_at,
        business_date,
        recorded_by,
        taken_by,
        employee,
        employee_hidden,
        returned_amount,
        outstanding_amount,
        state,
      }),
    );
  }

  /** `CashOutReduced`: what a returner without view of the cash out gets (P7-RULE-11 · R2-25). */
  async reduced(db: Tx, row: CashOutRow): Promise<CashOutReduced> {
    const full = await this.present(db, row);
    const grants = RequestContext.current()?.grants;
    const scope =
      grants === undefined ? { all: false, branchIds: new Set<string>() } : grants.readScope;
    return {
      id: full.id,
      branch_id: full.branch_id,
      accounting_type: full.accounting_type,
      state: full.state,
      outstanding_amount: full.outstanding_amount,
      reduced: true,
      // Only the returns of the branches in the caller's scope (spec: reduced answer, R2-25).
      returns: full.returns.filter((ret) => reaches(scope, ret.branch_id)),
    };
  }

  /**
   * The answer of a return create or cancel (P7-RULE-11 · R2-25): the full `CashOut` for a caller who reads cash outs
   * of its branch or recorded or took it, else the reduced one.
   */
  async forReturner(db: Tx, row: CashOutRow): Promise<CashOut | CashOutReduced> {
    const ctx = RequestContext.current();
    const full =
      (ctx?.grants !== undefined &&
        reaches(ctx.grants.branchesOfModule('cashout'), row.branch_id)) ||
      row.recorded_by_user_id === ctx?.user_id ||
      (row.taken_by_user_id !== null && row.taken_by_user_id === ctx?.user_id);
    return full ? this.present(db, row) : this.reduced(db, row);
  }

  /** `CashReturn` of each row (cancelled ones too), with the reversal expense ids and the names, in two reads. */
  async presentReturns(db: Tx, rows: readonly CashReturnRow[]): Promise<CashReturn[]> {
    if (rows.length === 0) return [];
    const locale = await this.names.callerLocale();
    const userIds = rows.flatMap((row) =>
      row.cancelled_by_user_id === null
        ? [row.received_by_user_id]
        : [row.received_by_user_id, row.cancelled_by_user_id],
    );
    const users = await this.names.ofUsers(userIds, locale);
    const reversals = await this.expenses.reversalsOf(
      db,
      rows.map((row) => row.id),
    );
    const display = (id: string): string => users.get(id) ?? '';
    return rows.map((row) => ({
      id: row.id,
      cash_out_id: row.cash_out_id,
      branch_id: row.branch_id,
      amount: moneyToWire(row.amount as Mmk),
      returned_at: toMmtIso(row.returned_at),
      business_date: businessDateOf(row.business_date),
      received_by: {
        user_id: row.received_by_user_id,
        display_name: display(row.received_by_user_id),
      },
      note: row.note,
      reversal_expense_id: reversals.get(row.id) ?? null,
      cancelled_at: row.cancelled_at === null ? null : toMmtIso(row.cancelled_at),
      cancelled_by:
        row.cancelled_by_user_id === null
          ? null
          : { user_id: row.cancelled_by_user_id, display_name: display(row.cancelled_by_user_id) },
      cancel_reason: row.cancel_reason,
      created_at: toMmtIso(row.created_at),
    }));
  }

  async presentMany(
    db: Tx,
    rows: readonly CashOutRow[],
    links?: ReadonlyMap<string, PresentLinks>,
    viewerOf?: EmployeeViewer,
  ): Promise<CashOut[]> {
    if (rows.length === 0) return [];
    const ctx = RequestContext.current();
    const grants = ctx?.grants;
    const viewer = viewerOf ?? {
      employee_id: ctx?.employee_id ?? null,
      privateCode: holdsPrivateCode(grants),
    };
    const ids = rows.map((row) => row.id);
    const locale = await this.names.callerLocale();

    const live = await this.returns.liveReturns(db, ids);
    const returnDtos = new Map<string, CashReturn[]>();
    for (const dto of await this.presentReturns(db, live)) {
      returnDtos.set(dto.cash_out_id, [...(returnDtos.get(dto.cash_out_id) ?? []), dto]);
    }
    const liveRows = new Map<string, CashReturnRow[]>();
    for (const row of live)
      liveRows.set(row.cash_out_id, [...(liveRows.get(row.cash_out_id) ?? []), row]);

    const visibleOf = (row: CashOutRow): boolean => isEmployeeVisible(viewer, row);
    const users = await this.names.ofUsers(
      rows.flatMap((row) =>
        [row.recorded_by_user_id, row.taken_by_user_id, row.cancelled_by_user_id].filter(
          (id): id is string => id !== null,
        ),
      ),
      locale,
    );
    const employees = await this.names.ofEmployees(
      rows.flatMap((row) => (row.employee_id !== null && visibleOf(row) ? [row.employee_id] : [])),
      locale,
    );
    const reasons = await this.reasons.findMany(
      db,
      rows.map((row) => row.reason_id),
    );
    const closed = await this.dayLock.closedSet(
      db,
      rows.map((row) => ({
        branch_id: row.branch_id,
        business_date: businessDateOf(row.business_date),
      })),
    );
    const expenseIds =
      links === undefined
        ? await this.expenses.liveForCashOuts(
            db,
            rows
              .filter((row) => row.accounting_type !== CashOutAccountingType.EMPLOYEE_BALANCE)
              .map((row) => row.id),
          )
        : new Map<string, { id: string; source: number }>();
    const advanceIds =
      links === undefined
        ? rows
            .filter(
              (row) =>
                row.accounting_type === CashOutAccountingType.EMPLOYEE_BALANCE && visibleOf(row),
            )
            .map((row) => row.id)
        : [];
    const receivableIds =
      advanceIds.length === 0
        ? new Map<string, string>()
        : await this.ledger.ledger.idsForCashOuts(db, advanceIds);

    const today = todayMmt(this.clock.now());
    const cover = (code: string, branchId: string): boolean =>
      grants?.covers(code, branchId) === true;
    const display = (id: string | null, map: ReadonlyMap<string, string>): string =>
      id === null ? '' : (map.get(id) ?? '');

    return rows.map((row) => {
      const type = row.accounting_type as CashOutAccountingType;
      const visible = visibleOf(row);
      const businessDate = businessDateOf(row.business_date);
      const returned = returnedAmount(
        (liveRows.get(row.id) ?? []).map((ret) => ({ amount: ret.amount as Mmk })),
      );
      const outstanding = outstandingAmount(
        { accounting_type: type, amount: row.amount as Mmk, cancelled_at: row.cancelled_at },
        returned,
      );
      const stateInput = {
        accounting_type: type,
        cancelled_at: row.cancelled_at,
        settled_at: row.settled_at,
        converted_expense_at: row.converted_expense_at,
      };
      const reason = reasons.get(row.reason_id);
      if (reason === undefined) throw new Error('a cash out without its reason');
      const dayClosed = closed.has(dayKeyOf(row.branch_id, businessDate));
      const link = links?.get(row.id);
      const expense = expenseIds.get(row.id);
      const hiddenAdvance = type === CashOutAccountingType.EMPLOYEE_BALANCE && !visible;

      return {
        id: row.id,
        branch_id: row.branch_id,
        reason: { id: reason.id, name_mm: reason.name_mm, name_en: reason.name_en },
        accounting_type: type,
        amount: moneyToWire(row.amount as Mmk),
        note: hiddenAdvance ? null : row.note,
        occurred_at: toMmtIso(row.occurred_at),
        business_date: businessDate,
        recorded_by: {
          user_id: row.recorded_by_user_id,
          display_name: display(row.recorded_by_user_id, users),
        },
        taken_by:
          row.taken_by_user_id !== null
            ? { user_id: row.taken_by_user_id, display_name: display(row.taken_by_user_id, users) }
            : row.taken_by_name !== null
              ? { display_name: row.taken_by_name }
              : null,
        employee:
          row.employee_id !== null && visible
            ? { id: row.employee_id, display_name: display(row.employee_id, employees) }
            : null,
        employee_hidden: hiddenAdvance,
        returned_amount: moneyToWire(returned),
        outstanding_amount: moneyToWire(outstanding),
        state: cashOutState(stateInput),
        expected_return_date:
          row.expected_return_date === null ? null : businessDateOf(row.expected_return_date),
        receivable_id: visible
          ? link === undefined
            ? (receivableIds.get(row.id) ?? null)
            : (link.receivable_id ?? null)
          : null,
        expense_id:
          link === undefined
            ? expense?.source === 2
              ? expense.id
              : null
            : (link.expense_id ?? null),
        conversion_expense_id: expense?.source === 5 ? expense.id : null,
        age_days: ageDays({ ...stateInput, business_date: businessDate }, today),
        converted_expense_at:
          row.converted_expense_at === null ? null : toMmtIso(row.converted_expense_at),
        settled_at: row.settled_at === null ? null : toMmtIso(row.settled_at),
        cancelled_at: row.cancelled_at === null ? null : toMmtIso(row.cancelled_at),
        cancelled_by:
          row.cancelled_by_user_id === null
            ? null
            : {
                user_id: row.cancelled_by_user_id,
                display_name: display(row.cancelled_by_user_id, users),
              },
        cancel_reason: row.cancel_reason,
        returns: returnDtos.get(row.id) ?? [],
        day_status: dayClosed ? DailyClosingStatus.CLOSED : DailyClosingStatus.OPEN,
        actions: actionsOf({
          ...stateInput,
          dayClosed,
          activeReturnCount: liveRows.get(row.id)?.length ?? 0,
          outstanding,
          canUpdate: cover('cashout.update', row.branch_id),
          canDelete: cover('cashout.delete', row.branch_id),
          canReturn: cover('cashout.return', row.branch_id),
          canIssue: grants?.isCompany('receivable.issue') === true,
        }),
        created_at: toMmtIso(row.created_at),
      };
    });
  }
}
