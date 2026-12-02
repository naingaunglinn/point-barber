import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type PriceGridDto,
  type PriceWithdrawRequest,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isPriceOverlap } from '../../../common/database/errors.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { PriceGridRepository } from '../repositories/price-grid.repository.js';
import { PriceWriteRepository } from '../repositories/price-write.repository.js';
import { PRICE_WITHDRAW, PriceGridWriter } from './price-grid-writer.js';
import { planWithdraw } from './plan-withdraw.js';

// P2.PRC.05 — "Withdraw" a scheduled grid (add-service-prices design D6 · P2-RULE-04 · D-DAT-05): the rows that
// start on `effective_from` are archived and the row before them is linked to the next one. A start date of
// today or earlier is 422 `grid_effective` before any lock. A withdraw that finds no row starting on the date
// answers 200 with the grid and writes no audit row (an end-only change is not a row to withdraw).

@Injectable()
export class PriceWithdraw {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly grids: PriceGridRepository,
    private readonly repository: PriceWriteRepository,
    private readonly writer: PriceGridWriter,
    private readonly clock: Clock,
  ) {}

  async withdraw(serviceId: string, body: PriceWithdrawRequest): Promise<PriceGridDto> {
    try {
      const { grid } = await this.runner.run(async (tx) => {
        if (!isUuid(serviceId) || !(await this.grids.serviceExists(tx, serviceId))) {
          throw new ProblemException(ErrorCode.NOT_FOUND, 404);
        }
        this.assertScheduled(body.effective_from);
        if ((await this.repository.lockService(tx, serviceId)) === null) {
          throw new ProblemException(ErrorCode.NOT_FOUND, 404);
        }
        const key = {
          service_id: serviceId,
          branch_id: body.branch_id,
          location_type: body.location_type,
        };
        await this.repository.lockGrid(tx, key);
        // A wait for the lock may have run past midnight: the date is asked again.
        this.assertScheduled(body.effective_from);
        const rows = await this.repository.gridRows(tx, key);
        const plan = planWithdraw(rows, body.effective_from, toMmtIso(this.clock.now()));
        return this.writer.commit(tx, serviceId, body, plan, { action: PRICE_WITHDRAW });
      });
      return grid;
    } catch (error) {
      if (!isPriceOverlap(error)) throw error;
      throw new ProblemException(ErrorCode.PRICE_OVERLAP, 409);
    }
  }

  /** Only a grid that starts after today can be withdrawn (P2.PRC.05). */
  private assertScheduled(effectiveFrom: string): void {
    if (effectiveFrom <= todayMmt(this.clock.now())) {
      throw new ProblemException(ErrorCode.GRID_EFFECTIVE, 422);
    }
  }
}
