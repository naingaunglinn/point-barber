import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The position of a branch as the clock-in measures against it (P5-RULE-13 · add-attendance-clock design
// D1): the coordinates and the radius, with the names the clock screen shows. People owns `branches`.

export interface BranchLocationRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  /** `location_radius_meters`; null = the company's `attendance.default_radius_meters`. */
  readonly radius_meters: number | null;
}

@Injectable()
export class BranchLocationsRepository {
  /** The branches among `ids` with their position; bounded by the ids asked for. */
  async ofBranches(db: Tx, ids: readonly string[]): Promise<BranchLocationRow[]> {
    if (ids.length === 0) return [];
    const rows = await db.branches.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        name_mm: true,
        name_en: true,
        latitude: true,
        longitude: true,
        location_radius_meters: true,
      },
      take: ids.length,
    });
    return rows.map((row) => ({
      id: row.id,
      name_mm: row.name_mm,
      name_en: row.name_en,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      radius_meters: row.location_radius_meters,
    }));
  }
}
