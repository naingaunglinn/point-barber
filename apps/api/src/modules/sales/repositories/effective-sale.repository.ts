import { SaleAdjustmentType } from '@point/shared';

import { Prisma } from '../../../generated/prisma/client.js';

// `EffectiveSale` in set form (add-reports-sales task 1.10 · design D8 · P4-RULE-15 · contract 8 · reading 13): the
// effective performer of a SERVICE line, the effective method and the effective collector of a payment are the
// LATEST row of their ledger — `sale_adjustments` ordered by `adjusted_at`, ties by `id` — else the stored value.
// One fragment shared by reports ②, ③ and ④, so no report reads the stored performer, method or collector.
//
// `saleIds` is a SELECT of the sale ids the report reads (the period's FINISHED sales); the three CTEs are placed
// after `WITH` and joined LEFT to the lines and payments:
//
//   WITH ${effectiveSaleCtes(sql)}
//   SELECT COALESCE(p.employee_id, si.performed_by_employee_id) AS performer_id
//   FROM sale_items si LEFT JOIN eff_performer p ON p.sale_item_id = si.id
//
// The parity of this SQL with `foldLedger` of add-sale-adjustments (#27) on that change's exported vector is the
// second half of task 1.10; it is added when #27's `EffectiveSale` is on `main`.

/** The CTE names a report joins to. */
export const EFFECTIVE_CTE = {
  performer: Prisma.raw('eff_performer'),
  method: Prisma.raw('eff_method'),
  collector: Prisma.raw('eff_collector'),
} as const;

const latest = (
  name: Prisma.Sql,
  target: Prisma.Sql,
  value: Prisma.Sql,
  type: number,
  saleIds: Prisma.Sql,
): Prisma.Sql => Prisma.sql`
  ${name} AS (
    SELECT DISTINCT ON (${target}) ${target} AS target_id, ${value} AS value_id
    FROM sale_adjustments
    WHERE adjustment_type = ${type} AND sale_id IN (${saleIds})
    ORDER BY ${target}, adjusted_at DESC, id DESC
  )`;

/**
 * `eff_performer(target_id = sale_item_id, value_id = employee)`, `eff_method(target_id = payment_id,
 * value_id = payment method)` and `eff_collector(target_id = payment_id, value_id = employee)`.
 */
export function effectiveSaleCtes(saleIds: Prisma.Sql): Prisma.Sql {
  return Prisma.join(
    [
      latest(
        EFFECTIVE_CTE.performer,
        Prisma.raw('sale_item_id'),
        Prisma.raw('new_employee_id'),
        SaleAdjustmentType.PERFORMER,
        saleIds,
      ),
      latest(
        EFFECTIVE_CTE.method,
        Prisma.raw('payment_id'),
        Prisma.raw('new_payment_method_id'),
        SaleAdjustmentType.PAYMENT_METHOD,
        saleIds,
      ),
      latest(
        EFFECTIVE_CTE.collector,
        Prisma.raw('payment_id'),
        Prisma.raw('new_employee_id'),
        SaleAdjustmentType.COLLECTED_BY,
        saleIds,
      ),
    ],
    ',',
  );
}
