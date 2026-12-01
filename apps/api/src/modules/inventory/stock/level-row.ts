// A `branch_stock_levels` row as `StockLedger.lock` hands it over (add-stock-levels-usage design D1): the
// locked level with what a caller checks after the locks — the product's archive state and its default
// threshold (read under the product's `FOR SHARE` lock, so an archive cannot slip in between).

export interface LevelRow {
  readonly id: string;
  readonly branch_id: string;
  readonly product_id: string;
  readonly quantity_on_hand: number;
  /** The branch override (`low_stock_threshold`); null = the product default. */
  readonly low_stock_threshold: number | null;
  readonly low_stock_notified_at: Date | null;
  readonly updated_at: Date;
  /** The row was inserted (at quantity 0) by this lock — a threshold edit then has no `updated_at` to match. */
  readonly created: boolean;
  readonly product_status: number;
  readonly product_archived_at: Date | null;
  readonly default_low_stock_threshold: number | null;
}
