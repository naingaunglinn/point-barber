import { Controller, Get, Header } from '@nestjs/common';
import {
  type AuditEvent,
  type AuditEventList,
  type AuditListQuery,
  auditListQuerySchema,
} from '@point/shared';
import { z } from 'zod';

import { Can } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZParam, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { type AuditCaller, AuditReadService } from './audit-read.service.js';

// P8.AUD.01 / 02 (add-audit-log-screen design D1): `audit.view` held through any assignment — a caller without it
// is 403 `forbidden` with `context.required = "audit.view"`. The row filter of P8-RULE-06 is the service's predicate:
// the declaration is `level: 'shared'` (holders only), the way the report routes do it, because the row-level
// declaration of API-PERM-02 (`branch: 'row'`) has no resolver in the guard. No `orSelf`: a barber never reads his own
// row without the code. The log has no write route (D-AUD-02): a DELETE, PATCH or POST answers the router's 404.

const idParam = z.object({ id: z.uuid() });

function caller(): AuditCaller {
  const context = RequestContext.current();
  if (context?.grants === undefined || context.user_id === undefined) {
    throw new Error('audit: the access guard built no grant set or user');
  }
  return { grants: context.grants, userId: context.user_id };
}

@Controller('v1/audit-events')
export class AuditReadController {
  constructor(private readonly service: AuditReadService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Can('audit.view', { level: 'shared' })
  list(@ZQuery(auditListQuerySchema) query: AuditListQuery): Promise<AuditEventList> {
    return this.service.list(caller(), query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @Can('audit.view', { level: 'shared' })
  get(@ZParam(idParam) params: { id: string }): Promise<AuditEvent> {
    return this.service.get(caller(), params.id);
  }
}
