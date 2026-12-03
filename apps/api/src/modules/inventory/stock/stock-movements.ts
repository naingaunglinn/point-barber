import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  type MovementReference,
  MovementType,
  type OwnUsagesQuery,
  type StockMovement,
  type StockMovementsQuery,
  StockLimits,
  plusDays,
  todayMmt,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { DisplayNames } from '../../people/index.js';
import { SalesStockRegistry } from '../ports/sales-stock-port.js';
import {
  type MovementPageRow,
  type MovementSource,
  StockMovementsRepository,
} from '../repositories/stock-movements.repository.js';
import { toStockMovement } from './stock-dto.js';

/** P6.STK.06: the default window is the last 30 days, today − 29 … today (SL5 ★). */
const OWN_WINDOW_DAYS = 29;

// The movement reads of P6.STK.03 / 04 / 06 and the "Was it saved?" lookup (design D1 · D7): the page and the
// balance after each row come from `StockMovementsRepository.page`; the receipt and RF numbers of sale and
// refund references are asked of `SalesStockPort` once per page.
@Injectable()
export class StockMovements {
  constructor(
    private readonly repository: StockMovementsRepository,
    private readonly read: PrismaService,
    private readonly names: DisplayNames,
    private readonly sales: SalesStockRegistry,
    private readonly clock: Clock,
  ) {}

  /** P6.STK.03 — the movements of the branches in scope, newest first by default. */
  async list(query: StockMovementsQuery, scope: ReadScope): Promise<CursorPage<StockMovement>> {
    const { rows, total } = await this.repository.page(this.read, {
      branchIds: scope === 'all' ? null : scope,
      ...(query.branch_id === undefined ? {} : { branchId: query.branch_id }),
      ...(query.product_id === undefined ? {} : { productId: query.product_id }),
      ...(query.type === undefined ? {} : { types: query.type }),
      ...(query.from === undefined ? {} : { from: query.from }),
      ...(query.to === undefined ? {} : { to: query.to }),
      ...(query.recorded_by_user_id === undefined ? {} : { recordedBy: query.recorded_by_user_id }),
      sort: query.sort,
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.present(page),
      next_cursor:
        rows.length > query.limit && last !== undefined ? encodeCursor(last.movement.id) : null,
      total,
    };
  }

  /** P6.STK.04 — one movement; the access guard has already answered 404 outside the caller's scope. */
  async get(id: string): Promise<StockMovement> {
    if (!isUuid(id)) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const { rows } = await this.repository.page(this.read, {
      id,
      branchIds: null,
      sort: '-occurred_at',
      take: 1,
    });
    const [item] = await this.present(rows);
    if (item === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return item;
  }

  /** P6.STK.06 — the caller's own USAGE_OUT movements, newest first, at most 200 (SL5 ★). */
  async listOwn(userId: string, query: OwnUsagesQuery): Promise<{ items: StockMovement[] }> {
    const today = todayMmt(this.clock.now());
    const { rows } = await this.repository.page(this.read, {
      branchIds: null,
      types: [MovementType.USAGE_OUT],
      recordedBy: userId,
      from: query.from ?? plusDays(today, -OWN_WINDOW_DAYS),
      to: query.to ?? today,
      sort: '-occurred_at',
      take: StockLimits.OWN_USAGES_MAX,
    });
    return { items: await this.present(rows) };
  }

  /**
   * P4.REQ.01 — the usage or manual adjustment the user saved under `key`: `{ id, branch_id }`, or null when
   * nothing was saved or another user saved it.
   */
  findByClientRequestId(
    db: Pick<Tx, 'stock_movements'>,
    userId: string,
    key: string,
  ): Promise<{ id: string; branch_id: string } | null> {
    return this.repository.findOwnByRequestId(db, userId, key);
  }

  /** The DTOs of a page: recorders' names in the caller's language and the sale / refund numbers, one query each. */
  private async present(rows: readonly MovementPageRow[]): Promise<StockMovement[]> {
    if (rows.length === 0) return [];
    const locale = await this.names.callerLocale();
    const people = await this.names.ofUsers(
      rows.map((row) => row.movement.recorded_by_user_id),
      locale,
    );
    const labels = await this.salesLabels(rows);
    return rows.map((row) =>
      toStockMovement({
        movement: row.movement,
        product: row.product,
        reason: row.reason,
        balance_after: row.balance_after,
        recorded_by: people.get(row.movement.recorded_by_user_id) ?? '',
        reference: this.referenceOf(row.source, labels),
      }),
    );
  }

  private async salesLabels(
    rows: readonly MovementPageRow[],
  ): Promise<ReadonlyMap<string, { id: string; label: string | null }>> {
    const saleItems = rows.flatMap((row) =>
      row.source?.type === 'sale' ? [row.source.item_id] : [],
    );
    const refundItems = rows.flatMap((row) =>
      row.source?.type === 'refund' ? [row.source.item_id] : [],
    );
    if (saleItems.length === 0 && refundItems.length === 0) return new Map();
    return this.sales.sales.referenceLabels(this.read, {
      sale_item_ids: saleItems,
      refund_item_ids: refundItems,
    });
  }

  private referenceOf(
    source: MovementSource | null,
    labels: ReadonlyMap<string, { id: string; label: string | null }>,
  ): MovementReference | null {
    if (source === null) return null;
    if (source.type === 'sale' || source.type === 'refund') {
      const found = labels.get(source.item_id);
      return found === undefined
        ? null
        : { type: source.type, id: found.id, item_id: source.item_id, label: found.label };
    }
    return source;
  }
}
