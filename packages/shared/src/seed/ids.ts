// Fixed ids of rows the base seed writes in every environment, production included (add-product-lines
// design D3 · PL3 ★). Each is chosen once and never changed after the first production start: the
// settings default and the seeded row must keep naming each other. A test pins each value.

/**
 * The base-seeded stock adjustment reason "ပျက်စီး — customer ပြန်ပေး" / "Damaged — customer return"
 * (P6-RULE-07 · Part 6 §13 · D-STK-05) and the default of `stock.refund_damaged_reason_id`.
 */
export const REFUND_DAMAGED_REASON_ID = 'c7ee0b1c-33f8-7f3e-8068-22b664f6b3ae';

/** The names the seed gives that reason — data, kept as written in P6-RULE-07 (PL3 ★). */
export const REFUND_DAMAGED_REASON_NAMES = {
  name_mm: 'ပျက်စီး — customer ပြန်ပေး',
  name_en: 'Damaged — customer return',
} as const;
