import { Controller, Get, Header, Param, Patch, Post } from '@nestjs/common';
import {
  type CursorPage,
  type Receivable,
  type ReceivableCreate,
  type ReceivableUpdate,
  type RepaymentCreate,
  receivableCreateSchema,
  receivableUpdateSchema,
  receivablesQuerySchema,
  repaymentCreateSchema,
} from '@point/shared';
import type { z } from 'zod';

import { Can, CanView, Self } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited, IdempotencyKey, Idempotent } from '../../platform/index.js';
import { ReceivablePresenter } from './receivable.presenter.js';
import { ReceivableQueries } from './receivable-queries.js';
import type { ReceivableRow } from './receivables.repository.js';
import { ZReasonBody } from './reason-required.js';
import {
  RECEIVABLE_ISSUE,
  RECEIVABLE_REPAY,
  RECEIVABLE_UPDATE,
  Receivables,
} from './receivables.service.js';

// Receivables, the reads (P5.RCV.01 / 02 / 08 · design D2). Receivable data are private: a holder of
// `payroll.*` at branch scope is refused by the guard (403 `company_scope_required`), a list is not
// scope-filtered. The writes need `receivable.issue` at company scope (P5.RCV.03 – 05; cancel, P5.RCV.06, and
// the outstanding list, P5.RCV.07, come in later parts).
@Controller('v1')
export class ReceivablesController {
  constructor(
    private readonly queries: ReceivableQueries,
    private readonly receivables: Receivables,
    private readonly presenter: ReceivablePresenter,
  ) {}

  /** P5.RCV.01 — filtered, cursor-paged, ACTIVE by default. */
  @Get('receivables')
  @Header('Cache-Control', 'no-store')
  @CanView('payroll', { level: 'private' })
  list(
    @ZQuery(receivablesQuerySchema) query: z.infer<typeof receivablesQuerySchema>,
  ): Promise<CursorPage<Receivable>> {
    return this.queries.list(query);
  }

  /** P5.RCV.08 — the caller's own receivables, whatever the query says. */
  @Get('me/receivables')
  @Header('Cache-Control', 'no-store')
  @Self()
  mine(): Promise<{ items: Receivable[] }> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    return this.queries.mine(userId);
  }

  /** P5.RCV.02 — the receivable with every repayment. */
  @Get('receivables/:id')
  @Header('Cache-Control', 'no-store')
  @CanView('payroll', { level: 'private' })
  detail(@Param('id') id: string): Promise<Receivable> {
    return this.queries.detail(id);
  }

  /** P5.RCV.03 — 201 with the receivable; a replay is 200 with `Idempotent-Replayed` (the interceptor). */
  @Post('receivables')
  @Header('Cache-Control', 'no-store')
  @Can('receivable.issue', { level: 'private' })
  @Idempotent()
  @Audited({ target: 'employee', actions: [RECEIVABLE_ISSUE] })
  async issue(
    @ZReasonBody(receivableCreateSchema) body: ReceivableCreate,
    @IdempotencyKey() key: string,
  ): Promise<Receivable> {
    const { row } = await this.receivables.issueByKey(body, key, actorOf());
    return this.one(row);
  }

  /** P5.RCV.04 — the instalment, the start date and the reason; `expected_updated_at` is required. */
  @Patch('receivables/:id')
  @Header('Cache-Control', 'no-store')
  @Can('receivable.issue', { level: 'private' })
  @Audited({ target: 'employee', actions: [RECEIVABLE_UPDATE] })
  async change(
    @Param('id') id: string,
    @ZReasonBody(receivableUpdateSchema) body: ReceivableUpdate,
  ): Promise<Receivable> {
    return this.one(await this.receivables.update(id, body, actorOf()));
  }

  /** P5.RCV.05 — a cash repayment; 201 with the receivable, a replay 200. */
  @Post('receivables/:id/repayments')
  @Header('Cache-Control', 'no-store')
  @Can('receivable.issue', { level: 'private' })
  @Idempotent()
  @Audited({ target: 'employee', actions: [RECEIVABLE_REPAY] })
  async repay(
    @Param('id') id: string,
    @ZReasonBody(repaymentCreateSchema) body: RepaymentCreate,
    @IdempotencyKey() key: string,
  ): Promise<Receivable> {
    const { row } = await this.receivables.repay(id, body, key, actorOf());
    return this.one(row);
  }

  private async one(row: ReceivableRow): Promise<Receivable> {
    const [receivable] = await this.presenter.present([row]);
    if (receivable === undefined) throw new Error('the presenter returned no receivable');
    return receivable;
  }
}

function actorOf(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined) throw new Error('no signed-in caller in the request context');
  return userId;
}
