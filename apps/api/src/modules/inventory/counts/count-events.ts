import { Injectable } from '@nestjs/common';
import type { StockCount } from '@point/shared';

import { DomainEvents } from '../../../common/events/domain-events.js';

// The events of a count (add-stock-counts design D12 · Part 6 §11 · API-RT-02 / 03 · owner RT-11 = B), collected
// inside the write's transaction and delivered after the commit — never after a rollback, so a refusal collects
// none. `stock.count_updated` goes to the room of the count's branch with ids, the status and the progress only (no
// expected quantity, no name, no note); `stock.count_posted` is the in-process event the notifier hears — it has no
// rooms, so no socket gets it.

export const COUNT_UPDATED = 'stock.count_updated';
export const COUNT_POSTED = 'stock.count_posted';

export interface CountPostedEvent {
  readonly count_id: string;
  readonly branch_id: string;
  readonly different: number;
  readonly short_quantity: number;
  readonly over_quantity: number;
  readonly actor_user_id: string;
}

@Injectable()
export class CountEvents {
  constructor(private readonly events: DomainEvents) {}

  /** After start, entry, add, post and cancel: the count as the write left it. */
  updated(count: Pick<StockCount, 'id' | 'branch_id' | 'status' | 'progress'>): void {
    this.events.collect({
      name: COUNT_UPDATED,
      payload: {
        count_id: count.id,
        status: count.status,
        counted: count.progress.counted,
        total: count.progress.total,
      },
      rooms: [`branch:${count.branch_id}`],
    });
  }

  /** After a post that wrote at least one movement (owner D9 / F12). */
  posted(event: CountPostedEvent): void {
    this.events.collect({ name: COUNT_POSTED, payload: { ...event } });
  }
}
