import { Injectable } from '@nestjs/common';
import type { BusinessDate, CashOutListItem, CashReturn, Mmk } from '@point/shared';

import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { CashOutsRepository } from '../repositories/cash-outs.repository.js';
import { CashReturnsRepository } from '../repositories/cash-returns.repository.js';
import type { EmployeeViewer } from '../rules/cash-out-rules.js';
import { CashOutPresenter } from './cash-out-presenter.js';

// What the closing reads of a day's cash movements (add-cash-outs-returns task 8.1 · P7-RULE-04 · AD-CLS-03 ·
// row 44 `DailyClosings.components`). Every read runs on the `db` it is given — a closing preview's REPEATABLE READ
// READ ONLY transaction or a close's READ COMMITTED one — and opens no transaction of its own. Cash outs are those of
// the branch and the business date; returns are those whose RETURNING branch is the branch (not the cash out's).

export interface DayFigures {
  readonly cash_outs_amount: Mmk;
  readonly cash_outs_count: number;
  readonly cash_returns_amount: Mmk;
  readonly cash_returns_count: number;
}

export interface DayLines {
  readonly cash_outs: CashOutListItem[];
  readonly cash_returns: CashReturn[];
}

const dateColumn = (date: BusinessDate): Date => new Date(`${date}T00:00:00Z`);

@Injectable()
export class CashMovements {
  constructor(
    private readonly outs: CashOutsRepository,
    private readonly returns: CashReturnsRepository,
    private readonly presenter: CashOutPresenter,
  ) {}

  /** One aggregate per figure pair; cancelled rows are not counted. */
  async dayFigures(db: Tx, branchId: string, businessDate: BusinessDate): Promise<DayFigures> {
    const date = dateColumn(businessDate);
    const out = await this.outs.dayFigures(db, branchId, date);
    const back = await this.returns.dayFigures(db, branchId, date);
    return {
      cash_outs_amount: out.amount as Mmk,
      cash_outs_count: out.count,
      cash_returns_amount: back.amount as Mmk,
      cash_returns_count: back.count,
    };
  }

  /** The day's lines; every cash out passes the masking of the staff-advance taker for `viewer`. */
  async dayLines(
    db: Tx,
    viewer: EmployeeViewer,
    branchId: string,
    businessDate: BusinessDate,
  ): Promise<DayLines> {
    const date = dateColumn(businessDate);
    const outs = assertWithinCeiling(
      await this.outs.dayRows(db, branchId, date, READ_ROW_CEILING + 1),
      'CashMovements.dayLines cash outs',
    );
    const backs = assertWithinCeiling(
      await this.returns.dayRows(db, branchId, date, READ_ROW_CEILING + 1),
      'CashMovements.dayLines cash returns',
    );
    return {
      cash_outs: await this.presenter.presentList(db, outs, viewer),
      cash_returns: await this.presenter.presentReturns(db, backs),
    };
  }
}
