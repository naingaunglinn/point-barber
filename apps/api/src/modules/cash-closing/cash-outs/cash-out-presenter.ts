import { Injectable } from '@nestjs/common';
import {
  CashOutAccountingType,
  type CashOut,
  DailyClosingStatus,
  type Mmk,
  businessDateOf,
  moneyToWire,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { DisplayNames } from '../../people/index.js';
import { DayLock } from '../day-lock/day-lock.js';
import { CashOutReasons } from '../reasons/cash-out-reasons.js';
import type { CashOutRow } from '../repositories/cash-outs.repository.js';
import {
  actionsOf,
  ageDays,
  cashOutState,
  isEmployeeVisible,
  outstandingAmount,
} from '../rules/cash-out-rules.js';

// The one place that turns a `cash_outs` row into the `CashOut` of OpenAPI Part 7 (design D7 · CG-API-04). This part
// presents the row a create answers: a new row has no returns. The batched list and detail forms, the returns
// beneath a cash out and the masking matrix come with the reads (task 4.5) and extend this class.

export interface PresentLinks {
  readonly receivable_id?: string | null;
  readonly expense_id?: string | null;
}

@Injectable()
export class CashOutPresenter {
  constructor(
    private readonly names: DisplayNames,
    private readonly reasons: CashOutReasons,
    private readonly dayLock: DayLock,
    private readonly clock: Clock,
  ) {}

  async present(db: Tx, row: CashOutRow, links: PresentLinks = {}): Promise<CashOut> {
    const ctx = RequestContext.current();
    const grants = ctx?.grants;
    const locale = await this.names.callerLocale();
    const userIds = [
      row.recorded_by_user_id,
      row.taken_by_user_id,
      row.cancelled_by_user_id,
    ].filter((id): id is string => id !== null);
    const users = await this.names.ofUsers(userIds, locale);
    const employees =
      row.employee_id === null
        ? new Map<string, string>()
        : await this.names.ofEmployees([row.employee_id], locale);
    const reason = await this.reasons.find(db, row.reason_id);
    if (reason === null) throw new Error('a cash out without its reason');

    const businessDate = businessDateOf(row.business_date);
    const returned = 0n as Mmk;
    const outstanding = outstandingAmount(
      {
        accounting_type: row.accounting_type as CashOutAccountingType,
        amount: row.amount as Mmk,
        cancelled_at: row.cancelled_at,
      },
      returned,
    );
    const stateInput = {
      accounting_type: row.accounting_type as CashOutAccountingType,
      cancelled_at: row.cancelled_at,
      settled_at: row.settled_at,
      converted_expense_at: row.converted_expense_at,
    };
    const visible = isEmployeeVisible(
      {
        employee_id: ctx?.employee_id ?? null,
        privateCode:
          grants?.isCompany('payroll.view') === true ||
          grants?.isCompany('receivable.issue') === true,
      },
      row,
    );
    const dayClosed = (await this.dayLock.closedDay(db, row.branch_id, businessDate)) !== null;
    const cover = (code: string): boolean => grants?.covers(code, row.branch_id) === true;
    const display = (id: string | null, map: ReadonlyMap<string, string>): string =>
      id === null ? '' : (map.get(id) ?? '');

    return {
      id: row.id,
      branch_id: row.branch_id,
      reason: { id: reason.id, name_mm: reason.name_mm, name_en: reason.name_en },
      accounting_type: row.accounting_type as CashOutAccountingType,
      amount: moneyToWire(row.amount as Mmk),
      note: row.note,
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
      employee_hidden: row.employee_id !== null && !visible,
      returned_amount: moneyToWire(returned),
      outstanding_amount: moneyToWire(outstanding),
      state: cashOutState(stateInput),
      expected_return_date:
        row.expected_return_date === null ? null : businessDateOf(row.expected_return_date),
      receivable_id: visible ? (links.receivable_id ?? null) : null,
      expense_id: links.expense_id ?? null,
      conversion_expense_id: null,
      age_days: ageDays({ ...stateInput, business_date: businessDate }, todayMmt(this.clock.now())),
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
      returns: [],
      day_status: dayClosed ? DailyClosingStatus.CLOSED : DailyClosingStatus.OPEN,
      actions: actionsOf({
        ...stateInput,
        dayClosed,
        activeReturnCount: 0,
        outstanding,
        canUpdate: cover('cashout.update'),
        canDelete: cover('cashout.delete'),
        canReturn: cover('cashout.return'),
        canIssue: grants?.isCompany('receivable.issue') === true,
      }),
      created_at: toMmtIso(row.created_at),
    };
  }
}
