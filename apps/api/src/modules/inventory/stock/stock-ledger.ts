import { Injectable } from '@nestjs/common';
import { ErrorCode, StockState, type WarningDto, branchRoom } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uniqueViolationIndex } from '../../../common/database/errors.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { StockLedgerRepository } from '../repositories/stock-ledger.repository.js';
import type { LevelRow } from './level-row.js';
import { type Crossing, LowStock } from './low-stock.js';
import {
  CHANGE_SOURCE,
  type ChangeSource,
  type MovementInput,
  assertMovementShape,
} from './movement-input.js';
import { effectiveThreshold, stockState } from './stock-state.js';

// `StockLedger` — the one writer of stock (add-stock-levels-usage design D4 · D5 · P6-RULE-02 · P6-RULE-12 ·
// F-P6-04 / 05 · D-STK-06). `lock` takes the product rows `FOR SHARE` (by `id`) and then the level rows
// `FOR UPDATE` (by `branch_id`, `product_id`), always last in the caller's transaction; `post` locks, checks
// the shapes, appends one movement per input, adds the deltas to the cache, evaluates low stock and collects
// the events. Below zero is never refused (P6-RULE-03). The callers (usage and adjustment here; FINISH,
// refunds, purchases, transfers and counts later) run it inside `TransactionRunner.run`.

/** A (branch, product) pair of a stock write. */
export interface StockPair {
  readonly branch_id: string;
  readonly product_id: string;
}

/** The reference indexes of `stock_movements` (DB Part 6): a second movement of one reference. */
const REFERENCE_INDEXES: ReadonlySet<string> = new Set([
  'stock_movements_one_purchase',
  'stock_movements_one_transfer',
  'stock_movements_one_sale',
  'stock_movements_one_refund',
  'stock_movements_one_count_item',
]);

/** A movement as written: the input with its id and recorder. */
export type PostedMovement = MovementInput & {
  readonly id: string;
  readonly recorded_by_user_id: string;
};

export interface PostResult {
  readonly movements: PostedMovement[];
  /** The touched rows after the write, in the order their pair first appears in the input. */
  readonly levels: LevelRow[];
  /** `negative_stock` / `low_stock`, one per touched row that is negative or low (SL7 ★). */
  readonly warnings: WarningDto[];
  /** The rows that crossed to low in this call (the event and notification of part A5). */
  readonly crossings: Crossing[];
}

const pairKey = (pair: StockPair): string => `${pair.branch_id}:${pair.product_id}`;
/** Code-point order of the lower-case id text — the same order for every caller (P6-RULE-02). */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byPair = (a: StockPair, b: StockPair): number =>
  a.branch_id === b.branch_id
    ? compare(a.product_id, b.product_id)
    : compare(a.branch_id, b.branch_id);

/** The distinct pairs in order of first appearance. */
function distinct(pairs: readonly StockPair[]): StockPair[] {
  const seen = new Map<string, StockPair>();
  for (const pair of pairs) if (!seen.has(pairKey(pair))) seen.set(pairKey(pair), pair);
  return [...seen.values()];
}

@Injectable()
export class StockLedger {
  constructor(
    private readonly repository: StockLedgerRepository,
    private readonly lowStock: LowStock,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
  ) {}

  /**
   * P6-RULE-02 step 1: the product rows `FOR SHARE` sorted by `id` (a product that does not exist is 404
   * `not_found`), then the level rows — inserted at 0 when missing, sorted, then `FOR UPDATE` in (`branch_id`,
   * `product_id`) order. Row locks are re-entrant, so a caller may lock, check, and post. Returns the rows in
   * the order of the distinct pairs given.
   */
  async lock(tx: Tx, pairs: readonly StockPair[]): Promise<LevelRow[]> {
    const wanted = distinct(pairs);
    const now = this.clock.now();
    const productIds = [...new Set(wanted.map((pair) => pair.product_id))].sort(compare);
    const products = new Map<string, Awaited<ReturnType<StockLedgerRepository['lockProduct']>>>();
    for (const id of productIds) {
      const product = await this.repository.lockProduct(tx, id);
      if (product === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      products.set(id, product);
    }
    const sorted = [...wanted].sort(byPair);
    const created = new Set<string>();
    for (const pair of sorted) {
      const id = uuidV7(now.getTime());
      if (await this.repository.ensureLevel(tx, { id, ...pair }, now)) created.add(pairKey(pair));
    }
    const rows = new Map<string, LevelRow>();
    for (const pair of sorted) {
      const level = await this.repository.lockLevel(tx, pair.branch_id, pair.product_id);
      const product = products.get(pair.product_id);
      if (product === undefined || product === null) throw new Error('product row missing');
      rows.set(pairKey(pair), {
        ...level,
        branch_id: pair.branch_id,
        product_id: pair.product_id,
        created: created.has(pairKey(pair)),
        product_status: product.status,
        product_archived_at: product.archived_at,
        default_low_stock_threshold: product.default_low_stock_threshold,
      });
    }
    return wanted.map((pair) => {
      const row = rows.get(pairKey(pair));
      if (row === undefined) throw new Error('level row missing');
      return row;
    });
  }

  /**
   * P6-RULE-02 steps 1 – 6 (D5): lock, check every shape (a mismatch is a bug — 500), insert the movements
   * in input order, add the deltas, evaluate low stock, collect `stock.changed` per touched branch. A second
   * movement of one reference is 409 `invalid_transition`.
   */
  async post(
    tx: Tx,
    actorUserId: string,
    movements: readonly MovementInput[],
  ): Promise<PostResult> {
    for (const movement of movements) assertMovementShape(movement);
    const first = movements[0];
    if (first === undefined) return { movements: [], levels: [], warnings: [], crossings: [] };
    const now = this.clock.now();
    const locked = await this.lock(tx, movements);

    const posted: PostedMovement[] = [];
    for (const movement of movements) {
      const row = { ...movement, id: uuidV7(now.getTime()), recorded_by_user_id: actorUserId };
      try {
        await this.repository.insertMovement(tx, row);
      } catch (error) {
        const index = uniqueViolationIndex(error);
        if (index !== null && REFERENCE_INDEXES.has(index)) {
          throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
        }
        throw error;
      }
      posted.push(row);
    }

    const delta = new Map<string, number>();
    for (const movement of movements) {
      delta.set(pairKey(movement), (delta.get(pairKey(movement)) ?? 0) + movement.quantity_delta);
    }
    const changed: LevelRow[] = [];
    for (const level of [...locked].sort(byPair)) {
      const quantity = await this.repository.addQuantity(
        tx,
        level.id,
        delta.get(pairKey(level)) ?? 0,
        now,
      );
      changed.push({ ...level, quantity_on_hand: quantity, updated_at: now });
    }
    const byKey = new Map(changed.map((level) => [pairKey(level), level]));
    const touched = locked.flatMap((level) => byKey.get(pairKey(level)) ?? []);
    const { crossings, levels } = await this.lowStock.apply(tx, touched, now);

    this.collectChanged(levels, CHANGE_SOURCE[first.movement_type]);
    return { movements: posted, levels, warnings: levels.flatMap(warningOf), crossings };
  }

  /** D5 step 6: one `stock.changed` per touched branch — ids and the source only (API-RT-02 · RT-11 = B). */
  private collectChanged(levels: readonly LevelRow[], source: ChangeSource): void {
    const products = new Map<string, string[]>();
    for (const level of levels) {
      products.set(level.branch_id, [...(products.get(level.branch_id) ?? []), level.product_id]);
    }
    for (const [branch_id, product_ids] of products) {
      this.events.collect({
        name: 'stock.changed',
        payload: { branch_id, product_ids: [...new Set(product_ids)], source },
        rooms: [branchRoom(branch_id)],
      });
    }
  }
}

/** The warning of one touched row: `negative_stock`, or `low_stock` at or below the threshold; none above. */
export function warningOf(level: LevelRow): WarningDto[] {
  const threshold = effectiveThreshold(
    level.low_stock_threshold,
    level.default_low_stock_threshold,
  );
  const state = stockState(level.quantity_on_hand, threshold);
  if (state === StockState.NEGATIVE) {
    return [
      {
        code: 'negative_stock',
        params: {
          branch_id: level.branch_id,
          product_id: level.product_id,
          quantity_on_hand: level.quantity_on_hand,
        },
      },
    ];
  }
  if (state === StockState.LOW) {
    return [
      {
        code: 'low_stock',
        params: {
          branch_id: level.branch_id,
          product_id: level.product_id,
          quantity_on_hand: level.quantity_on_hand,
          threshold,
        },
      },
    ];
  }
  return [];
}
