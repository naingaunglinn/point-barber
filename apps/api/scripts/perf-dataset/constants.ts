// The volume and ratios of the dataset (add-reports-sales design D15 · RS10 ★ — one year at 10× the expected
// volume, about 1,000,000 money rows from about 300,000 sales). Constants at the top, printed at the end of a run.

/** 366 days ending yesterday (ADR-015 decision 2). */
export const DATASET_DAYS = 366;
/** The default seed (the change's row number). */
export const DEFAULT_SEED = 66;

/** Sales a branch finishes on an average weekday; Sunday is lighter, each day varies ± 15 %. */
export const SALES_PER_BRANCH_DAY = 270;
export const SUNDAY_FACTOR = 0.6;
export const DAY_JITTER = 0.15;

/** The shop day, minutes after midnight MMT. */
export const OPENING_MINUTE = 9 * 60;
export const CLOSING_MINUTE = 21 * 60;

export const RATIO = {
  /** A sale of products only (no visit). */
  productOnly: 0.15,
  /** A service sale with a customer attached. */
  identified: 0.6,
  lateEntry: 0.04,
  proxyRecorded: 0.06,
  /** `REGULAR10` used. */
  codeUse: 0.08,
  /** A rejected discount request on a sale without a code. */
  rejectedRequest: 0.03,
  secondPayment: 0.1,
  kbzpay: 0.3,
  kbzpayVerified: 0.8,
  /** The collector is not the performer. */
  otherCollector: 0.15,
  /** A kind 1 refund of the first line, 1 – 3 days after the sale. */
  refund: 0.03,
  /** A correction of type 1 / 2 / 3 (1 % each) or 9 (0.5 %). */
  adjustment: 0.035,
} as const;

/** The customers of the pool (identified sales draw from it). */
export const CUSTOMER_POOL = 3_000;
/** Sales written per round trip; every table of a batch is flushed together. */
export const BATCH_SALES = 2_000;

/** Fixture prices (spec-fixtures §3) — the lines are priced as the fixture services and the Pomade product. */
export const SERVICE_PRICES = [
  { key: 'HAIRCUT', amount: 10_000 },
  { key: 'SHAVE', amount: 3_000 },
  { key: 'HAIR_WASH', amount: 2_000 },
] as const;
export const POMADE_AMOUNT = 12_000;
