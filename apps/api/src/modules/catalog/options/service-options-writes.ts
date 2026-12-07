import { Injectable } from '@nestjs/common';
import { type OptionsSetBody, type OptionsViewDto, branchRoom } from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { type OptionsWarning, ServiceOptions } from './service-options.js';

// P2.OPT.02 as one business action (add-option-services design D2 / D4): one transaction, the options write,
// one audit row `service.options_set` with `branch_id` NULL — the options are company master data
// (P2-RULE-12) — and none when the body equals what is stored (reading 13 · API-AUD-01). A changed write
// also collects `catalogue.changed { entity: 'options', id }` (Part 2 §13 · API-RT-01 – 03 · D4 step 8) for the
// `branch:<id>` room of every branch — the options are company-wide, so the event names no `branch_id`.

export const SERVICE_OPTIONS_SET = 'service.options_set';

@Injectable()
export class ServiceOptionsWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly options: ServiceOptions,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly people: PeopleDirectory,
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
        this.events.collect({
          name: 'catalogue.changed',
          payload: { entity: 'options', id: serviceId.toLowerCase() },
          rooms: (await this.people.allBranchIds()).map(branchRoom),
        });
      } else {
        this.audit.skip();
      }
      return { ...result.view, warnings: result.warnings };
    });
  }
}
