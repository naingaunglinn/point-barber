import { Injectable } from '@nestjs/common';
import { branchRoom } from '@point/shared';

import type { Tx } from '../../common/database/transaction-runner.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { BranchCodes } from '../people/index.js';

// `catalogue.changed` of the catalogue writes (Part 2 §13 · API-RT-01 · API-RT-02 · API-RT-03 · add-service-catalogue
// design D13, task 6.4): collected inside the write's transaction, so it is sent after the commit and never for a
// rolled-back write. Ids only — `{ entity, id }`, with `branch_id` for a change that belongs to one branch.

@Injectable()
export class CatalogueAnnouncer {
  constructor(
    private readonly events: DomainEvents,
    private readonly branches: BranchCodes,
  ) {}

  /** A company-wide row (a category, a service): to the room of every branch, no `branch_id`. */
  async company(tx: Tx, entity: 'category' | 'service', id: string): Promise<void> {
    this.events.collect({
      name: 'catalogue.changed',
      payload: { entity, id },
      rooms: (await this.branches.allIds(tx)).map(branchRoom),
    });
  }

  /** The sale of a service at one branch: to that branch's room, carrying its id. */
  branch(serviceId: string, branchId: string): void {
    this.events.collect({
      name: 'catalogue.changed',
      payload: { entity: 'service', id: serviceId, branch_id: branchId },
      rooms: [branchRoom(branchId)],
    });
  }
}
