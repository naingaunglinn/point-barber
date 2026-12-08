import { Injectable } from '@nestjs/common';
import { branchRoom, businessDateOf, userRoom } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { Notifications } from '../../platform/index.js';
import { StockLedgerRepository } from '../repositories/stock-ledger.repository.js';
import type { LevelRow } from './level-row.js';
import { effectiveThreshold, isLow } from './stock-state.js';

// Low stock (add-stock-levels-usage design D6 · P6-RULE-04 · D-STK-06 · research E6): evaluated on every
// touched level row after the cache changed, after a threshold change and after a recompute. A crossing
// collects two events inside the caller's transaction (delivered after the commit, never after a rollback): the
// realtime `stock.low` for the room of the branch and the `user:` room of each recipient, and the in-process
// `stock.low_crossed` that `StockNotifier` turns into the notification (D12).

/** The realtime event of a crossing (Part 6 §11): ids and the two counts only (RT-11 = B). */
export const STOCK_LOW = 'stock.low';
/** The in-process event of a crossing: no `rooms`, so no socket gets it. It carries what the notification needs. */
export const STOCK_LOW_CROSSED = 'stock.low_crossed';
/** The code whose holders see low stock (P6-RULE-04). */
const RELATED_CODE = 'stock.view';

/** What one evaluation does to `low_stock_notified_at`. */
export type LowStockStep = 'cross' | 'rearm' | 'none';

export interface LowStockInput {
  readonly quantity_on_hand: number;
  readonly low_stock_threshold: number | null;
  readonly default_low_stock_threshold: number | null;
  readonly low_stock_notified_at: Date | null;
}

/**
 * Low and not yet notified → `cross` (set the flag, notify once); not low and notified → `rearm` (clear it
 * so the next crossing notifies again); otherwise `none` — a row that stays low is not notified again, and
 * a row with no threshold at all is never low, so its stale flag is cleared.
 */
export function lowStockStep(level: LowStockInput): LowStockStep {
  const threshold = effectiveThreshold(
    level.low_stock_threshold,
    level.default_low_stock_threshold,
  );
  const low = isLow(level.quantity_on_hand, threshold);
  const notified = level.low_stock_notified_at !== null;
  if (low && !notified) return 'cross';
  if (!low && notified) return 'rearm';
  return 'none';
}

/** A row that has just crossed to low: what the event and the notification of part A5 carry. */
export interface Crossing {
  readonly level_id: string;
  readonly branch_id: string;
  readonly product_id: string;
  readonly quantity_on_hand: number;
  readonly threshold: number;
  /** The `low_stock_notified_at` just written. */
  readonly notified_at: Date;
}

@Injectable()
export class LowStock {
  constructor(
    private readonly repository: StockLedgerRepository,
    private readonly notifications: Notifications,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Writes `low_stock_notified_at` of every row that crossed or re-armed (the caller holds the level locks)
   * and returns the crossings, in the order of `levels`.
   */
  async evaluate(tx: Tx, levels: readonly LevelRow[], now: Date): Promise<Crossing[]> {
    return (await this.apply(tx, levels, now)).crossings;
  }

  /** `evaluate`, with the rows as they stand after it (the flag set or cleared). */
  async apply(
    tx: Tx,
    levels: readonly LevelRow[],
    now: Date,
  ): Promise<{ readonly crossings: Crossing[]; readonly levels: LevelRow[] }> {
    const crossings: Crossing[] = [];
    const after: LevelRow[] = [];
    for (const level of levels) {
      const step = lowStockStep(level);
      if (step === 'none') {
        after.push(level);
        continue;
      }
      const notifiedAt = step === 'cross' ? now : null;
      await this.repository.setNotifiedAt(tx, level.id, notifiedAt);
      after.push({ ...level, low_stock_notified_at: notifiedAt });
      const threshold = effectiveThreshold(
        level.low_stock_threshold,
        level.default_low_stock_threshold,
      );
      // A crossing is low, so a threshold exists.
      if (step === 'cross' && threshold !== null) {
        const crossing: Crossing = {
          level_id: level.id,
          branch_id: level.branch_id,
          product_id: level.product_id,
          quantity_on_hand: level.quantity_on_hand,
          threshold,
          notified_at: now,
        };
        crossings.push(crossing);
        await this.announce(tx, crossing, now);
      }
    }
    return { crossings, levels: after };
  }

  /**
   * P6-RULE-04 (D6): the recipients of a crossing at branch B are the company-scope holders of `stock.view`
   * (the company admins when none) together with the branch's holders — computed here, inside the
   * transaction, so the event and the notification name the same users; #18's rule 2 alone would drop a
   * company-scope holder who is not assigned to B. The actor is not removed (`exclude_actor` false).
   */
  private async announce(tx: Tx, crossing: Crossing, now: Date): Promise<void> {
    const company = await this.notifications.admins(tx, { related_code: RELATED_CODE });
    const branch = await this.notifications.branchManagers(tx, {
      related_code: RELATED_CODE,
      branch_id: crossing.branch_id,
      on_date: businessDateOf(now),
    });
    const recipients = [...new Set([...company, ...branch])].sort();
    const payload = {
      branch_id: crossing.branch_id,
      product_id: crossing.product_id,
      quantity_on_hand: crossing.quantity_on_hand,
      threshold: crossing.threshold,
    };
    this.events.collect({
      name: STOCK_LOW,
      payload,
      rooms: [branchRoom(crossing.branch_id), ...recipients.map(userRoom)],
    });
    this.events.collect({
      name: STOCK_LOW_CROSSED,
      payload: {
        ...payload,
        level_id: crossing.level_id,
        notified_at: crossing.notified_at.toISOString(),
        recipients,
      },
    });
  }
}
