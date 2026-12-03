import {
  type Room,
  SALE_CHANGES,
  branchRoom,
  paymentVoided,
  saleCancelled,
  saleFinished,
  saleUpdated,
  userRoom,
} from '@point/shared';

import type { DomainEvent } from '../../../common/events/domain-events.js';

// The Part 4 sale events (P4-RULE-21 · Part 4 §10 · add-realtime-gateway design D9): pure builders, one per
// event, each returning a `DomainEvent` whose `rooms` is a top-level member. The payload holds ids, the
// receipt number and dates only — never an amount (ADR-008 · owner RT-11 = B). `branch_id` and
// `actor_user_id` are the two members the envelope lifts out of `data` (design D3).

/** Who hears a walk-in event: the branch, and the users of the performer and of the recorder (D9). */
export interface WalkinParties {
  readonly branch_id: string;
  /** `employees.user_id` of the performer; null when that employee has no user. */
  readonly performer_user_id: string | null;
  /** `visits.started_by_user_id`; null for a sale with no visit. */
  readonly recorder_user_id: string | null;
}

export type SaleChange = (typeof SALE_CHANGES)[number];

/** `branch:` first, then the distinct `user:` rooms in alphabetical order — no room twice. */
export function walkinRooms(parties: WalkinParties): Room[] {
  const users = [parties.performer_user_id, parties.recorder_user_id].filter(
    (id): id is string => id !== null,
  );
  return [branchRoom(parties.branch_id), ...[...new Set(users)].sort().map(userRoom)];
}

const visitMember = (visitId: string | null): { visit_id?: string } =>
  visitId === null ? {} : { visit_id: visitId };

export const saleEvents = {
  /** `sale.updated` — `lines` or `payments` on this change (the other two come with their changes). */
  updated(
    sale: { readonly id: string; readonly visit_id: string | null },
    change: Extract<SaleChange, 'lines' | 'payments'>,
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent {
    return {
      name: saleUpdated.name,
      payload: {
        sale_id: sale.id,
        ...visitMember(sale.visit_id),
        change,
        branch_id: parties.branch_id,
        actor_user_id: actorUserId,
      },
      rooms: walkinRooms(parties),
    };
  },

  /** `sale.finished` — ids, receipt number and business date; the total stays out. */
  finished(
    sale: {
      readonly id: string;
      readonly visit_id: string | null;
      readonly receipt_number: string;
      readonly business_date: string;
    },
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent {
    return {
      name: saleFinished.name,
      payload: {
        sale_id: sale.id,
        ...visitMember(sale.visit_id),
        receipt_number: sale.receipt_number,
        business_date: sale.business_date,
        finished_by_user_id: actorUserId,
        branch_id: parties.branch_id,
        actor_user_id: actorUserId,
      },
      rooms: walkinRooms(parties),
    };
  },

  /** `sale.cancelled` — INCOMPLETE cancels the sale of the visit. */
  cancelled(
    sale: { readonly id: string; readonly visit_id: string | null },
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent {
    return {
      name: saleCancelled.name,
      payload: {
        sale_id: sale.id,
        ...visitMember(sale.visit_id),
        branch_id: parties.branch_id,
        actor_user_id: actorUserId,
      },
      rooms: walkinRooms(parties),
    };
  },

  /** `payment.voided` — the branch and the performer only (Part 4 §10: no recorder); not coalesced. */
  paymentVoided(
    payment: { readonly id: string },
    sale: { readonly id: string },
    parties: WalkinParties,
    actorUserId: string,
  ): DomainEvent {
    return {
      name: paymentVoided.name,
      payload: {
        payment_id: payment.id,
        sale_id: sale.id,
        branch_id: parties.branch_id,
        actor_user_id: actorUserId,
      },
      rooms: walkinRooms({ ...parties, recorder_user_id: null }),
    };
  },
};
