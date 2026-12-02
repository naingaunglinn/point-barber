import { plusDays } from '@point/shared';

import type { PriceRow } from '../price-quote/resolve-price.js';
import {
  type GridWritePlan,
  type PriceOperation,
  type RowChange,
  cellKey,
  snapshot,
} from './plan-grid-write.js';

// P2.PRC.05 as one pure planner (add-service-prices design D6 · P2-RULE-04): withdrawing the scheduled grid
// that starts on F archives every row of the grid that starts on F and, for each such key, links the row that
// ended on F − 1 to the key's next later row (`effective_to` = N.from − 1) or opens it again (null). A key
// with no row starting on F is left alone — an end-only change is not a row to withdraw — and a row that
// ended before F − 1 is a stopped cell that stays stopped (recorded reading 18: withdraw does not re-open it).
// The operations come out in the order a write applies them: archive first, so the re-linked row never
// overlaps the row that leaves.

/** `rows` = the non-archived rows of the grid (one branch, one service, one location). */
export function planWithdraw(
  rows: readonly PriceRow[],
  from: string,
  archivedAt: string,
): GridWritePlan {
  const dayBefore = plusDays(from, -1);
  const byKey = new Map<string, PriceRow[]>();
  for (const row of rows) {
    const key = cellKey(row.service_variant_id, row.employee_id);
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  }
  const archives: { op: PriceOperation; change: RowChange }[] = [];
  const links: { op: PriceOperation; change: RowChange }[] = [];
  for (const key of [...byKey.keys()].sort()) {
    const keyRows = byKey.get(key) ?? [];
    const start = keyRows.find((row) => row.effective_from === from);
    if (start === undefined) continue;
    archives.push({
      op: { op: 'archive', row: start },
      change: {
        service_variant_id: start.service_variant_id,
        employee_id: start.employee_id,
        before: snapshot(start),
        after: snapshot(start, archivedAt),
      },
    });
    const previous = keyRows.find(
      (row) => row.effective_from < from && row.effective_to === dayBefore,
    );
    if (previous === undefined) continue;
    const next = keyRows
      .filter((row) => row.effective_from > from)
      .sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0];
    const until = next === undefined ? null : plusDays(next.effective_from, -1);
    links.push({
      op: { op: 'shorten', row: previous, effective_to: until },
      change: {
        service_variant_id: previous.service_variant_id,
        employee_id: previous.employee_id,
        before: snapshot(previous),
        after: { ...snapshot(previous), effective_to: until },
      },
    });
  }
  const ordered = [...archives, ...links];
  return {
    operations: ordered.map((entry) => entry.op),
    changes: ordered.map((entry) => entry.change),
  };
}
