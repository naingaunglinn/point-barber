import { ErrorCode, LocationType, type Mmk } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import type { PriceRow } from '../price-quote/resolve-price.js';
import type { WriteCell } from './plan-grid-write.js';

// P2.PRC.04 — which cells of the source grid a copy writes (add-service-prices design D6 · owner SP1 / SP2 /
// SP3): the explicit rows effective today at the source branch for the location, never the cells a Home grid
// inherits from the shop price. A cell of an archived variant and a barber cell whose employee is not assigned
// at the target on the start date are skipped and listed as warnings, `items` = the skipped cells.

export interface CopyContext {
  /** 1 BRANCH (Shop) or 2 HOME. */
  readonly location: number;
  /** Today (MMT) — the source grid is the one effective today. */
  readonly today: string;
  readonly archivedVariantIds: ReadonlySet<string>;
  /** The barbers of the source assigned at the target branch on the start date. */
  readonly assignedEmployeeIds: ReadonlySet<string>;
}

export interface CopyWarning {
  readonly code: ErrorCode;
  readonly items: readonly Readonly<Record<string, string>>[];
}

export interface CopySelection {
  readonly cells: WriteCell[];
  readonly warnings: CopyWarning[];
}

const effectiveOn = (row: PriceRow, day: string): boolean =>
  row.effective_from <= day && (row.effective_to === null || row.effective_to >= day);

/**
 * `rows` = the non-archived rows of the source grid (any dates). A Shop source with no row effective today is
 * 422 `not_sold_here` (owner SP3); a Home source without HOME rows is an empty selection, so the copy writes an
 * empty Home grid and the target uses its shop prices.
 */
export function selectCopyCells(rows: readonly PriceRow[], context: CopyContext): CopySelection {
  const source = rows.filter(
    (row) => row.location_type === context.location && effectiveOn(row, context.today),
  );
  if (context.location === LocationType.BRANCH && source.length === 0) {
    throw new ProblemException(ErrorCode.NOT_SOLD_HERE, 422);
  }
  const cells: WriteCell[] = [];
  const archived: { service_variant_id: string }[] = [];
  const unassigned: { employee_id: string }[] = [];
  for (const row of source) {
    if (row.service_variant_id !== null && context.archivedVariantIds.has(row.service_variant_id)) {
      archived.push({ service_variant_id: row.service_variant_id });
    } else if (row.employee_id !== null && !context.assignedEmployeeIds.has(row.employee_id)) {
      unassigned.push({ employee_id: row.employee_id });
    } else {
      cells.push({
        service_variant_id: row.service_variant_id,
        employee_id: row.employee_id,
        price_amount: row.price_amount as Mmk,
        duration_minutes: row.duration_minutes,
      });
    }
  }
  const warnings: CopyWarning[] = [];
  if (archived.length > 0) warnings.push({ code: ErrorCode.NOT_SOLD_HERE, items: archived });
  if (unassigned.length > 0) {
    warnings.push({ code: ErrorCode.NOT_ASSIGNED_TO_BRANCH, items: unassigned });
  }
  return { cells, warnings };
}
