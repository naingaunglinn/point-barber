import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  LocationType,
  type Mmk,
  type PriceCellDto,
  type PriceCopyRequest,
  type PriceGridDto,
  type PriceGridWrite,
  type WarningDto,
  moneyToWire,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isPriceOverlap } from '../../../common/database/errors.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Assignments } from '../../people/index.js';
import { PriceGridRepository } from '../repositories/price-grid.repository.js';
import { PriceWriteRepository } from '../repositories/price-write.repository.js';
import { type CopyWarning, selectCopyCells } from './select-copy-cells.js';
import { PRICE_COPY, PriceGridWriter } from './price-grid-writer.js';

// P2.PRC.04 — "Copy from branch" (add-service-prices design D6 · owner SP1 – SP3): the explicit cells
// effective today at the source branch are written at the target from `effective_from` by the rules of
// P2.PRC.02, so the whole target grid is replaced. The source is only read — no lock — and the write runs on
// `PriceGridWriter.write` in the same transaction, which locks the service and the target grid, checks the
// target (it must sell the service) and plans from a fresh read.

export interface PriceCopyResult extends PriceGridDto {
  readonly warnings: (CopyWarning | WarningDto)[];
}

@Injectable()
export class PriceCopy {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly grids: PriceGridRepository,
    private readonly repository: PriceWriteRepository,
    private readonly writer: PriceGridWriter,
    private readonly assignments: Assignments,
    private readonly clock: Clock,
  ) {}

  async copy(serviceId: string, body: PriceCopyRequest): Promise<PriceCopyResult> {
    try {
      return await this.runner.run(async (tx) => {
        if (!isUuid(serviceId) || !(await this.grids.serviceExists(tx, serviceId))) {
          throw new ProblemException(ErrorCode.NOT_FOUND, 404);
        }
        const source = await this.grids.rows(tx, {
          service_id: serviceId,
          branch_id: body.from_branch_id,
          location_type: body.location_type,
        });
        const active = await this.repository.activeVariantIds(tx, serviceId);
        const assigned = new Set(
          body.location_type === LocationType.BRANCH
            ? await this.assignments.employeesAssignedOn(tx, {
                branch_id: body.to_branch_id,
                date: body.effective_from,
              })
            : [],
        );
        const selection = selectCopyCells(source, {
          location: body.location_type,
          today: todayMmt(this.clock.now()),
          archivedVariantIds: new Set(
            source
              .map((row) => row.service_variant_id)
              .filter((id): id is string => id !== null && !active.has(id)),
          ),
          assignedEmployeeIds: assigned,
        });
        const write: PriceGridWrite = {
          branch_id: body.to_branch_id,
          location_type: body.location_type,
          effective_from: body.effective_from,
          cells: selection.cells.map((cell): PriceCellDto => ({
            service_variant_id: cell.service_variant_id,
            employee_id: cell.employee_id,
            price_amount: cell.price_amount === null ? null : moneyToWire(cell.price_amount as Mmk),
            duration_minutes: cell.duration_minutes,
          })),
        };
        const { grid, warnings } = await this.writer.write(tx, serviceId, write, {
          action: PRICE_COPY,
          diff: { from_branch_id: body.from_branch_id },
        });
        // The copy's own skip warnings come first (reading 8), then `price_raised_with_bookings`.
        return { ...grid, warnings: [...selection.warnings, ...warnings] };
      });
    } catch (error) {
      if (!isPriceOverlap(error)) throw error;
      throw new ProblemException(ErrorCode.PRICE_OVERLAP, 409);
    }
  }
}
