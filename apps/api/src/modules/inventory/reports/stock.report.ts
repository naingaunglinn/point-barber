import { Injectable } from '@nestjs/common';
import {
  type Metric,
  MovementType,
  type ReportColumn,
  type StockReportQuery,
  moneyToWire,
  sumMoney,
  stockReportQuerySchema,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportRegistry,
  type ReportExportDetail,
  ReportTables,
  type ReportScopeValue,
} from '../../platform/index.js';
import { SalesStockRegistry } from '../ports/sales-stock-port.js';
import {
  MOVEMENT_COLUMNS,
  type CountRow,
  type LevelRow,
  type MovementTypeRow,
  type PurchaseRow,
  StockReportRepository,
  type StockReportFilter,
  type TransferRow,
  type UsageRow,
  type WriteoffRow,
} from '../repositories/stock-report.repository.js';
import { isLow, stockState } from '../stock/stock-state.js';

// Report ⑩ Stock (add-reports-operations part B · design D6 · P8.RPT.11 · P8-RULE-15 ⑩ · P6-RULE-13 · owner D5 ·
// B8 a · OP8 / OP9 ★ · owner OP-M5 = A): registered at module start by `inventory` on the shell of
// `platform/reports`. Levels, low, negative and in transit are as of now whatever the period; the movement,
// usage, write-off, purchase, transfer and count members are of the period. No customer, price or pay data.

const column = (key: string, type: ReportColumn['type']): ReportColumn => ({
  key,
  type,
  label_key: `report.stock.${key}`,
});

const LEVEL_COLUMNS = [
  column('branch', 'branch'),
  column('product', 'string'),
  column('quantity', 'quantity'),
  column('threshold', 'quantity'),
  column('state', 'string'),
];
const BY_TYPE_COLUMNS = [
  column('movement_type', 'count'),
  column('quantity', 'quantity'),
  column('movements_count', 'count'),
];
const USAGE_COLUMNS = [column('employee', 'employee'), column('quantity', 'quantity')];
const PURCHASE_COLUMNS = [
  column('supplier', 'string'),
  column('branch', 'branch'),
  column('lines_count', 'count'),
  column('quantity', 'quantity'),
  column('amount', 'money'),
];
const TRANSFER_COLUMNS = [
  column('from', 'branch'),
  column('to', 'branch'),
  column('product', 'string'),
  column('sent_at', 'datetime'),
  column('received_at', 'datetime'),
  column('sent_quantity', 'quantity'),
  column('received_quantity', 'quantity'),
  column('short_quantity', 'quantity'),
  column('over_quantity', 'quantity'),
  column('difference_reason', 'string'),
  column('in_transit', 'boolean'),
];
const COUNT_COLUMNS = [
  column('branch', 'branch'),
  column('posted_at', 'datetime'),
  column('items_count', 'count'),
  column('differing_count', 'count'),
  column('difference_quantity', 'quantity'),
];
const WRITEOFF_COLUMNS = [column('reason', 'string'), column('quantity', 'quantity')];

interface Gathered {
  readonly levels: readonly LevelRow[];
  readonly inTransit: number;
  readonly byType: readonly MovementTypeRow[];
  readonly usage: readonly UsageRow[];
  readonly writeoffs: readonly WriteoffRow[];
  readonly purchases: readonly PurchaseRow[];
  readonly transfers: readonly TransferRow[];
  readonly counts: readonly CountRow[];
}

const metric = (key: string, value: number, unit: Metric['unit']): Metric => ({
  key,
  value,
  unit,
  comparison: null,
});
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

@Injectable()
export class StockReport {
  constructor(
    private readonly repository: StockReportRepository,
    private readonly sales: SalesStockRegistry,
  ) {}

  /** Registers ⑩ on the report shell (called by `InventoryModule` at start). */
  register(registry: ReportRegistry): void {
    registry.register(this.definition());
  }

  /** The low-stock count of the branches in `scope`, now — the tile `low_stock_count` of row 65 (P8-RULE-16). */
  lowStockCount(
    db: Tx,
    input: { readonly scope: Pick<ReportScopeValue, 'branch_ids'> },
  ): Promise<number> {
    return this.repository.lowStockCount(db, input.scope.branch_ids);
  }

  private definition(): ReportDefinition<StockReportQuery> {
    return {
      key: 'stock',
      number: 10,
      code: 'report_stock.view',
      level: 'branch',
      monthly: false,
      compare: false,
      defaultPreset: 'today',
      filters: ['product_id', 'category_id', 'movement_type'],
      details: ['movements'],
      defaultDetail: null,
      querySchema: stockReportQuerySchema,
      run: (ctx) => this.run(ctx),
      summary: async (ctx) => this.metrics(await this.gather(ctx.db, filterOf(ctx))),
    };
  }

  private async gather(db: Tx, f: StockReportFilter): Promise<Gathered> {
    // One statement after the other: the report's snapshot is a single connection.
    const levels = await this.repository.levels(db, f);
    const inTransit = await this.repository.inTransitQuantity(db, f);
    const byType = await this.repository.movementsByType(db, f);
    const usage = await this.repository.usageByBarber(db, f);
    const writeoffs = await this.repository.writeoffsByReason(db, f);
    const purchases = await this.repository.purchases(db, f);
    const transfers = await this.repository.transfers(db, f);
    const counts = await this.repository.counts(db, f);
    return { levels, inTransit, byType, usage, writeoffs, purchases, transfers, counts };
  }

  private metrics(g: Gathered): Metric[] {
    return [
      metric(
        'low_stock_count',
        g.levels.filter((l) => isLow(l.quantity, l.threshold)).length,
        'count',
      ),
      metric('negative_count', g.levels.filter((l) => l.quantity < 0).length, 'count'),
      metric('in_transit_quantity', g.inTransit, 'quantity'),
      metric('purchases_amount', moneyToWire(sumMoney(g.purchases.map((p) => p.amount))), 'money'),
      metric('usage_quantity', sum(g.usage.map((u) => u.quantity)), 'quantity'),
      metric('writeoff_quantity', sum(g.writeoffs.map((w) => w.quantity)), 'quantity'),
      metric(
        'count_difference_quantity',
        g.byType.find((row) => row.movement_type === MovementType.COUNT_ADJUST)?.quantity ?? 0,
        'quantity',
      ),
    ];
  }

  private async run(ctx: ReportContext<StockReportQuery>): Promise<ReportBody> {
    const f = filterOf(ctx);
    const g = await this.gather(ctx.db, f);
    const detail = ctx.query.detail === 'movements' ? await this.movements(ctx, f) : null;
    return {
      summary: this.metrics(g),
      breakdowns: [
        ReportTables.breakdown(
          'levels',
          LEVEL_COLUMNS,
          g.levels.map((level) => ({
            ...level,
            state: stockState(level.quantity, level.threshold),
          })),
        ),
        ReportTables.breakdown(
          'movements_by_type',
          BY_TYPE_COLUMNS,
          g.byType.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'usage_by_barber',
          USAGE_COLUMNS,
          g.usage.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'purchases',
          PURCHASE_COLUMNS,
          g.purchases.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'transfers',
          TRANSFER_COLUMNS,
          g.transfers.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'counts',
          COUNT_COLUMNS,
          g.counts.map((row) => ({ ...row })),
        ),
        ReportTables.breakdown(
          'writeoffs_by_reason',
          WRITEOFF_COLUMNS,
          g.writeoffs.map((row) => ({ ...row })),
        ),
      ],
      detail,
      flags: [],
      notes: [],
    };
  }

  /** The movements page, with the receipt and RF numbers of sale and refund references asked of the sales port once. */
  private async movements(ctx: ReportContext<StockReportQuery>, f: StockReportFilter) {
    const table = await ReportTables.page(ctx.db, this.repository.movementsSpec(f), {
      sort: ctx.query.sort,
      cursor: ctx.query.cursor,
      limit: ctx.query.limit,
    });
    return { ...table, rows: await this.withReferences(ctx.db, table.rows) };
  }

  /** The rows with `sale_item_id` / `refund_item_id` replaced by the receipt or RF number (one port call). */
  private async withReferences(db: Tx, rows: Record<string, unknown>[]) {
    const idOf = (row: Record<string, unknown>, key: string): string | null => {
      const value = row[key];
      return typeof value === 'string' ? value : null;
    };
    const saleItems = rows.flatMap((row) => idOf(row, 'sale_item_id') ?? []);
    const refundItems = rows.flatMap((row) => idOf(row, 'refund_item_id') ?? []);
    const labels =
      saleItems.length === 0 && refundItems.length === 0
        ? new Map<string, { id: string; label: string | null }>()
        : await this.sales.sales.referenceLabels(db, {
            sale_item_ids: saleItems,
            refund_item_ids: refundItems,
          });
    return rows.map(({ sale_item_id: saleItem, refund_item_id: refundItem, ...row }) => {
      const item =
        typeof saleItem === 'string'
          ? saleItem
          : typeof refundItem === 'string'
            ? refundItem
            : null;
      return item === null ? row : { ...row, reference: labels.get(item)?.label ?? null };
    });
  }

  /** `detail=movements` as the export of ⑩ serves it (design D8): the screen's statement and its references. */
  movementsExport(): ReportExportDetail<StockReportQuery> {
    return {
      detail: 'movements',
      columns: MOVEMENT_COLUMNS,
      codes: { movement_type: 'movement_type' },
      spec: (ctx) => this.repository.movementsSpec(filterOf(ctx)),
      complete: (db, rows) => this.withReferences(db, rows),
    };
  }
}

function filterOf(ctx: ReportContext<StockReportQuery>): StockReportFilter {
  return {
    branchIds: ctx.scope.branch_ids,
    from: ctx.period.from,
    to: ctx.period.to,
    productIds: ctx.query.product_id,
    categoryIds: ctx.query.category_id,
    movementTypes: ctx.query.movement_type,
  };
}
