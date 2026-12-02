import { Controller, Get, Header, Param } from '@nestjs/common';
import { type CursorPage, type Receivable, receivablesQuerySchema } from '@point/shared';
import type { z } from 'zod';

import { CanView, Self } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { ReceivableQueries } from './receivable-queries.js';

// Receivables, the reads (P5.RCV.01 / 02 / 08 · design D2). Receivable data are private: a holder of
// `payroll.*` at branch scope is refused by the guard (403 `company_scope_required`), a list is not
// scope-filtered. The writes (P5.RCV.03 – 06) and the outstanding list (P5.RCV.07) come in later parts.
@Controller('v1')
export class ReceivablesController {
  constructor(private readonly queries: ReceivableQueries) {}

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
}
