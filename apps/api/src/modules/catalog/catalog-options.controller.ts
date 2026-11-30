import { Controller, Param, Put } from '@nestjs/common';
import { type OptionsSetBody, type OptionsViewDto, optionsSetSchema } from '@point/shared';

import { Can } from '../../common/access/declarations.js';
import { ZBody } from '../../common/http/zod-validation.pipe.js';
import { Audited } from '../platform/index.js';
import { type OptionsWarning } from './options/service-options.js';
import { SERVICE_OPTIONS_SET, ServiceOptionsWrites } from './options/service-options-writes.js';

// The options write of a service (add-option-services design D2): company master data, so
// `level: 'company'` — a holder at branch scope gets `company_scope_required`, a caller without
// `service.update` `forbidden` with `context.required` (API-PERM-02 · API-PERM-07 · ADR-012). The reads
// (P2.OPT.01 / 03) follow in the next part.
@Controller('v1')
export class CatalogOptionsController {
  constructor(private readonly writes: ServiceOptionsWrites) {}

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
}
