import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  LocationType,
  type Mmk,
  type PriceGridDto,
  type PriceGridWrite,
  ServicePricingMode,
  type WarningDto,
  branchRoom,
  moneyFromWire,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isPriceOverlap } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { BranchCodes, Assignments } from '../../people/index.js';
import { Audit, SiteContent } from '../../platform/index.js';
import { BookingWarningReads } from '../bookings/booking-warning-reads.js';
import { bookingItem, priceRaisedWarning } from '../bookings/booking-warnings.js';
import { type PriceLookup, raisedBookings } from '../bookings/price-rise.js';
import { type PriceRow, resolvePrice } from '../price-quote/resolve-price.js';
import { CatalogRepository } from '../repositories/catalog.repository.js';
import { PriceWriteRepository } from '../repositories/price-write.repository.js';
import { PriceGridReader } from './price-grid-reader.js';
import { type GridWritePlan, type WriteCell, cellKey, planGridWrite } from './plan-grid-write.js';

// P2.PRC.02 — the grid write of add-service-prices (design D3 · P2-RULE-04 · API-IDEM-05 / 06 · CG-DB-03 /
// 06 / 07): one TransactionRunner.run, READ COMMITTED. The service row is locked first, then the checks run
// (so an options write cannot change the variants under them), then the whole grid's rows are locked in id
// order and read again, and only then does the planner decide. The plan is applied in the order archive →
// shorten → update → insert. A write that changes no row answers 200 with the grid and writes nothing more:
// no audit row, no event, no website refresh.

export const PRICE_SET = 'price.set';
export const PRICE_COPY = 'price.copy';
export const PRICE_WITHDRAW = 'price.withdraw';

export interface PriceWriteResult {
  readonly grid: PriceGridDto;
  /** At least one row was inserted, updated or archived. */
  readonly changed: boolean;
  /** `price_raised_with_bookings` when this write raised the price of BOOKED bookings (owner BW4); else []. */
  readonly warnings: WarningDto[];
}

export interface PriceWriteOptions {
  /** The audit action — `price.set` for a PUT, `price.copy` for a copy. */
  readonly action: string;
  /** Members added to the audit diff beside `location_type` and `effective_from` (`from_branch_id`). */
  readonly diff?: Readonly<Record<string, unknown>>;
}

/** The price in force for a booking's key, from rows read at one moment (P2-RULE-03 resolution). */
const lookupOf =
  (rows: readonly PriceRow[]): PriceLookup =>
  (key) =>
    resolvePrice(rows, key)?.row.price_amount ?? null;

const unprocessable = (code: ErrorCode) => new ProblemException(code, 422);

@Injectable()
export class PriceGridWriter {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: PriceWriteRepository,
    private readonly reader: PriceGridReader,
    private readonly assignments: Assignments,
    private readonly branchCodes: BranchCodes,
    private readonly site: SiteContent,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
    private readonly catalogue: CatalogRepository,
    private readonly bookingReads: BookingWarningReads,
  ) {}

  /** P2.PRC.02 — the whole transaction of a PUT; a race on the DB exclusion is 409 `price_overlap`. */
  async put(
    serviceId: string,
    body: PriceGridWrite,
  ): Promise<PriceGridDto & { warnings: WarningDto[] }> {
    try {
      const { grid, warnings } = await this.runner.run((tx) =>
        this.write(tx, serviceId, body, { action: PRICE_SET }),
      );
      return { ...grid, warnings };
    } catch (error) {
      if (!isPriceOverlap(error)) throw error;
      throw new ProblemException(ErrorCode.PRICE_OVERLAP, 409);
    }
  }

  /**
   * The write inside the caller's transaction (also the body of a copy). The caller maps a race on the
   * exclusion to 409, as `put` does, because the transaction is gone by then.
   */
  async write(
    tx: Tx,
    serviceId: string,
    body: PriceGridWrite,
    options: PriceWriteOptions,
  ): Promise<PriceWriteResult> {
    const service = isUuid(serviceId) ? await this.repository.lockService(tx, serviceId) : null;
    if (service === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const now = this.clock.now();
    const key = {
      service_id: serviceId,
      branch_id: body.branch_id,
      location_type: body.location_type,
    };

    if (!(await this.repository.soldAt(tx, serviceId, body.branch_id))) {
      throw unprocessable(ErrorCode.NOT_SOLD_HERE);
    }
    const cells = await this.checkedCells(tx, serviceId, service.pricing_mode, body);
    if (body.effective_from < todayMmt(now)) throw unprocessable(ErrorCode.EFFECTIVE_DATE_PAST);

    await this.repository.lockGrid(tx, key);
    const rows = await this.repository.gridRows(tx, key);
    const plan = planGridWrite(rows, cells, body.effective_from, toMmtIso(now));
    // The BOOKED bookings of the branch from the start date on, and the prices that applied to them before the
    // plan (owner BW4 · design D4): read after the locks, before anything is written.
    const bookings = await this.bookingReads.holdingService(tx, {
      service_id: serviceId,
      from: body.effective_from,
      branch_ids: [body.branch_id],
    });
    const before =
      bookings.length === 0 ? [] : await this.priceRowsOf(tx, body.branch_id, serviceId);
    const result = await this.commit(tx, serviceId, body, plan, options);
    if (bookings.length === 0 || !result.changed) return result;
    const raised = raisedBookings(
      bookings,
      serviceId,
      lookupOf(before),
      lookupOf(await this.priceRowsOf(tx, body.branch_id, serviceId)),
    );
    const warning = priceRaisedWarning(raised.map((row) => bookingItem(row)));
    return { ...result, warnings: warning === null ? [] : [warning] };
  }

  /** Every non-archived price row of the service at the branch, both locations (a Shop write can raise a HOME booking). */
  private async priceRowsOf(tx: Tx, branchId: string, serviceId: string): Promise<PriceRow[]> {
    return (await this.catalogue.priceRows(tx, branchId, [serviceId])).get(serviceId) ?? [];
  }

  /**
   * Applies a plan of one grid (archive → shorten → update → insert) inside the caller's transaction, after the
   * caller locked the service and the grid and planned from a fresh read; then the audit row, the catalogue
   * event and the website refresh when at least one row changed. A plan with no operation writes none of
   * them. Shared by the write, the copy and the withdraw. Answers with the grid as of today.
   */
  async commit(
    tx: Tx,
    serviceId: string,
    target: Pick<PriceGridWrite, 'branch_id' | 'location_type' | 'effective_from'>,
    plan: GridWritePlan,
    options: PriceWriteOptions,
  ): Promise<PriceWriteResult> {
    const now = this.clock.now();
    const key = {
      service_id: serviceId,
      branch_id: target.branch_id,
      location_type: target.location_type,
    };
    for (const operation of plan.operations) {
      switch (operation.op) {
        case 'archive':
          await this.repository.archive(tx, operation.row.id, now);
          break;
        case 'shorten':
          await this.repository.setEffectiveTo(tx, operation.row.id, operation.effective_to, now);
          break;
        case 'update':
          await this.repository.update(tx, operation.row.id, operation, now);
          break;
        case 'insert':
          await this.repository.insert(tx, { ...operation, id: uuidV7(now.getTime()), key }, now);
          break;
      }
    }

    if (plan.operations.length === 0) {
      this.audit.skip();
    } else {
      await this.audit.emit({
        action: options.action,
        entity_type: 'services',
        entity_id: serviceId,
        branch_id: target.branch_id,
        before: null,
        after: {
          location_type: target.location_type,
          effective_from: target.effective_from,
          ...options.diff,
          cells: plan.changes,
        },
      });
      this.events.collect({
        name: 'catalogue.changed',
        payload: { entity: 'prices', id: serviceId, branch_id: target.branch_id },
        // Only the affected branch (the target of a copy) — Part 2 §13 · API-RT-01, not every branch room.
        rooms: [branchRoom(target.branch_id)],
      });
      await this.site.touch(tx, [
        'services',
        `branch:${await this.branchCodes.codeOf(tx, target.branch_id)}`,
      ]);
    }
    const grid = await this.reader.read(tx, serviceId, {
      branch_id: target.branch_id,
      location_type: target.location_type,
    });
    return { grid, changed: plan.operations.length > 0, warnings: [] };
  }

  /**
   * The checks of P2.PRC.02 before any row changes (owner SP4 / SP5 · P2-RULE-02 / 03 · D-SVC-05): the variant
   * rules, `override_not_allowed`, and a barber price only for an employee assigned at the branch on the start
   * date (a cell that only ends a price is not a barber price and is not asked). Two cells of one key are one
   * cell: the later wins. Returns the cells as the planner reads them.
   */
  private async checkedCells(
    tx: Tx,
    serviceId: string,
    pricingMode: number,
    body: PriceGridWrite,
  ): Promise<WriteCell[]> {
    const options = pricingMode === ServicePricingMode.OPTIONS;
    const variants = options
      ? await this.repository.activeVariantIds(tx, serviceId)
      : new Set<string>();
    const cells = new Map<string, WriteCell>();
    for (const cell of body.cells) {
      const variant = cell.service_variant_id ?? null;
      const employee = cell.employee_id ?? null;
      if (variant !== null && !variants.has(variant)) {
        throw unprocessable(ErrorCode.VARIANT_NOT_OF_SERVICE);
      }
      if (variant === null && options) throw unprocessable(ErrorCode.VARIANT_REQUIRED);
      if (employee !== null && (options || body.location_type === LocationType.HOME)) {
        throw unprocessable(ErrorCode.OVERRIDE_NOT_ALLOWED);
      }
      if (
        employee !== null &&
        cell.price_amount !== null &&
        !(await this.assignments.isAssigned(tx, {
          employee_id: employee,
          branch_id: body.branch_id,
          date: body.effective_from,
        }))
      ) {
        throw unprocessable(ErrorCode.NOT_ASSIGNED_TO_BRANCH);
      }
      cells.set(cellKey(variant, employee), {
        service_variant_id: variant,
        employee_id: employee,
        price_amount: cell.price_amount === null ? null : (moneyFromWire(cell.price_amount) as Mmk),
        duration_minutes: cell.duration_minutes ?? null,
      });
    }
    return [...cells.values()];
  }
}
