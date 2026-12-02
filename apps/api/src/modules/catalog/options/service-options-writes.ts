import { Injectable } from '@nestjs/common';
import type { OptionsSetBody, OptionsViewDto } from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { Audit } from '../../platform/index.js';
import { type OptionsWarning, ServiceOptions } from './service-options.js';

// P2.OPT.02 as one business action (add-option-services design D2 / D4): one transaction, the options write,
// one audit row `service.options_set` with `branch_id` NULL — the options are company master data
// (P2-RULE-12) — and none when the body equals what is stored (reading 13 · API-AUD-01).

export const SERVICE_OPTIONS_SET = 'service.options_set';

@Injectable()
export class ServiceOptionsWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly options: ServiceOptions,
    private readonly audit: Audit,
  ) {}

  put(
    serviceId: string,
    body: OptionsSetBody,
  ): Promise<OptionsViewDto & { warnings: readonly OptionsWarning[] }> {
    return this.runner.run(async (tx) => {
      const result = await this.options.set(tx, serviceId, body);
      if (result.changed) {
        await this.audit.emit({
          action: SERVICE_OPTIONS_SET,
          entity_type: 'services',
          entity_id: serviceId.toLowerCase(),
          branch_id: null,
          before: { groups: result.before },
          after: { groups: result.view.groups },
        });
      } else {
        this.audit.skip();
      }
      return { ...result.view, warnings: result.warnings };
    });
  }
}
