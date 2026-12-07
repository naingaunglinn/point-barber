import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { DomainEvents } from '../../../common/events/domain-events.js';
import { Notifications } from '../../platform/index.js';

// `PurchaseNotifier` — the two notifications of add-purchases (design D10 · P6.PUR.06 / 07 · Part 6 §11 · PU12 ★ ·
// AD-NTF-03 · P8-RULE-02). The writes collect an in-process event inside their transaction; the handler runs after the
// commit as a background task and calls `Notifications.emit` in a transaction of its own, so a throwing emit never
// touches the purchase (a failure is logged by the background task). Payloads hold ids and counts only — no amount and
// no supplier, product, branch or person name (ADR-008 · RT-11 = B).

/** In-process events: no `rooms`, so they never reach a socket. */
export const PURCHASE_POST_REQUESTED = 'purchase.post_requested';
export const PURCHASE_POSTED = 'purchase.posted';
/** The realtime event of a post (API-RT-02): its `rooms` are `branch:<id>` of every line branch. */
export const STOCK_PURCHASE_POSTED = 'stock.purchase_posted';

const POST_REQUESTED_CODE = 'stock.purchase_post_requested';
const POSTED_CODE = 'stock.purchase_posted';
const ENTITY = 'purchases';

const eventSchema = z.strictObject({
  purchase_id: z.uuid(),
  branch_ids: z.array(z.uuid()),
  line_count: z.int().min(1),
  actor_user_id: z.uuid(),
  created_by_user_id: z.uuid(),
});
export type PurchaseEvent = z.infer<typeof eventSchema>;

/** The distinct branches of a purchase's lines, in a stable order. */
export const branchIdsOf = (lines: readonly { readonly branch_id: string }[]): string[] =>
  [...new Set(lines.map((line) => line.branch_id))].sort();

@Injectable()
export class PurchaseNotifier {
  constructor(
    private readonly events: DomainEvents,
    private readonly notifications: Notifications,
  ) {}

  register(): void {
    this.events.on(PURCHASE_POST_REQUESTED, (event) => this.postRequested(event.payload));
    this.events.on(PURCHASE_POSTED, (event) => this.posted(event.payload));
  }

  /** Send to admin: the company-scope `purchase.post` holders (company admins when none) — rule 1; a repeat tells again. */
  private async postRequested(raw: unknown): Promise<void> {
    const event = eventSchema.parse(raw);
    await this.notifications.emit(POST_REQUESTED_CODE, {
      entity_type: ENTITY,
      entity_id: event.purchase_id,
      payload: {
        purchase_id: event.purchase_id,
        branch_ids: event.branch_ids,
        line_count: event.line_count,
      },
      link_params: { purchase_id: event.purchase_id },
      actor_user_id: event.actor_user_id,
    });
  }

  /** Post: the creator, when the poster is someone else — rule 3. */
  private async posted(raw: unknown): Promise<void> {
    const event = eventSchema.parse(raw);
    if (event.created_by_user_id === event.actor_user_id) return;
    await this.notifications.emit(POSTED_CODE, {
      entity_type: ENTITY,
      entity_id: event.purchase_id,
      payload: {
        purchase_id: event.purchase_id,
        branch_ids: event.branch_ids,
        line_count: event.line_count,
      },
      link_params: { purchase_id: event.purchase_id },
      recipients: [event.created_by_user_id],
      actor_user_id: event.actor_user_id,
    });
  }
}
