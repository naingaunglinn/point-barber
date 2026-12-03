import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { PeopleDirectory } from '../../people/index.js';
import type { WalkinParties } from '../../sales/index.js';
import { type VisitFacts, visitEvents } from './visit-events.js';

// Collects the Part 4 visit events inside the caller's transaction, after its last write (design D9). The
// event leaves only after the commit; a refusal, a replay and a repeat that changes nothing never reach it.

type PartiesOf = Pick<VisitFacts, 'branch_id' | 'performed_by_employee_id'> & {
  readonly started_by_user_id: string;
};

@Injectable()
export class VisitEventCollector {
  constructor(
    private readonly events: DomainEvents,
    private readonly people: PeopleDirectory,
  ) {}

  /** The branch, the performer's user and the recorder (a visit has two rooms on `main` — D9). */
  async partiesOf(tx: Tx, visit: PartiesOf): Promise<WalkinParties> {
    return {
      branch_id: visit.branch_id,
      performer_user_id: await this.people.userIdOfEmployee(tx, visit.performed_by_employee_id),
      recorder_user_id: visit.started_by_user_id,
    };
  }

  async started(
    tx: Tx,
    visit: VisitFacts & PartiesOf,
    saleId: string,
    actorUserId: string,
  ): Promise<void> {
    this.events.collect(
      visitEvents.started(visit, saleId, await this.partiesOf(tx, visit), actorUserId),
    );
  }

  async completed(
    tx: Tx,
    visit: PartiesOf & { readonly id: string },
    saleId: string,
    actorUserId: string,
  ) {
    this.events.collect(
      visitEvents.completed(visit, saleId, await this.partiesOf(tx, visit), actorUserId),
    );
  }

  async incomplete(
    tx: Tx,
    visit: PartiesOf & { readonly id: string },
    saleId: string,
    actorUserId: string,
  ) {
    this.events.collect(
      visitEvents.incomplete(visit, saleId, await this.partiesOf(tx, visit), actorUserId),
    );
  }

  async finished(
    tx: Tx,
    visit: PartiesOf & { readonly id: string },
    saleId: string,
    actorUserId: string,
  ) {
    this.events.collect(
      visitEvents.finished(visit, saleId, await this.partiesOf(tx, visit), actorUserId),
    );
  }
}
