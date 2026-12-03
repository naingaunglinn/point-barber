import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { PeopleDirectory } from '../../people/index.js';
import type { VisitForSale } from '../ports/visits-port.js';
import { type SaleChange, type WalkinParties, saleEvents } from './sale-events.js';

// Collects the Part 4 sale events inside the caller's transaction, after its last write (design D9). The
// collected event leaves only after the commit; a refusal or a replay never reaches these calls.

type SaleFacts = {
  readonly id: string;
  readonly branch_id: string;
  readonly visit_id: string | null;
};

@Injectable()
export class SaleEventCollector {
  constructor(
    private readonly events: DomainEvents,
    private readonly people: PeopleDirectory,
  ) {}

  /** Who hears the events of this sale: the branch, the visit's performer and its recorder (a sale with no visit: the branch). */
  async partiesOf(
    tx: Tx,
    branchId: string,
    visit: Pick<VisitForSale, 'performed_by_employee_id' | 'started_by_user_id'> | null,
  ): Promise<WalkinParties> {
    if (visit === null)
      return { branch_id: branchId, performer_user_id: null, recorder_user_id: null };
    return {
      branch_id: branchId,
      performer_user_id: await this.people.userIdOfEmployee(tx, visit.performed_by_employee_id),
      recorder_user_id: visit.started_by_user_id,
    };
  }

  async updated(
    tx: Tx,
    sale: SaleFacts,
    visit: VisitForSale | null,
    change: Extract<SaleChange, 'lines' | 'payments'>,
    actorUserId: string,
  ): Promise<void> {
    const parties = await this.partiesOf(tx, sale.branch_id, visit);
    this.events.collect(saleEvents.updated(sale, change, parties, actorUserId));
  }

  /** The void of a payment: `sale.updated` `payments` and `payment.voided`, in that order. */
  async voided(
    tx: Tx,
    sale: SaleFacts,
    visit: VisitForSale | null,
    paymentId: string,
    actorUserId: string,
  ): Promise<void> {
    const parties = await this.partiesOf(tx, sale.branch_id, visit);
    this.events.collect(saleEvents.updated(sale, 'payments', parties, actorUserId));
    this.events.collect(saleEvents.paymentVoided({ id: paymentId }, sale, parties, actorUserId));
  }

  finished(
    sale: SaleFacts & { readonly receipt_number: string; readonly business_date: string },
    parties: WalkinParties,
    actorUserId: string,
  ): void {
    this.events.collect(saleEvents.finished(sale, parties, actorUserId));
  }

  cancelled(sale: SaleFacts, parties: WalkinParties, actorUserId: string): void {
    this.events.collect(saleEvents.cancelled(sale, parties, actorUserId));
  }
}
