import { Controller, Get, Header, HttpCode, Param, Post, Res } from '@nestjs/common';
import {
  type Salary,
  type SalaryReasonBody,
  type SalarySet,
  salaryReasonBodySchema,
  salarySetSchema,
} from '@point/shared';
import type { Response } from 'express';

import type { Actor } from '../../../common/access/actor.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { ZReasonBody } from '../receivables/reason-required.js';
import { SALARY_SET, SALARY_WITHDRAW, Salaries } from './salaries.service.js';

// P5.EPY.02 – 04 (API Part 5 §5 · add-salaries-pay-tab design D2): pay data is private, so every route is
// `level: 'private'` — company scope only, a branch-scope holder gets 403 `company_scope_required`
// (P5-RULE-01 · API-PERM-07). One access declaration each. The history is not cached (a salary).
@Controller('v1/employees/:id/salaries')
export class SalariesController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly salaries: Salaries,
  ) {}

  /** P5.EPY.02 — `payroll.view` or any other code of the module (the view-plus rule). */
  @Get()
  @Header('Cache-Control', 'no-store')
  @CanView('payroll', { level: 'private' })
  async history(@Param('id') id: string): Promise<{ items: Salary[] }> {
    return { items: await this.runner.run((tx) => this.salaries.history(tx, id)) };
  }

  /** P5.EPY.03 — `payroll.update`; 201 for a new row, 200 for the same start date (in place or unchanged). */
  @Post()
  @Header('Cache-Control', 'no-store')
  @Can('payroll.update', { level: 'private' })
  @Audited({ actions: [SALARY_SET] })
  async set(
    @Param('id') id: string,
    @ZBody(salarySetSchema) body: SalarySet,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Salary> {
    const actor = actorOf();
    const { salary, created } = await this.runner.run((tx) =>
      this.salaries.set(tx, id, body, actor),
    );
    res.status(created ? 201 : 200);
    return salary;
  }

  /** P5.EPY.04 — `payroll.update`; 200 `{ items }`, the history left after the withdraw. */
  @Post(':salary_id/withdraw')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('payroll.update', { level: 'private' })
  @Audited({ actions: [SALARY_WITHDRAW] })
  async withdraw(
    @Param('id') id: string,
    @Param('salary_id') salaryId: string,
    @ZReasonBody(salaryReasonBodySchema) body: SalaryReasonBody,
  ): Promise<{ items: Salary[] }> {
    const actor = actorOf();
    return {
      items: await this.runner.run((tx) =>
        this.salaries.withdraw(tx, id, salaryId, body.reason, actor),
      ),
    };
  }
}

/** The signed-in user and their employee; a caller without an employee record never matches (spec). */
function actorOf(): Actor {
  const context = RequestContext.current();
  if (context?.user_id === undefined) throw new Error('no signed-in caller in the request context');
  return { user_id: context.user_id, employee_id: context.employee_id ?? '' };
}
