import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import { DomainEvents } from '../../../common/events/domain-events.js';
import { Notifications } from '../../platform/index.js';
import { COUNT_POSTED } from './count-events.js';

// `stock.count_posted` after the commit (add-stock-counts design D12 · Part 6 §11 · P8-RULE-02 · owner D9 / F12):
// rule 1 gives the company-scope holders of `stock.count` (company admins when there is none) minus the poster
// (#18 D4). The payload holds ids and counts only (owner RT-11 = B); the text is rendered from them. `Notifications`
// opens its own transaction and runs as a background task, so a failure is logged and the post stays committed.

const posted = z.object({
  count_id: z.uuid(),
  branch_id: z.uuid(),
  different: z.int().min(0),
  short_quantity: z.int().min(0),
  over_quantity: z.int().min(0),
  actor_user_id: z.uuid(),
});

@Injectable()
export class CountNotifier implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly notifications: Notifications,
  ) {}

  onModuleInit(): void {
    this.events.on(COUNT_POSTED, async (event) => {
      const input = posted.parse(event.payload);
      await this.notifications.emit('stock.count_posted', {
        branch_id: input.branch_id,
        entity_type: 'stock_counts',
        entity_id: input.count_id,
        payload: {
          count_id: input.count_id,
          branch_id: input.branch_id,
          different: input.different,
          short_quantity: input.short_quantity,
          over_quantity: input.over_quantity,
        },
        link_params: { count_id: input.count_id },
        actor_user_id: input.actor_user_id,
        occurrence: `count_posted:${input.count_id}`,
      });
    });
  }
}
