import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import { DomainEvents } from '../../../common/events/domain-events.js';
import { Notifications } from '../../platform/index.js';
import { STOCK_LOW_CROSSED } from './low-stock.js';

// `StockNotifier` — the three notifications of add-stock-levels-usage (design D12 · P8-RULE-02 · Part 6 §11 · owner
// D6 / D9 / F12 · RT-11 = B). The writes collect an in-process event inside their transaction; the handlers run after
// the commit as background tasks and call `Notifications.emit` in a transaction of their own, so a failure is logged
// and never touches the stock write. Payloads hold ids and counts only — no product, branch or person name, no note
// and no amount; the text is rendered from them. No toast (AD-NTF-03 lists no stock type except the transfer).

/** The in-process event of a committed manual adjustment: no `rooms`, so no socket gets it (Part 6 §11 has none). */
export const STOCK_ADJUSTED = 'stock.adjusted';

const crossed = z.strictObject({
  level_id: z.uuid(),
  branch_id: z.uuid(),
  product_id: z.uuid(),
  quantity_on_hand: z.int(),
  threshold: z.int(),
  notified_at: z.iso.datetime(),
  recipients: z.array(z.uuid()),
});

const adjusted = z.strictObject({
  movement_id: z.uuid(),
  branch_id: z.uuid(),
  product_id: z.uuid(),
  quantity_delta: z.int(),
  reason_id: z.uuid(),
  actor_user_id: z.uuid(),
});

@Injectable()
export class StockNotifier implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly notifications: Notifications,
  ) {}

  onModuleInit(): void {
    this.events.on(STOCK_LOW_CROSSED, (event) => this.onLow(event.payload));
    this.events.on(STOCK_ADJUSTED, (event) => this.onAdjusted(event.payload));
  }

  /**
   * One `stock.low` per crossing to the recipients the write computed under the level lock (D6). `occurrence` names
   * the crossing by its row and its `low_stock_notified_at`, so a retried handler never notifies twice for one
   * crossing while the next crossing (a new instant) notifies again.
   */
  async onLow(raw: unknown): Promise<void> {
    const event = crossed.parse(raw);
    await this.notifications.emit('stock.low', {
      branch_id: event.branch_id,
      entity_type: 'branch_stock_levels',
      entity_id: event.level_id,
      payload: {
        branch_id: event.branch_id,
        product_id: event.product_id,
        quantity_on_hand: event.quantity_on_hand,
        threshold: event.threshold,
      },
      link_params: { branch_id: event.branch_id, product_id: event.product_id },
      recipients: event.recipients,
      occurrence: `low:${event.level_id}:${event.notified_at}`,
    });
  }

  /** `stock.adjusted` to the company-scope `stock.adjust` holders (company admins when none) but the actor (rule 1). */
  async onAdjusted(raw: unknown): Promise<void> {
    const event = adjusted.parse(raw);
    await this.notifications.emit('stock.adjusted', {
      branch_id: event.branch_id,
      entity_type: 'stock_movements',
      entity_id: event.movement_id,
      payload: {
        movement_id: event.movement_id,
        branch_id: event.branch_id,
        product_id: event.product_id,
        quantity_delta: event.quantity_delta,
        reason_id: event.reason_id,
      },
      link_params: { movement_id: event.movement_id },
      actor_user_id: event.actor_user_id,
    });
  }
}
