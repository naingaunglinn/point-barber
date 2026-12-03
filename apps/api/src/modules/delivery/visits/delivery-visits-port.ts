import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import type { VisitForSale, VisitsPort } from '../../sales/index.js';
import { VisitsRepository } from '../repositories/visits.repository.js';
import { VisitEventCollector } from './visit-event-collector.js';
import { visitForSale } from './visit-view.js';

// The VisitsPort of sales, implemented by delivery (design D1) and registered at start-up.
@Injectable()
export class DeliveryVisitsPort implements VisitsPort {
  constructor(
    private readonly visits: VisitsRepository,
    private readonly events: VisitEventCollector,
  ) {}

  async read(db: Tx, visitId: string): Promise<VisitForSale | null> {
    const visit = await this.visits.find(db, visitId);
    return visit === null ? null : visitForSale(visit);
  }

  async readMany(db: Tx, visitIds: readonly string[]): Promise<VisitForSale[]> {
    if (visitIds.length === 0) return [];
    return (await this.visits.findMany(db, visitIds)).map(visitForSale);
  }

  async lockForUpdate(tx: Tx, visitId: string): Promise<VisitForSale> {
    const visit = await this.visits.lockForUpdate(tx, visitId);
    if (visit === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return visitForSale(visit);
  }

  /** FINISH marks the visit and collects its `visit.finished` here — sales never builds a visit's event (ADR-001). */
  async markFinished(
    tx: Tx,
    visitId: string,
    finishedAt: Date,
    recordedAt: Date,
    by: { readonly sale_id: string; readonly user_id: string },
  ): Promise<void> {
    await this.visits.markFinished(tx, visitId, finishedAt, recordedAt);
    const visit = await this.visits.find(tx, visitId);
    if (visit === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    await this.events.finished(tx, visit, by.sale_id, by.user_id);
  }
}
