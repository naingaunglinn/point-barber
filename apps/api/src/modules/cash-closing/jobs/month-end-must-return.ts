import { Inject, Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  type Mmk,
  businessDateOf,
  moneyToWire,
  monthBounds,
  todayMmt,
} from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { MONTH_END_BATCH } from '../../../common/limits.js';
import { Expenses } from '../../finance/index.js';
import { Audit } from '../../platform/index.js';
import { DailyClosings } from '../closings/daily-closings.js';
import { CASH_OUT_CONVERT_NOTICE } from '../events/cash-out-notifier.js';
import { cashEvents } from '../events/cash-events.js';
import { CashOutReasons } from '../reasons/cash-out-reasons.js';
import { type CashOutRow, CashOutsRepository } from '../repositories/cash-outs.repository.js';
import { CashReturnsRepository } from '../repositories/cash-returns.repository.js';
import { outstandingAtMonthEnd } from '../rules/cash-out-rules.js';

// The month-end job `closing.month_end_must_return` (add-cash-outs-returns design D9 · P7-RULE-12 · D-FIN-09 ·
// ADR-002). A must-return cash out whose month has ended, with something still owed at that month end and every
// active day of the month closed at its branch, becomes one approved source-5 expense dated the last day of its
// own month. It takes no day lock and moves no drawer money. One transaction per cash out, ordered against a
// return by the cash-out row lock; a failure rolls back that cash out only.

export const CASH_OUT_CONVERT = 'cash_out.convert';

const dateColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);

export interface MonthEndResult {
  readonly converted: number;
}

@Injectable()
export class MonthEndMustReturn {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly outs: CashOutsRepository,
    private readonly returns: CashReturnsRepository,
    private readonly reasons: CashOutReasons,
    private readonly expenses: Expenses,
    private readonly closings: DailyClosings,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** One nightly run; throws once, naming the failed cash outs, so pg-boss retries (retry 3). */
  async run(): Promise<MonthEndResult> {
    const now = this.clock.now();
    const monthStart = monthBounds(todayMmt(now)).first;
    const gate = new Map<string, boolean>();
    const failed: string[] = [];
    let converted = 0;
    let after: { business_date: Date; id: string } | null = null;
    for (;;) {
      const page: CashOutRow[] = await this.runner.run((tx) =>
        this.outs.mustReturnCandidates(tx, dateColumn(monthStart), after, MONTH_END_BATCH),
      );
      const last = page.at(-1);
      if (last === undefined) break;
      after = { business_date: last.business_date, id: last.id };
      const returns = await this.runner.run((tx) =>
        this.returns.liveReturns(
          tx,
          page.map((row) => row.id),
        ),
      );
      for (const row of page) {
        const { first, last: monthLast } = monthBounds(businessDateOf(row.business_date));
        const owed = outstandingAtMonthEnd(
          row.amount as Mmk,
          returns
            .filter((ret) => ret.cash_out_id === row.id)
            .map((ret) => ({
              amount: ret.amount as Mmk,
              business_date: businessDateOf(ret.business_date),
            })),
          monthLast,
        );
        if (owed === 0n) continue;
        // `openDays` once per branch and month of the run, not once per cash out.
        const key = `${row.branch_id}:${first}`;
        if (!gate.has(key)) {
          const open = await this.runner.run((tx) =>
            this.closings.openDays(tx, [row.branch_id], first, monthLast),
          );
          gate.set(key, open.length === 0);
        }
        if (gate.get(key) !== true) continue;
        try {
          if (await this.convert(row.id, monthStart, now)) converted += 1;
        } catch (err) {
          this.log.error({ err, cash_out_id: row.id }, 'month-end conversion failed');
          failed.push(row.id);
        }
      }
      if (page.length < MONTH_END_BATCH) break;
    }
    if (failed.length > 0) {
      throw new Error(`closing.month_end_must_return: failed for ${failed.join(', ')}`);
    }
    return { converted };
  }

  /** One cash out in one transaction: lock, re-check everything, write, announce. False when nothing was due. */
  private convert(id: string, monthStart: BusinessDate, now: Date): Promise<boolean> {
    return this.runner.run(async (tx) => {
      const row = await this.outs.lockForUpdate(tx, id);
      if (row === null || row.cancelled_at !== null || row.converted_expense_at !== null) {
        return false;
      }
      const date = businessDateOf(row.business_date);
      if (date >= monthStart) return false;
      const { first, last } = monthBounds(date);
      const active = (await this.returns.liveReturns(tx, [id])).map((ret) => ({
        ret,
        amount: ret.amount as Mmk,
        business_date: businessDateOf(ret.business_date),
      }));
      const owed = outstandingAtMonthEnd(row.amount as Mmk, active, last);
      if (owed === 0n) return false;
      if ((await this.closings.openDays(tx, [row.branch_id], first, last)).length > 0) return false;
      const reason = await this.reasons.find(tx, row.reason_id);
      // N1 = A: the reason's current category, also when it is switched off or archived.
      if (reason?.expense_category_id == null) {
        throw new Error('a must-return reason without its expense category');
      }
      await this.expenses.postMustReturn(tx, {
        cash_out_id: id,
        branch_id: row.branch_id,
        category_id: reason.expense_category_id,
        amount: owed,
        expense_date: last,
        recorded_by_user_id: row.recorded_by_user_id,
      });
      // A return dated after the month end is not in the conversion amount: it gets its reversal here.
      for (const later of active.filter((item) => item.business_date > last)) {
        await this.expenses.postCashReturnReversal(tx, {
          cash_return_id: later.ret.id,
          cash_out_id: id,
          amount: later.amount,
          expense_date: later.business_date,
          receiver_user_id: later.ret.received_by_user_id,
        });
      }
      const updated = await this.outs.update(tx, id, { converted_expense_at: now });
      this.audit.emitSystem({
        action: CASH_OUT_CONVERT,
        entity_type: 'cash_outs',
        entity_id: id,
        branch_id: row.branch_id,
        after: { business_date: date, expense_date: last },
      });
      this.events.collect(cashEvents.updated(updated));
      this.events.collect({
        name: CASH_OUT_CONVERT_NOTICE,
        payload: {
          cash_out_id: id,
          branch_id: row.branch_id,
          accounting_type: row.accounting_type,
          amount: moneyToWire(owed),
          business_date: date,
          month: last.slice(0, 7),
          taken_by_user_id: row.taken_by_user_id,
          taken_by_name: row.taken_by_name,
        },
      });
      return true;
    });
  }
}
