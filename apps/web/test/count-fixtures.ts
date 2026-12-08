import {
  type CountReview,
  type Grant,
  type MeResponse,
  type StockCount,
  type StockCountListItem,
  ScopeType,
  StockCountStatus,
  countReviewSchema,
  stockCountListItemSchema,
  stockCountSchema,
} from '@point/shared';

import { IDS, meOf } from './pos-fixtures';
import { STOCK_IDS, levelOf } from './stock-fixtures';

// add-stock-counts part B — whole DTOs of the count screens' tests (spec scenarios: Ma Hnin's count at Point 3.0
// on 05/Oct/2026 — Pomade 5 expected, Hair colour black 3, Shampoo 3 — started at 10:00 AM; the opening count of
// 01/Oct). Each builder parses its result with the strict response schema, so a test never feeds a screen a shape
// the API cannot answer.

export const COUNT_IDS = {
  B3: IDS.B3,
  C1: '0199a3f2-0000-7000-8017-000000000001',
  C0: '0199a3f2-0000-7000-8017-000000000000',
  I_POMADE: '0199a3f2-0000-7000-8018-000000000001',
  I_HAIR_COLOUR_BLACK: '0199a3f2-0000-7000-8018-000000000002',
  I_SHAMPOO: '0199a3f2-0000-7000-8018-000000000003',
  HNIN_USER: '0199a3f2-0000-7000-8002-00000000e002',
} as const;

const grant = (code: string, ...branchIds: string[]): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: branchIds,
});

/** Ma Hnin, the manager of B3: the stock codes and `stock.count` there. */
export const HNIN_COUNTS: MeResponse = meOf({
  user: { ...meOf().user, id: COUNT_IDS.HNIN_USER },
  grants: ['stock.view', 'stock.update', 'stock.usage', 'stock.adjust', 'stock.count'].map((code) =>
    grant(code, COUNT_IDS.B3),
  ),
});
/** A reader of B3 with `stock.view` and no `stock.count`. */
export const READER_COUNTS: MeResponse = meOf({
  grants: [grant('stock.view', COUNT_IDS.B3)],
});

const STARTED = '2026-10-05T10:00:00.000+06:30';
const HNIN = { user_id: COUNT_IDS.HNIN_USER, display_name: 'Ma Hnin' };

const PRODUCTS = {
  POMADE: { item: COUNT_IDS.I_POMADE, expected: 5 },
  HAIR_COLOUR_BLACK: { item: COUNT_IDS.I_HAIR_COLOUR_BLACK, expected: 3 },
  SHAMPOO: { item: COUNT_IDS.I_SHAMPOO, expected: 3 },
} as const;
export type CountProduct = keyof typeof PRODUCTS;

export interface LineOptions {
  readonly counted?: number | null;
  /** Ignored while the count is IN_PROGRESS: the API answers it blind. */
  readonly reason?: 'DAMAGED' | 'LOST' | 'ENTRY_ERROR' | null;
  readonly note?: string | null;
  /** A leaking mapper, for the test that proves the screen does not read the expected quantity. */
  readonly leak?: boolean;
}

const REASON_NAMES = {
  DAMAGED: { name_mm: 'ပျက်စီး', name_en: 'Damaged' },
  LOST: { name_mm: 'ပျောက်', name_en: 'Lost' },
  ENTRY_ERROR: { name_mm: 'ရိုက်မှား', name_en: 'Entry error' },
} as const;

/** One line of a count; blind (expected and difference null) while `status` is IN_PROGRESS. */
export function lineOf(
  product: CountProduct,
  status: StockCount['status'],
  options: LineOptions = {},
) {
  const { item, expected } = PRODUCTS[product];
  const counted = options.counted ?? null;
  const blind = status === StockCountStatus.IN_PROGRESS && options.leak !== true;
  const reason = options.reason ?? null;
  return {
    id: item,
    product: levelOf(product).product,
    counted_quantity: counted,
    expected_quantity: blind ? null : expected,
    difference_quantity: blind || counted === null ? null : counted - expected,
    adjustment_reason: reason === null ? null : { id: STOCK_IDS[reason], ...REASON_NAMES[reason] },
    note: options.note ?? null,
    updated_at: STARTED,
  };
}

/** Ma Hnin's count of 05/Oct at B3, IN_PROGRESS and nothing counted, unless overridden. */
export function countOf(
  overrides: Partial<StockCount> & {
    readonly lines?: Partial<Record<CountProduct, LineOptions>>;
  } = {},
): StockCount {
  const { lines = {}, ...rest } = overrides;
  const status = rest.status ?? StockCountStatus.IN_PROGRESS;
  const items = (Object.keys(PRODUCTS) as CountProduct[]).map((product) =>
    lineOf(product, status, lines[product]),
  );
  const counted = items.filter((line) => line.counted_quantity !== null).length;
  return stockCountSchema.parse({
    id: COUNT_IDS.C1,
    branch_id: COUNT_IDS.B3,
    status,
    category_ids: [STOCK_IDS.STYLING, STOCK_IDS.HAIR_CARE],
    started_at: STARTED,
    started_by: HNIN,
    posted_at: null,
    posted_by: null,
    cancelled_at: null,
    notes: null,
    progress: { counted, total: items.length },
    items,
    updated_at: STARTED,
    ...rest,
  });
}

/** The POSTED count: Pomade 4 of 5, the others as expected, posted by Ma Hnin at 10:30 AM. */
export function postedCountOf(overrides: Partial<StockCount> = {}): StockCount {
  return countOf({
    status: StockCountStatus.POSTED,
    lines: {
      POMADE: { counted: 4, reason: 'LOST' },
      HAIR_COLOUR_BLACK: { counted: 3 },
      SHAMPOO: { counted: 3 },
    },
    posted_at: '2026-10-05T10:30:00.000+06:30',
    posted_by: HNIN,
    updated_at: '2026-10-05T10:30:00.000+06:30',
    ...overrides,
  });
}

/** The CANCELLED count (cancelled at 10:15 AM), nothing counted. */
export function cancelledCountOf(overrides: Partial<StockCount> = {}): StockCount {
  return countOf({
    status: StockCountStatus.CANCELLED,
    cancelled_at: '2026-10-05T10:15:00.000+06:30',
    updated_at: '2026-10-05T10:15:00.000+06:30',
    ...overrides,
  });
}

export function listItemOf(overrides: Partial<StockCountListItem> = {}): StockCountListItem {
  return stockCountListItemSchema.parse({
    id: COUNT_IDS.C1,
    branch_id: COUNT_IDS.B3,
    status: StockCountStatus.IN_PROGRESS,
    started_at: STARTED,
    started_by: HNIN,
    posted_at: null,
    progress: { counted: 2, total: 3 },
    different_count: null,
    ...overrides,
  });
}

/** The opening count of 01/Oct: POSTED, 3 lines counted from 0 — 3 differ. */
export function openingListItemOf(): StockCountListItem {
  return listItemOf({
    id: COUNT_IDS.C0,
    status: StockCountStatus.POSTED,
    started_at: '2026-10-01T09:00:00.000+06:30',
    posted_at: '2026-10-01T09:05:00.000+06:30',
    progress: { counted: 3, total: 3 },
    different_count: 3,
  });
}

/** The review of the count with the three lines entered as the spec's "One short" scenario. */
export function reviewOf(
  filter: 'all' | 'uncounted' | 'different' = 'all',
  counted: Partial<Record<CountProduct, number | null>> = {
    POMADE: 4,
    HAIR_COLOUR_BLACK: 3,
    SHAMPOO: 3,
  },
  /** The last unit cost of each product, as the API gives it to a `purchase.view` holder; absent = null. */
  costs: Partial<Record<CountProduct, number | null>> = {},
): CountReview {
  const all = (Object.keys(PRODUCTS) as CountProduct[]).map((product) => {
    const { item, expected } = PRODUCTS[product];
    const value = counted[product] ?? null;
    return {
      item_id: item,
      product: levelOf(product).product,
      expected_quantity: expected,
      counted_quantity: value,
      difference_quantity: value === null ? null : value - expected,
      adjustment_reason: null,
      note: null,
      last_unit_cost_amount: costs[product] ?? null,
    };
  });
  const items = all.filter((line) =>
    filter === 'all'
      ? true
      : filter === 'uncounted'
        ? line.counted_quantity === null
        : line.difference_quantity !== null && line.difference_quantity !== 0,
  );
  const known = all.filter(
    (line) => line.difference_quantity !== null && line.last_unit_cost_amount !== null,
  );
  const approx =
    known.length === 0
      ? null
      : known.reduce(
          (sum, line) =>
            sum + Math.abs(line.difference_quantity ?? 0) * (line.last_unit_cost_amount ?? 0),
          0,
        );
  const differences = all.flatMap((line) =>
    line.difference_quantity === null ? [] : [line.difference_quantity],
  );
  return countReviewSchema.parse({
    count_id: COUNT_IDS.C1,
    status: StockCountStatus.IN_PROGRESS,
    items,
    summary: {
      total: all.length,
      counted: all.filter((line) => line.counted_quantity !== null).length,
      uncounted: all.filter((line) => line.counted_quantity === null).length,
      different: differences.filter((value) => value !== 0).length,
      short_quantity: differences.filter((value) => value < 0).reduce((sum, v) => sum - v, 0),
      over_quantity: differences.filter((value) => value > 0).reduce((sum, v) => sum + v, 0),
      // Σ |difference| × last unit cost over the counted lines whose cost is known; null when none is (P6.CNT.06).
      approx_cost_amount: approx,
    },
  });
}
