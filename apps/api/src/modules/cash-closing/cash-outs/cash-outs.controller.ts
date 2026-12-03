import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  type PipeTransform,
  Post,
} from '@nestjs/common';
import {
  type CashOut,
  type CashOutCreate,
  type CashOutListItem,
  type CashOutListQuery,
  type CashOutReduced,
  type CashOutUpdate,
  type CashCancel,
  type CashReturnCreate,
  type CashReturn,
  type CashReturnListQuery,
  type CursorPage,
  ErrorCode,
  WarningCode,
  type ToBeReturned,
  type ToBeReturnedQuery,
  cashOutCreateSchema,
  cashCancelSchema,
  cashOutListQuerySchema,
  cashOutUpdateSchema,
  cashReturnCreateSchema,
  cashReturnListQuerySchema,
  toBeReturnedQuerySchema,
} from '@point/shared';
import type { z } from 'zod';

import { Can, CanView, Staff } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ZBody, ZQuery, ZodValidationPipe } from '../../../common/http/zod-validation.pipe.js';
import { Audited, IdempotencyKey, Idempotent } from '../../platform/index.js';
import { CashOutPresenter } from './cash-out-presenter.js';
import { CashOutReads } from './cash-out-reads.js';
import {
  CASH_OUT_CANCEL,
  CASH_OUT_CREATE,
  CASH_OUT_UPDATE,
  CashOutWrites,
  RECEIVABLE_CANCEL_AUDIT,
  RECEIVABLE_ISSUE_AUDIT,
  RECEIVABLE_UPDATE_AUDIT,
} from './cash-out-writes.js';
import { CashReturnReads } from './cash-return-reads.js';
import {
  CASH_RETURN_CANCEL,
  CASH_RETURN_CREATE,
  type CreatedReturn,
  CashReturnWrites,
} from './cash-return-writes.js';

/** The answer of a return write: the cash out (or reduced) and, when a reversal was written, `warnings[]`. */
type ReturnAnswer = (CashOut | CashOutReduced) & {
  readonly warnings?: readonly { code: string; params: Record<string, string> }[];
};

/** A missing or blank reason member is 400 `reason_required` on its own field, before the other members (D11). */
class ReasonPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(
    private readonly field: 'edit_reason' | 'reason',
    private readonly schema: S,
  ) {}

  transform(value: unknown): z.infer<S> {
    const reason =
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)[this.field]
        : undefined;
    if (typeof reason !== 'string' || reason.trim() === '') {
      throw new ProblemException(ErrorCode.REASON_REQUIRED, 400, {
        errors: [{ field: this.field, code: ErrorCode.REASON_REQUIRED }],
      });
    }
    return new ZodValidationPipe(this.schema).transform(value);
  }
}

// Cash outs (design D2): P7.CSO.01 – 05 and P7.CRT.01. `to-be-returned` is declared before `:id`. The two
// `@Staff()` reads are the handler policy `cashout.read`: the handler filters by the `cashout.*` scope or `mine`.
@Controller('v1')
export class CashOutsController {
  constructor(
    private readonly writes: CashOutWrites,
    private readonly presenter: CashOutPresenter,
    private readonly reads: CashOutReads,
    private readonly returnReads: CashReturnReads,
    private readonly returnWrites: CashReturnWrites,
    private readonly prisma: PrismaService,
  ) {}

  /** P7.CSO.03 — 201 with the cash out; a replay is 200 with `Idempotent-Replayed` (the interceptor). */
  @Post('cash-outs')
  @Header('Cache-Control', 'no-store')
  @Can('cashout.create', { branch: 'body.branch_id' })
  @Idempotent()
  @Audited({ actions: [CASH_OUT_CREATE, RECEIVABLE_ISSUE_AUDIT] })
  async create(
    @ZBody(cashOutCreateSchema) body: CashOutCreate,
    @IdempotencyKey() key: string,
  ): Promise<CashOut> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    const created = await this.writes.create(body, key, userId);
    return this.presenter.present(this.prisma, created.row, {
      receivable_id: created.receivable_id,
      expense_id: created.expense_id,
    });
  }

  /** P7.CSO.01 — the page of cash outs in the caller's scope, or their own with `mine=true`. */
  @Get('cash-outs')
  @Header('Cache-Control', 'no-store')
  @Staff()
  list(
    @ZQuery(cashOutListQuerySchema) query: CashOutListQuery,
  ): Promise<CursorPage<CashOutListItem>> {
    return this.reads.list(this.prisma, query);
  }

  /** P7.CSO.02 — the owed must-return cash outs; declared before `:id`. */
  @Get('cash-outs/to-be-returned')
  @Header('Cache-Control', 'no-store')
  @Staff()
  toBeReturned(@ZQuery(toBeReturnedQuerySchema) query: ToBeReturnedQuery): Promise<ToBeReturned> {
    return this.reads.toBeReturned(this.prisma, query);
  }

  /** P7.CSO.04 — one cash out inside the scope, or the caller's own; else 404. */
  @Get('cash-outs/:id')
  @Header('Cache-Control', 'no-store')
  @Staff()
  get(@Param('id') id: string): Promise<CashOut> {
    return this.reads.get(this.prisma, id);
  }

  /** P7.CSO.05 — edit with a reason; no `Idempotency-Key` (state-based). */
  @Patch('cash-outs/:id')
  @Header('Cache-Control', 'no-store')
  @Can('cashout.update', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [CASH_OUT_UPDATE, RECEIVABLE_UPDATE_AUDIT] })
  async edit(
    @Param('id') id: string,
    @Body(new ReasonPipe('edit_reason', cashOutUpdateSchema)) body: CashOutUpdate,
  ): Promise<CashOut> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    const row = await this.writes.edit(id, body, userId);
    return this.presenter.present(this.prisma, row);
  }

  /** P7.CSO.06 — cancel with a reason; a repeat is 200 (state-based, no `Idempotency-Key`). */
  @Post('cash-outs/:id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('cashout.delete', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [CASH_OUT_CANCEL, RECEIVABLE_CANCEL_AUDIT] })
  async cancel(
    @Param('id') id: string,
    @Body(new ReasonPipe('reason', cashCancelSchema)) body: CashCancel,
  ): Promise<CashOut> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    return this.presenter.present(this.prisma, await this.writes.cancel(id, body.reason, userId));
  }

  /** P7.CRT.02 — 201 (a replay 200); the policy `cashout.return` on the returning branch is decided in the handler. */
  @Post('cash-outs/:id/returns')
  @Header('Cache-Control', 'no-store')
  @Staff()
  @Idempotent()
  @Audited({ actions: [CASH_RETURN_CREATE] })
  async createReturn(
    @Param('id') id: string,
    @ZBody(cashReturnCreateSchema) body: CashReturnCreate,
    @IdempotencyKey() key: string,
  ): Promise<ReturnAnswer> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    return this.returnAnswer(await this.returnWrites.create(id, body, key, userId));
  }

  /** P7.CRT.03 — cancel a return with a reason; a repeat is 200. */
  @Post('cash-returns/:id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('cashout.delete', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [CASH_RETURN_CANCEL] })
  async cancelReturn(
    @Param('id') id: string,
    @Body(new ReasonPipe('reason', cashCancelSchema)) body: CashCancel,
  ): Promise<ReturnAnswer> {
    const userId = RequestContext.current()?.user_id;
    if (userId === undefined) throw new Error('no signed-in caller in the request context');
    const row = await this.returnWrites.cancel(id, body.reason, userId);
    return this.presenter.forReturner(this.prisma, row);
  }

  /** The `CashOut` (or reduced) answer; `warnings[]` carries `charged_to_expense` when a reversal was written. */
  private async returnAnswer(done: CreatedReturn): Promise<ReturnAnswer> {
    const answer = await this.presenter.forReturner(this.prisma, done.cash_out);
    if (done.reversal_expense_id === null) return answer;
    return {
      ...answer,
      warnings: [
        {
          code: WarningCode.CHARGED_TO_EXPENSE,
          params: { expense_id: done.reversal_expense_id },
        },
      ],
    };
  }

  /** P7.CRT.01 — the returns of the returning drawers in the caller's scope. */
  @Get('cash-returns')
  @Header('Cache-Control', 'no-store')
  @CanView('cashout')
  returns(
    @ZQuery(cashReturnListQuerySchema) query: CashReturnListQuery,
  ): Promise<CursorPage<CashReturn>> {
    return this.returnReads.list(this.prisma, query);
  }
}
