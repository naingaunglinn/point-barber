import {
  VisitStatus,
  toMmtIso,
  visitCompleted,
  visitFinished,
  visitIncomplete,
  visitStarted,
} from '@point/shared';

import type { DomainEvent } from '../../../common/events/domain-events.js';
import { type WalkinParties, walkinRooms } from '../../sales/index.js';

// The Part 4 visit events (P4-RULE-21 · Part 4 §10 · add-realtime-gateway design D9): pure builders, the
// visit's own module building its own events (CG-ARCH-01). Rooms and payload follow `saleEvents`: ids and
// status only, `rooms` a top-level member, `branch_id` and `actor_user_id` lifted by the envelope.

export interface VisitFacts {
  readonly id: string;
  readonly branch_id: string;
  readonly booking_id: string | null;
  readonly performed_by_employee_id: string;
  readonly proxy_reason: number | null;
  readonly started_at: Date;
  readonly is_late_entry: boolean;
}

const statusEvent = (
  name: string,
  status: number,
  visit: { readonly id: string },
  saleId: string,
  parties: WalkinParties,
  actorUserId: string,
): DomainEvent => ({
  name,
  payload: {
    visit_id: visit.id,
    sale_id: saleId,
    status,
    branch_id: parties.branch_id,
    actor_user_id: actorUserId,
  },
  rooms: walkinRooms(parties),
});

export const visitEvents = {
  /** `visit.started` — `proxy_reason` is null for an own START (P4.VIS.03). */
  started(
    visit: VisitFacts,
    saleId: string,
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent {
    return {
      name: visitStarted.name,
      payload: {
        visit_id: visit.id,
        sale_id: saleId,
        performed_by_employee_id: visit.performed_by_employee_id,
        ...(visit.booking_id === null ? {} : { booking_id: visit.booking_id }),
        started_at: toMmtIso(visit.started_at),
        is_late_entry: visit.is_late_entry,
        proxy_reason: visit.proxy_reason,
        branch_id: parties.branch_id,
        actor_user_id: actorUserId,
      },
      rooms: walkinRooms(parties),
    };
  },

  completed: (
    visit: { readonly id: string },
    saleId: string,
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent =>
    statusEvent(visitCompleted.name, VisitStatus.COMPLETED, visit, saleId, parties, actorUserId),

  incomplete: (
    visit: { readonly id: string },
    saleId: string,
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent =>
    statusEvent(visitIncomplete.name, VisitStatus.INCOMPLETE, visit, saleId, parties, actorUserId),

  finished: (
    visit: { readonly id: string },
    saleId: string,
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent =>
    statusEvent(visitFinished.name, VisitStatus.FINISHED, visit, saleId, parties, actorUserId),
};
