import { Injectable } from '@nestjs/common';
import {
  type CompleteRequest,
  ErrorCode,
  type LateEntry,
  LateEntryReason,
  ProxyReason,
  type RequestLookupDto,
  type StartVisitRequest,
  VisitStatus,
  type VisitDto,
  type WarningDto,
  businessDateOf,
  todayMmt,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { DayLock } from '../../cash-closing/index.js';
import { PayrollLock } from '../../payroll/index.js';
import { StockMovements } from '../../inventory/index.js';
import { Assignments } from '../../people/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import type { EvidenceVisit, EvidenceVisitsQuery } from '../../scheduling/index.js';
import {
  Payments,
  RefundsRepository,
  SaleEventCollector,
  Sales,
  type SaleViewer,
  assertLateEntryOrder,
  enteredTime,
} from '../../sales/index.js';
import { type VisitRow, VisitsRepository } from '../repositories/visits.repository.js';
import { VisitEventCollector } from './visit-event-collector.js';
import { VisitView, visitForSale } from './visit-view.js';

// The visit endpoints of the walk-in (P4.VIS.02 – .06 · P4-RULE-02 / 11 · design D4 / D7). Who may call
// them is decided by the guards (design D2); START's read-scope check is here because the branch is in
// the body. Each write is one transaction at READ COMMITTED, locks first, checks after the locks.

/**
 * The most visits of one employee on one date the evidence panel reads (add-attendance-records design D8 ·
 * CG-PERF-02 — a barber does not finish a hundred visits in a day); the read asks for one more, so the caller can
 * tell the cap was hit.
 */
export const EVIDENCE_VISITS_MAX = 100;

/** The audit actions of the visit endpoints (their @Audited lists name the same constants). */
export const VISIT_START = 'visit.start';
export const VISIT_COMPLETE = 'visit.complete';
export const VISIT_INCOMPLETE = 'visit.incomplete';

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';

@Injectable()
export class Visits {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly prisma: PrismaService,
    private readonly idempotency: Idempotency,
    private readonly visits: VisitsRepository,
    private readonly sales: Sales,
    private readonly payments: Payments,
    private readonly refunds: RefundsRepository,
    private readonly stockMovements: StockMovements,
    private readonly view: VisitView,
    private readonly dayLock: DayLock,
    private readonly payrollLock: PayrollLock,
    private readonly assignments: Assignments,
    private readonly audit: Audit,
    private readonly visitEvents: VisitEventCollector,
    private readonly saleEvents: SaleEventCollector,
    private readonly clock: Clock,
  ) {}

  /**
   * P5.ATR.07 (add-attendance-records design D1): the visits of `date` at the branches of `branch_ids` that the
   * employee performed (`role = performer`) or whose START the employee's user recorded (`recorder`), by start
   * time. At most `EVIDENCE_VISITS_MAX + 1` rows.
   */
  async evidenceOf(db: Tx, query: EvidenceVisitsQuery): Promise<EvidenceVisit[]> {
    const rows = await this.visits.evidenceOf(db, {
      employee_id: query.employee_id,
      user_id: query.user_id,
      date: query.date,
      scope: query.branch_ids,
      take: EVIDENCE_VISITS_MAX + 1,
    });
    return rows.map((row) => ({
      visit_id: row.id,
      branch_id: row.branch_id,
      status: row.status,
      started_at: row.started_at,
      completed_at: row.completed_at,
      finished_at: row.finished_at,
      role: row.performed_by_employee_id === query.employee_id ? 'performer' : 'recorder',
    }));
  }

  /**
   * P4.VIS.03 START (walk-in): the location is the branch; the performer is the caller's own employee
   * unless `performed_by_employee_id` names a colleague (add-proxy-recording design D1 – D3 · D-VIS-04
   * / 12 · P4-RULE-02 #2). Through Idempotency.run — a replay answers the stored visit (`replayed`),
   * with no audit row.
   *
   * A START for another barber needs `proxy_reason` 1 or 2 (400 `reason_required`); for oneself none
   * (400 `validation`) — both before any lock. The assignment, the unpaid block and, on a late entry,
   * the payroll lock are the performer's; with reason 1 the recorder must be assigned too (owner PY-A
   * = A), because he then holds the cash (D-VIS-06).
   *
   * With `late_entry` (add-late-entry design D3 · D-VIS-13 · P4-RULE-02 / 13) the visit is yesterday's
   * paper walk-in: its checks run before the transaction, the visit date is the business date of the
   * entered start, the day lock and the payroll lock are taken on that date, and the unpaid block is
   * skipped — a late entry neither waits for nor blocks the barber's live visits.
   */
  async start(
    viewer: SaleViewer,
    scope: ReadScope,
    body: StartVisitRequest,
    key: string,
  ): Promise<{ replayed: boolean; visit: VisitDto }> {
    const { actor } = viewer;
    if (!inReadScope(scope, body.branch_id))
      throw new ProblemException(ErrorCode.OUT_OF_SCOPE, 403);
    const late = body.late_entry ?? null;
    const performer = body.performed_by_employee_id ?? actor.employee_id;
    const reason = body.proxy_reason ?? null;
    this.assertProxyReason(performer === actor.employee_id, reason);
    if (late !== null) this.assertLateEntry(viewer, body.branch_id, late);
    let warnings: WarningDto[] = [];
    const { replayed, row } = await this.runner.run((tx) =>
      this.idempotency.run(tx, {
        key,
        find: () => this.visits.findByClientRequestId(tx, key),
        same: (visit) =>
          visit.started_by_user_id === actor.user_id &&
          visit.branch_id === body.branch_id &&
          visit.booking_id === null &&
          // late_entry and proxy_reason are not identifying members (add-late-entry recorded reading 5 ·
          // add-proxy-recording recorded reading 3); the performer is the resolved one.
          visit.performed_by_employee_id === performer,
        create: async () => {
          const now = this.clock.now();
          const startedAt = late === null ? now : new Date(late.started_at);
          const date = businessDateOf(startedAt);
          await this.dayLock.assertOpen(tx, body.branch_id, date);
          if (late !== null)
            await this.payrollLock.assertNotFinalized(tx, {
              employee_ids: [performer],
              dates: [date],
            });
          await this.assertAssigned(tx, performer, body.branch_id, date);
          if (reason === ProxyReason.PHONE_UNAVAILABLE)
            await this.assertAssigned(tx, actor.employee_id, body.branch_id, date);
          const unpaid = late === null ? await this.visits.awaitingPayment(tx, performer) : null;
          if (unpaid !== null)
            throw new ProblemException(ErrorCode.UNPAID_VISIT_OPEN, 422, {
              context: { visit_id: unpaid.id },
            });
          const visit = await this.visits.insertWalkIn(tx, {
            id: uuidV7(now.getTime()),
            client_request_id: key,
            branch_id: body.branch_id,
            performed_by_employee_id: performer,
            started_by_user_id: actor.user_id,
            proxy_reason: reason,
            started_at: startedAt,
            recorded_at: now,
            business_date: date,
            late_entry:
              late === null ? null : { reason: late.reason, note: late.note?.trim() || null },
          });
          const sale = await this.sales.createOpenForVisit(tx, visit, key);
          warnings = await this.sales.addServiceLines(
            tx,
            sale,
            visitForSale(visit),
            body.items ?? [],
            null,
          );
          await this.audit.emit({
            action: VISIT_START,
            entity_type: 'visits',
            entity_id: visit.id,
            branch_id: visit.branch_id,
            after: {
              sale_id: sale.id,
              business_date: date,
              service_ids: (body.items ?? []).map((item) => item.service_id),
            },
            actor_user_id: actor.user_id,
          });
          await this.visitEvents.started(tx, visit, sale.id, actor.user_id);
          return visit;
        },
      }),
    );
    return { replayed, visit: await this.view.of(this.prisma, row, viewer, warnings) };
  }

  /**
   * The proxy-reason checks of START that need only the caller (design D1 · API-DATA-11): another
   * performer needs reason 1 or 2 (400 `reason_required`); oneself takes none (400 `validation`,
   * `errors[0].field` = `proxy_reason` — recorded reading 1).
   */
  private assertProxyReason(forSelf: boolean, reason: number | null): void {
    if (!forSelf && reason === null) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    if (forSelf && reason !== null)
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'proxy_reason', code: 'custom' }],
      });
  }

  /** ACTIVE and assigned to the branch on the visit date, else 422 `not_assigned_to_branch`. */
  private async assertAssigned(
    tx: Tx,
    employeeId: string,
    branchId: string,
    date: string,
  ): Promise<void> {
    const assigned = await this.assignments.isActiveAndAssigned(tx, {
      employee_id: employeeId,
      branch_id: branchId,
      date,
    });
    if (!assigned) throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
  }

  /**
   * The late-entry checks of START that need no row (design D3 step 2): the code through the handler
   * policy (API-PERM-02 — 403 with `context.required`), OTHER's note (400 `reason_required` —
   * API-DATA-11), then a start later than now (422 `late_entry_time` — LE-1), before any lock.
   */
  private assertLateEntry(viewer: SaleViewer, branchId: string, late: LateEntry): void {
    if (!viewer.can('sale.late_entry', branchId))
      throw new ProblemException(ErrorCode.FORBIDDEN, 403, {
        context: { required: 'sale.late_entry' },
      });
    if (late.reason === LateEntryReason.OTHER && blank(late.note))
      throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    assertLateEntryOrder({ startedAt: late.started_at, now: this.clock.now() });
  }

  /**
   * P4.VIS.05 COMPLETE — at least one active SERVICE line; a repeat changes nothing (P4-RULE-11). A
   * late entry takes the entered `completed_at`: required, after the start, before the payments already
   * on the sale and not later than now — checked before the locks and again with the locked payments
   * (add-late-entry design D4 · recorded reading 1). Any other visit ignores a sent one.
   */
  async complete(
    viewer: SaleViewer,
    visitId: string,
    body: CompleteRequest = {},
  ): Promise<VisitDto> {
    const visit = await this.runner.run(async (tx) => {
      const now = this.clock.now();
      const before = await this.visits.find(tx, visitId);
      const late = before?.is_late_entry === true && before.status === VisitStatus.STARTED;
      const completedAt = late ? enteredTime(body.completed_at, 'completed_at') : now;
      const order = async (startedAt: Date, saleId: string) =>
        assertLateEntryOrder({
          startedAt,
          completedAt,
          receivedAts: await this.sales.receivedAts(tx, saleId),
          now,
        });
      if (before !== null && late) {
        const unlocked = await this.sales.findByVisit(tx, before.id);
        if (unlocked !== null) await order(before.started_at, unlocked.id);
      }
      const { visit: locked, saleId } = await this.lockSaleThenVisit(tx, visitId);
      if (locked.status === VisitStatus.COMPLETED) {
        this.audit.skip();
        return locked;
      }
      if (locked.status !== VisitStatus.STARTED)
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: locked.status },
        });
      if (!(await this.sales.hasActiveServiceLine(tx, saleId)))
        throw new ProblemException(ErrorCode.SERVICE_REQUIRED, 422);
      if (late) {
        await this.sales.lockPayments(tx, saleId);
        await order(locked.started_at, saleId);
      }
      await this.visits.markCompleted(tx, locked.id, completedAt, viewer.actor.user_id, now);
      await this.audit.emit({
        action: VISIT_COMPLETE,
        entity_type: 'visits',
        entity_id: locked.id,
        branch_id: locked.branch_id,
        before: { status: VisitStatus.STARTED },
        after: { status: VisitStatus.COMPLETED },
        actor_user_id: viewer.actor.user_id,
      });
      await this.visitEvents.completed(tx, locked, saleId, viewer.actor.user_id);
      return locked;
    });
    return this.read(viewer, visit.id);
  }

  /**
   * P4.VIS.06 INCOMPLETE — from STARTED or COMPLETED with an OPEN sale and no non-voided payment;
   * the sale is CANCELLED, no receipt number is taken and no day lock is taken (P4-RULE-11).
   */
  async incomplete(
    viewer: SaleViewer,
    visitId: string,
    reason: string | null | undefined,
  ): Promise<VisitDto> {
    if (blank(reason)) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    const text = reason as string;
    await this.runner.run(async (tx) => {
      const { visit: locked, saleId } = await this.lockSaleThenVisit(tx, visitId);
      const live = await this.sales.lockPayments(tx, saleId);
      if (locked.status === VisitStatus.INCOMPLETE) {
        this.audit.skip();
        return;
      }
      if (locked.status === VisitStatus.FINISHED)
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: locked.status },
        });
      if (live > 0) throw new ProblemException(ErrorCode.PAYMENTS_EXIST, 422);
      const now = this.clock.now();
      await this.visits.markIncomplete(tx, locked.id, now, viewer.actor.user_id, text);
      await this.sales.cancelForVisit(tx, saleId, now);
      await this.audit.emit({
        action: VISIT_INCOMPLETE,
        entity_type: 'visits',
        entity_id: locked.id,
        branch_id: locked.branch_id,
        before: { status: locked.status },
        after: { status: VisitStatus.INCOMPLETE, sale_id: saleId },
        reason: text,
        actor_user_id: viewer.actor.user_id,
      });
      // INCOMPLETE is one transaction with two events (P4.VIS.06): the visit's, then the sale's.
      await this.visitEvents.incomplete(tx, locked, saleId, viewer.actor.user_id);
      this.saleEvents.cancelled(
        { id: saleId, branch_id: locked.branch_id, visit_id: locked.id },
        await this.visitEvents.partiesOf(tx, locked),
        viewer.actor.user_id,
      );
    });
    return this.read(viewer, visitId);
  }

  /** P4.VIS.04 — the visit with its sale; 404 when there is none (reads open no transaction). */
  async read(viewer: SaleViewer, visitId: string): Promise<VisitDto> {
    const visit = await this.visits.find(this.prisma, visitId);
    if (visit === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.view.of(this.prisma, visit, viewer);
  }

  /** P4.VIS.02 — the caller's visits (performer or recorder). */
  async mine(
    viewer: SaleViewer,
    filter: { readonly statuses?: readonly number[]; readonly date?: string },
  ): Promise<{ items: VisitDto[] }> {
    const rows = await this.visits.mine(this.prisma, viewer.actor, {
      ...filter,
      today: todayMmt(this.clock.now()),
    });
    const items: VisitDto[] = [];
    for (const row of rows) items.push(await this.view.of(this.prisma, row, viewer));
    return { items };
  }

  /**
   * P4.REQ.01 — what the caller saved under a client request id (design D7): a visit (with its sale),
   * else a product-only sale (the key it was created under), else a payment (with its sale and visit), else a
   * refund (with its sale), else a usage or manual adjustment of stock (add-stock-levels-usage D7); null when nothing was saved or another
   * user saved it.
   */
  async lookupRequest(userId: string, key: string): Promise<RequestLookupDto | null> {
    const visit = await this.visits.findByClientRequestId(this.prisma, key);
    if (visit !== null && visit.started_by_user_id === userId) {
      const sale = await this.sales.findByVisit(this.prisma, visit.id);
      return {
        client_request_id: key,
        resource_type: 'visit',
        id: visit.id,
        sale_id: sale?.id ?? null,
        visit_id: null,
      };
    }
    // A product-only sale (P4.SAL.03 — the sale carries the key); only its creator finds it.
    const sale = await this.sales.findProductOnlyByKey(this.prisma, key);
    if (sale !== null && (await this.sales.creatorOf(this.prisma, sale.id)) === userId)
      return {
        client_request_id: key,
        resource_type: 'sale',
        id: sale.id,
        sale_id: sale.id,
        visit_id: null,
      };
    const payment = await this.payments.createdBy(userId, key);
    if (payment !== null) {
      return {
        client_request_id: key,
        resource_type: 'payment',
        id: payment.id,
        sale_id: payment.sale_id,
        visit_id: payment.visit_id,
      };
    }
    // A manual refund (add-refunds design D1 · P4.REQ.01); only the refunder finds it.
    const refund = await this.refunds.createdBy(this.prisma, userId, key);
    if (refund !== null)
      return {
        client_request_id: key,
        resource_type: 'refund',
        id: refund.id,
        sale_id: refund.sale_id,
        visit_id: null,
      };
    const movement = await this.stockMovements.findByClientRequestId(this.prisma, userId, key);
    if (movement === null) return null;
    return {
      client_request_id: key,
      resource_type: 'stock_movement',
      id: movement.id,
      sale_id: null,
      visit_id: null,
    };
  }

  /** The row of the visit by id without a lock, then sale FOR UPDATE → visit FOR UPDATE (design D4). */
  private async lockSaleThenVisit(
    tx: Tx,
    visitId: string,
  ): Promise<{ visit: VisitRow; saleId: string }> {
    const sale = await this.sales.findByVisit(tx, visitId);
    if (sale === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    await this.sales.lockForUpdate(tx, sale.id);
    const visit = await this.visits.lockForUpdate(tx, visitId);
    if (visit === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return { visit, saleId: sale.id };
  }
}
