import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type LocationType,
  type Mmk,
  type PriceCellDto,
  type PriceGridDto,
  type PriceGridQuery,
  type PriceHistoryQuery,
  type PriceRowDto,
  type PriceRowPageDto,
  moneyToWire,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import {
  type PriceHistoryRow,
  PriceGridRepository,
} from '../repositories/price-grid.repository.js';
import { type GridCell, composeGrid } from './compose-grid.js';

// The reads of the price page (P2.PRC.01 · P2.PRC.03 — add-service-prices design D1 / D5): the access
// decorator of the route has already decided (a caller whose `price.*` code does not reach the branch got 404),
// so a service id that names no service is the only 404 left here.

/** One cell on the wire: whole MMK as a JSON integer (D-PLT-04). */
export function toCellDto(cell: GridCell): PriceCellDto {
  return {
    service_variant_id: cell.service_variant_id,
    employee_id: cell.employee_id,
    price_amount: moneyToWire(cell.price_amount as Mmk),
    duration_minutes: cell.duration_minutes,
    inherited_from_branch: cell.inherited_from_branch,
  };
}

function toRowDto(row: PriceHistoryRow): PriceRowDto {
  const day = (value: Date): string => value.toISOString().slice(0, 10);
  return {
    id: row.id,
    branch_id: row.branch_id,
    service_variant_id: row.service_variant_id,
    location_type: row.location_type as LocationType,
    employee_id: row.employee_id,
    price_amount: moneyToWire(row.price_amount as Mmk),
    duration_minutes: row.duration_minutes,
    effective_from: day(row.effective_from),
    effective_to: row.effective_to === null ? null : day(row.effective_to),
    created_at: toMmtIso(row.created_at),
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
  };
}

@Injectable()
export class PriceGridReader {
  constructor(
    private readonly repository: PriceGridRepository,
    private readonly clock: Clock,
  ) {}

  private async requireService(db: Tx, serviceId: string): Promise<void> {
    if (!isUuid(serviceId) || !(await this.repository.serviceExists(db, serviceId))) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
  }

  /** P2.PRC.01 — the grid effective on `as_of` (default today, MMT) and every scheduled grid after it. */
  async read(db: Tx, serviceId: string, query: PriceGridQuery): Promise<PriceGridDto> {
    await this.requireService(db, serviceId);
    const rows = await this.repository.rows(db, {
      service_id: serviceId,
      branch_id: query.branch_id,
      location_type: query.location_type,
    });
    const grid = composeGrid(rows, {
      as_of: query.as_of ?? todayMmt(this.clock.now()),
      location: query.location_type,
    });
    return {
      branch_id: query.branch_id,
      location_type: query.location_type,
      as_of: grid.as_of,
      effective_from: grid.effective_from,
      effective_to: grid.effective_to,
      cells: grid.cells.map(toCellDto),
      scheduled: grid.scheduled.map((entry) => ({
        effective_from: entry.effective_from,
        cells: entry.cells.map(toCellDto),
      })),
    };
  }

  /** P2.PRC.03 — every row of the filtered cells, withdrawn rows included; never edited (D-SVC-08). */
  async history(db: Tx, serviceId: string, query: PriceHistoryQuery): Promise<PriceRowPageDto> {
    await this.requireService(db, serviceId);
    const rows = await this.repository.history(db, {
      service_id: serviceId,
      branch_id: query.branch_id,
      location_type: query.location_type,
      service_variant_id: query.service_variant_id,
      employee_id: query.employee_id,
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toRowDto),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }
}
