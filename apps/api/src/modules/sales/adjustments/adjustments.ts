import { Injectable } from '@nestjs/common';
import {
  type SaleAdjustmentCreate,
  ErrorCode,
  type SaleDto,
  SaleAdjustmentType,
  SaleStatus,
  businessDateOf,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { DayLock } from '../../cash-closing/index.js';
import { Assignments } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { EffectiveSale, type EffectiveSaleFigures } from '../effective/effective-sale.js';
import { Sales } from '../lines/sales.js';
import { SaleAdjustmentsRepository } from '../repositories/sale-adjustments.repository.js';
import { SalesRepository } from '../repositories/sales.repository.js';
import { type SaleViewer, SaleView } from '../view/sale-view.js';
import { ADJUSTMENT_CREATE } from './adjustment-actions.js';
import { AdjustmentRules, type PlannedRow } from './adjustment-rules.js';

// P4.ADJ.01 — one correction of a FINISHED sale (design D3 · P4-RULE-15 · API-IDEM-06): one transaction,
// no Idempotency-Key (the natural key is the effective value, P4-RULE-22). The numbered steps of D3 are
// the lock order: 1 read without a lock, 2 the day lock of the sale date (types 1 - 3), 4 the sale row,
// 5 the effective figures, 6 the pure plan, 8 the ledger row, 10 the audit row. This part builds types 9
// and 3; type 2 (step 3, the payroll lock: task 3.3) and type 1 (steps 7 and 9: the reference and the
// verification flag copy, PR A4) follow.
// A refusal throws and a replay calls Audit.skip(), so neither leaves a row.

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';

@Injectable()
export class Adjustments {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly prisma: PrismaService,
    private readonly sales: Sales,
    private readonly saleRows: SalesRepository,
    private readonly effective: EffectiveSale,
    private readonly ledger: SaleAdjustmentsRepository,
    private readonly dayLock: DayLock,
    private readonly assignments: Assignments,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly view: SaleView,
  ) {}

  async apply(viewer: SaleViewer, saleId: string, body: SaleAdjustmentCreate): Promise<SaleDto> {
    if (blank(body.reason)) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    if (
      body.adjustment_type === SaleAdjustmentType.PAYMENT_METHOD ||
      body.adjustment_type === SaleAdjustmentType.PERFORMER
    ) {
      // Type 2: task 3.3 (the payroll lock); type 1: PR A4 (the reference and the flag copy).
      throw new Error(`adjustment type ${body.adjustment_type} is not built yet`);
    }
    await this.runner.run((tx) => this.write(tx, viewer.actor, saleId, body));
    const sale = await this.view.build(this.prisma, saleId, viewer);
    if (sale === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return sale;
  }

  private async write(
    tx: Tx,
    actor: Actor,
    saleId: string,
    body: SaleAdjustmentCreate,
  ): Promise<void> {
    const type = body.adjustment_type;
    const reason = body.reason.trim();
    const now = this.clock.now();
    // 1 - branch and date without a lock.
    const unlocked = await this.saleRows.find(tx, saleId);
    if (unlocked === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const date = unlocked.business_date === null ? null : businessDateOf(unlocked.business_date);
    // 2 - types 1 - 3: the day of the sale, not today (owner B9). A note takes no lock.
    if (date !== null && type !== SaleAdjustmentType.OTHER)
      await this.dayLock.assertOpen(tx, unlocked.branch_id, date);
    // 4 - the sale row; FINISHED is checked after the lock.
    const sale = await this.sales.lockForUpdate(tx, saleId);
    if (sale.status !== SaleStatus.FINISHED || date === null)
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: sale.status },
      });
    // 5 - 6 - the figures after the lock, then the pure plan.
    const effective = await this.effective.of(tx, saleId);
    const plan = AdjustmentRules.plan({
      body,
      reason,
      actor_user_id: actor.user_id,
      effective,
      facts: {
        latest_note:
          type === SaleAdjustmentType.OTHER ? await this.ledger.latestType9(tx, saleId) : null,
        new_employee_assigned: await this.assigned(tx, body, sale.branch_id, date),
        new_method: null,
      },
    });
    if (plan.kind === 'refuse')
      throw new ProblemException(plan.code, plan.status, plan.options ?? {});
    if (plan.kind === 'replay') {
      this.audit.skip();
      return;
    }
    // 8 - the row; `adjusted_at` is the column default (design D3 step 8).
    await this.ledger.insert(tx, {
      id: uuidV7(now.getTime()),
      sale_id: sale.id,
      ...plan.row,
      adjusted_by_user_id: actor.user_id,
    });
    // 10 - the audit row with the effective value before and the new one after.
    const { before, after } = auditValues(plan.row, effective);
    await this.audit.emit({
      action: ADJUSTMENT_CREATE,
      entity_type: 'sales',
      entity_id: sale.id,
      branch_id: sale.branch_id,
      before,
      after,
      reason,
      actor_user_id: actor.user_id,
    });
  }

  /** Type 3: the new collector is ACTIVE and assigned to the branch on the sale date (owner B3). */
  private async assigned(
    tx: Tx,
    body: SaleAdjustmentCreate,
    branchId: string,
    date: string,
  ): Promise<boolean> {
    const employeeId = body.new_employee_id;
    if (employeeId === undefined || employeeId === null) return true;
    if (body.adjustment_type !== SaleAdjustmentType.COLLECTED_BY) return true;
    return this.assignments.isActiveAndAssigned(tx, {
      employee_id: employeeId,
      branch_id: branchId,
      date,
    });
  }
}

/** `before` / `after` of the audit row: ids and employees only, no amount, no secret (D-AUD-02). */
function auditValues(
  row: PlannedRow,
  effective: EffectiveSaleFigures,
): { before: Record<string, unknown> | null; after: Record<string, unknown> } {
  if (row.adjustment_type === SaleAdjustmentType.COLLECTED_BY) {
    const payment = effective.payments.find((entry) => entry.id === row.payment_id);
    return {
      before: {
        payment_id: row.payment_id,
        collected_by_employee_id: payment?.effective_collected_by_employee_id ?? null,
      },
      after: { payment_id: row.payment_id, collected_by_employee_id: row.new_employee_id },
    };
  }
  return { before: null, after: { adjustment_type: row.adjustment_type } };
}
