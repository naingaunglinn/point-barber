import { Injectable } from '@nestjs/common';
import {
  type CountItem,
  type Locale,
  type StockCount,
  type StockCountListItem,
  StockCountStatus,
  toMmtIsoMillis,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../../people/index.js';
import {
  type CountLineRow,
  type CountListRow,
  type CountRow,
  StockCountsRepository,
} from '../repositories/stock-counts.repository.js';

// The response shapes of a count (add-stock-counts design D10 · OpenAPI `StockCount` / `StockCountListItem`).
// `toStockCount` is the one mapper that hides the system quantity: while a count is IN_PROGRESS every line's
// `expected_quantity` and `difference_quantity` are null (owner D8 — blind). Blindness is a screen rule, not a
// security boundary (Part 6 §15); this mapper is the only place it is decided. Names are the caller's language
// (AD-L10N-03); product names are as stored (the client picks the language).

const iso = (value: Date | null): string | null => (value === null ? null : toMmtIsoMillis(value));

type ProductRef = CountItem['product'];
type ReasonRef = NonNullable<CountItem['adjustment_reason']>;

/** The product of a line as the API shows it (`ProductRef`). */
export function toProductRef(product: CountLineRow['products']): ProductRef {
  return {
    id: product.id,
    name_mm: product.name_mm,
    name_en: product.name_en,
    sku: product.sku,
    is_sellable: product.is_sellable,
    category_id: product.category_id,
  };
}

/** The reason a line carries, or null. */
export function toReasonRef(reason: CountLineRow['stock_adjustment_reasons']): ReasonRef | null {
  return reason === null
    ? null
    : { id: reason.id, name_mm: reason.name_mm, name_en: reason.name_en };
}

/** The one blind mapper: `blind` = the count is IN_PROGRESS. */
export function toCountItem(line: CountLineRow, blind: boolean): CountItem {
  return {
    id: line.id,
    product: toProductRef(line.products),
    counted_quantity: line.counted_quantity,
    expected_quantity: blind ? null : line.expected_quantity,
    difference_quantity: blind ? null : line.difference_quantity,
    adjustment_reason: toReasonRef(line.stock_adjustment_reasons),
    note: line.note,
    updated_at: toMmtIsoMillis(line.updated_at),
  };
}

@Injectable()
export class CountDto {
  constructor(
    private readonly repository: StockCountsRepository,
    private readonly names: DisplayNames,
  ) {}

  /** The count with its lines, read in `db` (the caller's transaction after a write, so the new state shows). */
  async detail(db: Tx, row: CountRow): Promise<StockCount> {
    const lines = await this.repository.linesOf(db, row.id);
    const categoryIds = await this.repository.categoryOrder(db, row.id);
    const locale = await this.names.callerLocale();
    const users = await this.names.ofUsers(
      [row.started_by_user_id, row.posted_by_user_id].filter((id) => id !== null),
      locale,
    );
    return this.toStockCount(row, lines, categoryIds, users);
  }

  toStockCount(
    row: CountRow,
    lines: readonly CountLineRow[],
    categoryIds: readonly string[],
    users: ReadonlyMap<string, string>,
  ): StockCount {
    const blind = row.status === StockCountStatus.IN_PROGRESS;
    const user = (id: string) => ({ user_id: id, display_name: users.get(id) ?? '' });
    return {
      id: row.id,
      branch_id: row.branch_id,
      status: row.status as StockCount['status'],
      category_ids: [...categoryIds],
      started_at: toMmtIsoMillis(row.started_at),
      started_by: user(row.started_by_user_id),
      posted_at: iso(row.posted_at),
      posted_by: row.posted_by_user_id === null ? null : user(row.posted_by_user_id),
      cancelled_at: iso(row.cancelled_at),
      notes: row.notes,
      progress: {
        counted: lines.filter((line) => line.counted_quantity !== null).length,
        total: lines.length,
      },
      items: lines.map((line) => toCountItem(line, blind)),
      updated_at: toMmtIsoMillis(row.updated_at),
    };
  }

  /** P6.CNT.01 rows: `different_count` for a POSTED count, null otherwise. */
  async listItems(rows: readonly CountListRow[], locale: Locale): Promise<StockCountListItem[]> {
    const users = await this.names.ofUsers(
      rows.map((row) => row.started_by_user_id),
      locale,
    );
    return rows.map((row) => ({
      id: row.id,
      branch_id: row.branch_id,
      status: row.status as StockCountListItem['status'],
      started_at: toMmtIsoMillis(row.started_at),
      started_by: {
        user_id: row.started_by_user_id,
        display_name: users.get(row.started_by_user_id) ?? '',
      },
      posted_at: iso(row.posted_at),
      progress: { counted: row.counted, total: row.total },
      different_count: row.status === StockCountStatus.POSTED ? row.different : null,
    }));
  }
}
