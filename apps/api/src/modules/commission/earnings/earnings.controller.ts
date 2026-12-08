import { Controller, Get, Header } from '@nestjs/common';
import {
  type EarningsMonthQuery,
  ErrorCode,
  type MyEarnings,
  earningsMonthQuerySchema,
  todayMmt,
} from '@point/shared';

import { Self } from '../../../common/access/declarations.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { OwnEarningsGate } from '../own-earnings-gate.js';
import { Earnings } from './earnings.js';

// P5.CMS.02 (API Part 5 · add-commission-estimate design D5 · D7 · P5-RULE-18 · AD-PERM-05): the caller's own figures.
// `@Self()` — no permission code, and no code changes the answer. The employee is the signed-in user's, never a query or
// body member; with the flag OFF the answer is 403 `earnings_hidden` before any sales or assignment statement, with no
// context. One `REPEATABLE READ READ ONLY` snapshot (ADR-015 1a): the day, the month and the assignments are one picture.
// `Cache-Control: no-store` (recorded reading 16).
@Controller('v1')
export class EarningsController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly gate: OwnEarningsGate,
    private readonly earnings: Earnings,
    private readonly clock: Clock,
  ) {}

  @Get('me/earnings')
  @Self()
  @Header('Cache-Control', 'no-store')
  async mine(@ZQuery(earningsMonthQuerySchema) query: EarningsMonthQuery): Promise<MyEarnings> {
    const employeeId = RequestContext.current()?.employee_id;
    if (employeeId === undefined) throw new ProblemException(ErrorCode.FORBIDDEN, 403);
    if (!(await this.gate.isOn(employeeId))) {
      throw new ProblemException(ErrorCode.EARNINGS_HIDDEN, 403);
    }
    const today = todayMmt(this.clock.now());
    return this.runner.snapshot((tx) =>
      this.earnings.mine(tx, employeeId, { month: query.month ?? today.slice(0, 7), day: today }),
    );
  }
}
