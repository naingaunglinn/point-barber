import { Controller, Get, Param, Put } from '@nestjs/common';
import {
  ErrorCode,
  type OptionsSetBody,
  type OptionsViewDto,
  type VariantCellDto,
  type VariantsQuery,
  optionsSetSchema,
  todayMmt,
  variantsQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../common/access/access-context.js';
import { Can, Staff } from '../../common/access/declarations.js';
import { inReadScope, toReadScope } from '../../common/access/read-scope.js';
import { Clock } from '../../common/clock/clock.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { ProblemException } from '../../common/http/problem.exception.js';
import { isUuid } from '../../common/http/uuid-v7.js';
import { ZBody, ZQuery } from '../../common/http/zod-validation.pipe.js';
import { Audited } from '../platform/index.js';
import { type OptionsWarning, ServiceOptions } from './options/service-options.js';
import { SERVICE_OPTIONS_SET, ServiceOptionsWrites } from './options/service-options-writes.js';
import { VariantCells } from './options/variant-cells.js';
import { OptionsRepository } from './repositories/options.repository.js';

// The options of a service (add-option-services design D2). The write is company master data, so
// `level: 'company'` — a holder at branch scope gets `company_scope_required`, a caller without
// `service.update` `forbidden` with `context.required` (API-PERM-02 · API-PERM-07 · ADR-012). The two reads
// are open to any signed-in staff member (P2-RULE-11): an archived service is read by `service.view⁺` only.
@Controller('v1')
export class CatalogOptionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly repository: OptionsRepository,
    private readonly options: ServiceOptions,
    private readonly cells: VariantCells,
    private readonly writes: ServiceOptionsWrites,
  ) {}

  /** P2.OPT.01 — groups, values and variants; a SIMPLE service has none. */
  @Get('services/:id/options')
  @Staff()
  async view(@Param('id') id: string): Promise<OptionsViewDto> {
    const service = isUuid(id) ? await this.repository.service(this.prisma, id) : null;
    if (service === null || (service.archived_at !== null && !this.management())) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
    return this.options.view(this.prisma, id.toLowerCase());
  }

  /** P2.OPT.02 — replace the groups and values; the variants are regenerated (P2-RULE-02). */
  @Put('services/:id/options')
  @Can('service.update', { level: 'company' })
  @Audited({ actions: [SERVICE_OPTIONS_SET] })
  put(
    @Param('id') id: string,
    @ZBody(optionsSetSchema) body: OptionsSetBody,
  ): Promise<OptionsViewDto & { warnings: readonly OptionsWarning[] }> {
    return this.writes.put(id, body);
  }

  /** P2.OPT.03 — the cells at a branch; a branch outside the read scope is an empty list (reading 6). */
  @Get('services/:id/variants')
  @Staff()
  async variants(
    @Param('id') id: string,
    @ZQuery(variantsQuerySchema) query: VariantsQuery,
  ): Promise<{ items: VariantCellDto[] }> {
    const asOf = query.as_of ?? todayMmt(this.clock.now());
    const inScope = inReadScope(toReadScope(AccessContext.scope()), query.branch_id);
    // An unknown service is a 404 even outside the scope; the empty list is for a known one.
    const items = await this.cells.resolve(
      this.prisma,
      { serviceId: id, branchId: query.branch_id, locationType: query.location_type, asOf },
      this.management(),
    );
    return { items: inScope ? items : [] };
  }

  /** `service.view⁺` — the caller may read an archived service (P2-RULE-11). */
  private management(): boolean {
    return AccessContext.viewScope('service') !== null;
  }
}
