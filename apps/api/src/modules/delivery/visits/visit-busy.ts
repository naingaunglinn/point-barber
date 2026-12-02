import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { BookingItems } from '../../booking/index.js';
import { PriceQuote } from '../../catalog/index.js';
import { Sales } from '../../sales/index.js';
import type { InProgressVisit, VisitBusyPort } from '../../scheduling/index.js';
import { type InProgressRow, VisitsRepository } from '../repositories/visits.repository.js';

// The visit side of the port `scheduling` declares (add-availability-lookup design D1 · D4 queries 11 – 14 ·
// P2-RULE-10 step 3 · P4-RULE-02): how long each in-progress visit is planned to take. A visit started from
// a booking takes the sum of its booking items' snapshots. A walk-in takes the quote of its sale's active
// SERVICE lines on the visit's business date, for the performer and the visit's location — one quote call
// per (branch, location), whatever the number of visits. No active line gives null. A line the quote no
// longer sells counts 0 minutes.

const keyOf = (line: { service_id: string; service_variant_id: string | null }): string =>
  `${line.service_id}:${line.service_variant_id ?? ''}`;

@Injectable()
export class VisitBusy implements VisitBusyPort {
  constructor(
    private readonly visits: VisitsRepository,
    private readonly bookingItems: BookingItems,
    private readonly sales: Sales,
    private readonly quotes: PriceQuote,
  ) {}

  async inProgress(
    db: Tx,
    query: { readonly employee_ids: readonly string[]; readonly now: Date },
  ): Promise<InProgressVisit[]> {
    const rows = await this.visits.inProgress(db, query);
    if (rows.length === 0) return [];
    const booked = await this.bookingItems.plannedMinutes(
      db,
      rows.flatMap((row) => (row.booking_id === null ? [] : [row.booking_id])),
    );
    const walkIns = rows.filter((row) => row.booking_id === null);
    const lines = await this.sales.activeServiceLines(
      db,
      walkIns.flatMap((row) => (row.sale_id === null ? [] : [row.sale_id])),
    );
    const walkInMinutes = await this.walkInMinutes(db, walkIns, lines);
    return rows.map((row) => ({
      employee_id: row.performed_by_employee_id,
      started_at: row.started_at,
      planned_minutes:
        row.booking_id === null
          ? (walkInMinutes.get(row) ?? null)
          : (booked.get(row.booking_id) ?? null),
    }));
  }

  /** The planned minutes of each walk-in with at least one active service line. */
  private async walkInMinutes(
    db: Tx,
    walkIns: readonly InProgressRow[],
    lines: readonly { sale_id: string; service_id: string; service_variant_id: string | null }[],
  ): Promise<Map<InProgressRow, number>> {
    const linesOf = new Map<string, typeof lines>();
    for (const line of lines)
      linesOf.set(line.sale_id, [...(linesOf.get(line.sale_id) ?? []), line]);
    const withLines = walkIns.filter((row) => row.sale_id !== null && linesOf.has(row.sale_id));
    const groups = new Map<string, InProgressRow[]>();
    for (const row of withLines) {
      const key = `${row.branch_id}|${row.location_type}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    const minutes = new Map<InProgressRow, number>();
    for (const group of groups.values()) {
      const [first] = group;
      if (first === undefined) continue;
      const own = (row: InProgressRow) => linesOf.get(row.sale_id ?? '') ?? [];
      const items = [...new Map(group.flatMap(own).map((line) => [keyOf(line), line])).values()];
      const quotes = await this.quotes.quoteEach(db, {
        branch_id: first.branch_id,
        location_type: first.location_type,
        items,
        pairs: group.map((row) => ({
          date: businessDateOf(row.business_date),
          employee_id: row.performed_by_employee_id,
        })),
      });
      const positions = new Map(items.map((item, index) => [keyOf(item), index]));
      for (const [index, row] of group.entries()) {
        const quoted = quotes[index]?.items ?? [];
        minutes.set(
          row,
          own(row).reduce((sum, line) => {
            const item = quoted[positions.get(keyOf(line)) ?? -1];
            return item?.sold === true
              ? sum + (item.duration_minutes ?? 0) + (item.buffer_minutes ?? 0)
              : sum;
          }, 0),
        );
      }
    }
    return minutes;
  }
}
