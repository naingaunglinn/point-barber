import { Injectable } from '@nestjs/common';
import {
  AdjustmentReasonStatus,
  type CountItemAdd,
  type CountItemsUpdate,
  ErrorCode,
  type FieldError,
  FieldIssueCode,
  type StockCount,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner, type Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  type CountItemRow,
  StockCountsRepository,
} from '../repositories/stock-counts.repository.js';
import { StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { assertNoZawgyi } from '../transfers/transfer-checks.js';
import { assertInProgress, notFound } from './count-checks.js';
import { CountDto } from './count-dto.js';
import { CountEvents } from './count-events.js';

// P6.CNT.04 entry and P6.CNT.05 add (add-stock-counts design D4 · D6 · P6-RULE-10 · P6-RULE-12 · R2-11 · CN2 ★ ·
// CN4): one TransactionRunner.run each, the count row `FOR UPDATE` first, then the state, then the line and
// reason checks, then the writes. The level is read without a lock — the expected quantity is a snapshot (F-P6-07).

export const COUNT_UPDATE_ITEMS = 'stock_count.update_items';
export const COUNT_ADD_ITEM = 'stock_count.add_item';
const ENTITY = 'stock_counts';

/** The members of a line the audit row keeps, as the entry changed them. */
const lineAudit = (
  row: Pick<CountItemRow, 'id' | 'counted_quantity' | 'adjustment_reason_id' | 'note'>,
) => ({
  item_id: row.id,
  counted_quantity: row.counted_quantity,
  adjustment_reason_id: row.adjustment_reason_id,
  note: row.note,
});

@Injectable()
export class CountEntries {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: StockCountsRepository,
    private readonly reads: StockReadsRepository,
    private readonly dto: CountDto,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly events: CountEvents,
    private readonly clock: Clock,
  ) {}

  /** 200 `StockCount`, blind. Last write wins per line; the header's `updated_at` moves on every request. */
  async update(id: string, body: CountItemsUpdate): Promise<StockCount> {
    assertNoZawgyi(
      Object.fromEntries(body.items.map((item, index) => [`items[${index}].note`, item.note])),
    );
    return this.runner.run(async (tx) => {
      const count = await this.repository.lock(tx, id);
      if (count === null) throw notFound();
      assertInProgress(count);
      const stored = new Map(
        (await this.repository.itemsOf(tx, id)).map((row) => [row.id, row] as const),
      );
      this.assertLines(body, stored);
      await this.assertReasons(tx, body);

      const at = this.clock.now();
      const before: ReturnType<typeof lineAudit>[] = [];
      const after: ReturnType<typeof lineAudit>[] = [];
      for (const item of body.items) {
        const row = stored.get(item.item_id);
        if (row === undefined) throw new Error('count line vanished after its check');
        const next = {
          counted_quantity: item.counted_quantity,
          adjustment_reason_id:
            item.adjustment_reason_id === undefined
              ? row.adjustment_reason_id
              : item.adjustment_reason_id,
          note: item.note === undefined ? row.note : item.note,
        };
        if (
          next.counted_quantity === row.counted_quantity &&
          next.adjustment_reason_id === row.adjustment_reason_id &&
          next.note === row.note
        ) {
          continue;
        }
        await this.repository.updateItem(tx, row.id, item, at);
        before.push(lineAudit(row));
        after.push(lineAudit({ id: row.id, ...next }));
      }
      await this.repository.touch(tx, id, at);
      await this.audit.emit({
        action: COUNT_UPDATE_ITEMS,
        entity_type: ENTITY,
        entity_id: id,
        branch_id: count.branch_id,
        before: { items: before },
        after: { items: after },
      });
      return this.announced(await this.dto.detail(tx, await this.fresh(tx, id)));
    });
  }

  /** 200 `StockCount`, blind. The line's expected quantity is the level now (0 without a row). */
  async add(id: string, body: CountItemAdd): Promise<StockCount> {
    return this.runner.run(async (tx) => {
      const count = await this.repository.lock(tx, id);
      if (count === null) throw notFound();
      assertInProgress(count);
      const product = await this.repository.product(tx, await this.company.id(tx), body.product_id);
      if (product === null) throw notFound();
      if (product.archived_at !== null) throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
      const present = (await this.repository.itemsOf(tx, id)).some(
        (row) => row.product_id === product.id,
      );
      if (present) throw new ProblemException(ErrorCode.ALREADY_IN_COUNT, 409);

      const at = this.clock.now();
      const line = {
        id: uuidV7(at.getTime()),
        product_id: product.id,
        expected_quantity: await this.repository.levelQuantity(tx, count.branch_id, product.id),
        counted_quantity: body.counted_quantity ?? null,
      };
      await this.repository.insertItem(tx, id, line, at);
      await this.repository.touch(tx, id, at);
      await this.audit.emit({
        action: COUNT_ADD_ITEM,
        entity_type: ENTITY,
        entity_id: id,
        branch_id: count.branch_id,
        before: null,
        after: {
          item_id: line.id,
          product_id: line.product_id,
          expected_quantity: line.expected_quantity,
          counted_quantity: line.counted_quantity,
        },
      });
      return this.announced(await this.dto.detail(tx, await this.fresh(tx, id)));
    });
  }

  /** The write's answer, after its `stock.count_updated` is collected (design D12). */
  private announced(detail: StockCount): StockCount {
    this.events.updated(detail);
    return detail;
  }

  /** D6: an `item_id` that is no line of this count, or that appears twice, is 400 at `items[n].item_id`. */
  private assertLines(body: CountItemsUpdate, stored: ReadonlyMap<string, CountItemRow>): void {
    const seen = new Set<string>();
    const errors: FieldError[] = [];
    body.items.forEach((item, index) => {
      if (!stored.has(item.item_id) || seen.has(item.item_id)) {
        errors.push({ field: `items[${index}].item_id`, code: FieldIssueCode.INVALID_VALUE });
      }
      seen.add(item.item_id);
    });
    if (errors.length > 0) throw new ProblemException(ErrorCode.VALIDATION, 400, { errors });
  }

  /** CN2 ★: a sent reason exists (404) and is ACTIVE (422); a reason already stored is never re-checked. */
  private async assertReasons(tx: Tx, body: CountItemsUpdate): Promise<void> {
    const sent = new Set(
      body.items.flatMap((item) =>
        typeof item.adjustment_reason_id === 'string' ? [item.adjustment_reason_id] : [],
      ),
    );
    for (const reasonId of sent) {
      const reason = await this.reads.reason(tx, reasonId);
      if (reason === null) throw notFound();
      if (reason.status !== AdjustmentReasonStatus.ACTIVE) {
        throw new ProblemException(ErrorCode.REASON_INACTIVE, 422);
      }
    }
  }

  private async fresh(tx: Tx, id: string) {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error('stock count vanished inside its own transaction');
    return row;
  }
}
