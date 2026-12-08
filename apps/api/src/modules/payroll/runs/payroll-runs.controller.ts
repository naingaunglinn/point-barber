import { Controller, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import {
  type CursorPage,
  type PayrollRun,
  type PayrollRunCancel,
  type PayrollRunCreate,
  type PayrollRunListItem,
  payrollRunCancelSchema,
  payrollRunCreateSchema,
  payrollRunsQuerySchema,
} from '@point/shared';
import type { z } from 'zod';

import { Can, CanView } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import type { RunHolds } from './payroll-run-actions.js';
import { PAYROLL_RUN_CALCULATE } from './payroll-calculation.js';
import { PAYROLL_RUN_CANCEL, PAYROLL_RUN_CREATE, PayrollRuns } from './payroll-runs.service.js';
import { ZReasonBody } from '../receivables/reason-required.js';

// The payroll runs, P5.RUN.01 – 03 and 15 (add-payroll-runs design D8). Pay data is private: a holder of a
// `payroll.*` code at branch scope is refused by the guard (403 `company_scope_required`), lists included. Reads
// need any `payroll.*` code (`payroll.view⁺`); create, calculate and cancel each need their own code. Calculate
// is P5.RUN.04; the entries and the review writes come with later parts.
@Controller('v1/payroll-runs')
export class PayrollRunsController {
  constructor(private readonly runs: PayrollRuns) {}

  /** P5.RUN.01 — filtered, cursor-paged, newest period first. */
  @Get()
  @Header('Cache-Control', 'no-store')
  @CanView('payroll', { level: 'private' })
  list(
    @ZQuery(payrollRunsQuerySchema) query: z.infer<typeof payrollRunsQuerySchema>,
  ): Promise<CursorPage<PayrollRunListItem>> {
    return this.runs.list(query);
  }

  /** P5.RUN.02 — 201 with the DRAFT run. */
  @Post()
  @Header('Cache-Control', 'no-store')
  @Can('payroll.create', { level: 'private' })
  @Audited({ actions: [PAYROLL_RUN_CREATE] })
  create(@ZBody(payrollRunCreateSchema) body: PayrollRunCreate): Promise<PayrollRun> {
    return this.runs.create(body, actorOf(), holdsOf());
  }

  /** P5.RUN.03 — the run with totals and the actions allowed now. */
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @CanView('payroll', { level: 'private' })
  detail(@Param('id') id: string): Promise<PayrollRun> {
    return this.runs.detail(id, holdsOf());
  }

  /** P5.RUN.04 — 200 with the CALCULATED run; a repeat on status 2 recalculates. */
  @Post(':id/calculate')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('payroll.update', { level: 'private' })
  @Audited({ actions: [PAYROLL_RUN_CALCULATE] })
  calculate(@Param('id') id: string): Promise<PayrollRun> {
    return this.runs.calculate(id, actorOf(), holdsOf());
  }

  /** P5.RUN.15 — 200 with the cancelled run; a repeat is 200 and writes nothing. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('payroll.delete', { level: 'private' })
  @Audited({ actions: [PAYROLL_RUN_CANCEL] })
  cancel(
    @Param('id') id: string,
    @ZReasonBody(payrollRunCancelSchema) body: PayrollRunCancel,
  ): Promise<PayrollRun> {
    return this.runs.cancel(id, body, holdsOf());
  }
}

function actorOf(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined) throw new Error('no signed-in caller in the request context');
  return userId;
}

/** What `actions` of the DTO may say: the codes the caller holds at company scope (the guard's own grants). */
function holdsOf(): RunHolds {
  const grants = RequestContext.current()?.grants;
  if (grants === undefined) throw new Error('payroll runs: the access guard built no grant set');
  return { update: grants.isCompany('payroll.update'), delete: grants.isCompany('payroll.delete') };
}
