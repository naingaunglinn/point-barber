import { Controller, Get } from '@nestjs/common';
import {
  type GlobalSearchQuery,
  type GlobalSearchResult,
  globalSearchQuerySchema,
} from '@point/shared';

import { Staff } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { GlobalSearch } from './global-search.js';

// P1.SYS.04 — any signed-in staff user (the groups decide the reach). A read: no audit row, no event, and
// the query text (a name or a phone) is never logged — the request line carries the route pattern only
// (CG-OBS-03).
@Controller('v1/search')
export class SearchController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly search: GlobalSearch,
  ) {}

  @Get()
  @Staff()
  run(@ZQuery(globalSearchQuerySchema) query: GlobalSearchQuery): Promise<GlobalSearchResult> {
    const context = RequestContext.current();
    const grants = context?.grants;
    if (grants === undefined) throw new Error('search: the access guard built no grant set');
    return this.search.run(this.prisma, { grants, employeeId: context?.employee_id }, query);
  }
}
