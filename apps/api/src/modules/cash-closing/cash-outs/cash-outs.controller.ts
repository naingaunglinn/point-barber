import { Controller, Header, Post } from '@nestjs/common';
import { type CashOut, type CashOutCreate, cashOutCreateSchema } from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited, IdempotencyKey, Idempotent } from '../../platform/index.js';
import { CashOutPresenter } from './cash-out-presenter.js';
import { CASH_OUT_CREATE, CashOutWrites, RECEIVABLE_ISSUE_AUDIT } from './cash-out-writes.js';

// Cash outs, the writes of this part (design D2): P7.CSO.03. The other routes come with the reads and the edit parts.
@Controller('v1')
export class CashOutsController {
  constructor(
    private readonly writes: CashOutWrites,
    private readonly presenter: CashOutPresenter,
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
}
