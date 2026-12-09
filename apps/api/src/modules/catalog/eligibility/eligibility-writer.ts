import { Injectable } from '@nestjs/common';
import {
  type EligibilitySetRequest,
  type EligibilitySetResponse,
  ErrorCode,
  LocationType,
  type WarningDto,
  branchRoom,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Assignments, DisplayNames } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { BookingWarningReads } from '../bookings/booking-warning-reads.js';
import { bookingItem, cut, notEligibleWarning } from '../bookings/booking-warnings.js';
import { EligibilityRepository } from '../repositories/eligibility.repository.js';
import { EligibilityLock } from './eligibility-lock.js';
import { EligibilityMatrixReader } from './eligibility-matrix.js';
import {
  type EligibilityState,
  type EligibilityWrite,
  planEligibility,
} from './eligibility-planner.js';

export const ELIGIBILITY_SET = 'eligibility.set';
export const ELIGIBILITY_CHANGED = 'eligibility.changed';

interface ChangedPair {
  readonly employee_id: string;
  readonly service_id: string;
  readonly before: EligibilityState;
  readonly after: EligibilityState;
}

const auditItem = (pair: ChangedPair, side: 'before' | 'after') => ({
  employee_id: pair.employee_id,
  service_id: pair.service_id,
  eligible: pair[side].eligible,
  home_allowed: pair[side].home_allowed,
});

// P2.ELG.02 — the bulk set (add-service-eligibility design D3 · P2-RULE-04 · P2-RULE-06 · P2-RULE-12 ·
// owner EL1 / EL2). One transaction: the date is checked first, the branch lock is taken, every tick is
// checked (assigned on the date, sold there — all failures collected, nothing written yet), each item is
// planned against the locked rows of its pair, and a request that changed a row leaves one audit row and
// one event. A request that changed nothing leaves neither (reading 12). The answer is the matrix as of
// `effective_from`; its `warnings` hold `not_eligible_with_bookings` when a pair that ended (or a HOME pair that lost
// `home_allowed`) still has BOOKED bookings from that date on at this branch (add-booking-config-warnings
// design D5 · owner BW3), none of them touched.
@Injectable()
export class EligibilityWriter {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: EligibilityRepository,
    private readonly lock: EligibilityLock,
    private readonly matrix: EligibilityMatrixReader,
    private readonly assignments: Assignments,
    private readonly names: DisplayNames,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
    private readonly bookingReads: BookingWarningReads,
  ) {}

  async set(branchId: string, body: EligibilitySetRequest): Promise<EligibilitySetResponse> {
    await this.matrix.requireBranch(branchId);
    const date = body.effective_from;
    if (date < todayMmt(this.clock.now())) {
      throw new ProblemException(ErrorCode.EFFECTIVE_DATE_PAST, 422);
    }
    const locale = await this.names.callerLocale();
    return this.runner.run(async (tx) => {
      await this.lock.acquire(tx, branchId);
      await this.assertTicksAllowed(tx, branchId, body);
      const changed = await this.apply(tx, branchId, body);
      if (changed.length === 0) {
        this.audit.skip();
      } else {
        await this.audit.emit({
          action: ELIGIBILITY_SET,
          entity_type: 'branches',
          entity_id: branchId,
          branch_id: branchId,
          before: { effective_from: date, items: changed.map((pair) => auditItem(pair, 'before')) },
          after: { effective_from: date, items: changed.map((pair) => auditItem(pair, 'after')) },
        });
        this.events.collect({
          name: ELIGIBILITY_CHANGED,
          payload: {
            branch_id: branchId,
            employee_ids: [...new Set(changed.map((pair) => pair.employee_id))],
          },
          // The branch of the path (Part 2 §13); the ids are the whole payload (API-RT-02).
          rooms: [branchRoom(branchId)],
        });
      }
      const matrix = await this.matrix.read(tx, { branch_id: branchId, as_of: date }, locale);
      return { ...matrix, warnings: await this.warningsOf(tx, branchId, date, changed) };
    });
  }

  /**
   * `not_eligible_with_bookings` (design D5): per service, the BOOKED bookings of this branch from `date` on whose
   * employee's pair ended, or that are HOME bookings whose pair lost `home_allowed`; a booking holding two such
   * services is listed once for each (the item names the service). Order: `starts_at`, booking id, service id.
   */
  private async warningsOf(
    tx: Tx,
    branchId: string,
    date: string,
    changed: readonly ChangedPair[],
  ): Promise<WarningDto[]> {
    const lost = new Map<string, { ended: Set<string>; home: Set<string> }>();
    for (const pair of changed) {
      const ended = pair.before.eligible && !pair.after.eligible;
      const home = pair.before.home_allowed && !pair.after.home_allowed;
      if (!ended && !home) continue;
      const entry = lost.get(pair.service_id) ?? {
        ended: new Set<string>(),
        home: new Set<string>(),
      };
      if (ended) entry.ended.add(pair.employee_id);
      if (home) entry.home.add(pair.employee_id);
      lost.set(pair.service_id, entry);
    }
    const items: ReturnType<typeof bookingItem>[] = [];
    for (const [serviceId, entry] of lost) {
      const rows = await this.bookingReads.holdingService(tx, {
        service_id: serviceId,
        from: date,
        branch_ids: [branchId],
        employee_ids: [...new Set([...entry.ended, ...entry.home])],
      });
      for (const row of rows) {
        const kept =
          entry.ended.has(row.employee_id) ||
          (row.location_type === LocationType.HOME && entry.home.has(row.employee_id));
        if (kept) items.push(bookingItem(row, serviceId));
      }
    }
    items.sort(
      (a, b) =>
        a.starts_at.localeCompare(b.starts_at) ||
        a.booking_id.localeCompare(b.booking_id) ||
        (a.service_id ?? '').localeCompare(b.service_id ?? ''),
    );
    const warning = notEligibleWarning(cut(items).kept);
    return warning === null ? [] : [warning];
  }

  /** Step 4: a tick needs an employee assigned on the date and a service sold there; all failures at once. */
  private async assertTicksAllowed(
    tx: Tx,
    branchId: string,
    body: EligibilitySetRequest,
  ): Promise<void> {
    const ticked = body.items.flatMap((item, index) => (item.eligible ? [{ item, index }] : []));
    const sold = await this.repository.soldAmong(tx, branchId, [
      ...new Set(ticked.map(({ item }) => item.service_id)),
    ]);
    const assigned = new Map<string, boolean>();
    const failures: { field: string; code: ErrorCode }[] = [];
    for (const { item, index } of ticked) {
      let isAssigned = assigned.get(item.employee_id);
      if (isAssigned === undefined) {
        isAssigned = await this.assignments.isAssigned(tx, {
          employee_id: item.employee_id,
          branch_id: branchId,
          date: body.effective_from,
        });
        assigned.set(item.employee_id, isAssigned);
      }
      if (!isAssigned) {
        failures.push({
          field: `items[${index}].employee_id`,
          code: ErrorCode.NOT_ASSIGNED_TO_BRANCH,
        });
      }
      if (!sold.has(item.service_id)) {
        failures.push({ field: `items[${index}].service_id`, code: ErrorCode.NOT_SOLD_HERE });
      }
    }
    // `code` is the first failure's, in item order (reading 3); nothing has been written.
    const first = failures[0];
    if (first !== undefined) throw new ProblemException(first.code, 422, { errors: failures });
  }

  /** Step 5: item by item in order — lock the pair's rows, plan, write (updates before the insert). */
  private async apply(
    tx: Tx,
    branchId: string,
    body: EligibilitySetRequest,
  ): Promise<ChangedPair[]> {
    const now = this.clock.now();
    const changed: ChangedPair[] = [];
    for (const item of body.items) {
      const key = {
        employee_id: item.employee_id,
        branch_id: branchId,
        service_id: item.service_id,
      };
      const rows = await this.repository.lockRowsOfPair(tx, key);
      const plan = planEligibility(rows, item, body.effective_from);
      if (plan.writes.length === 0) continue;
      for (const write of plan.writes) await this.write(tx, key, write, now);
      changed.push({
        employee_id: item.employee_id,
        service_id: item.service_id,
        before: plan.before,
        after: plan.after,
      });
    }
    return changed;
  }

  private async write(
    tx: Tx,
    key: { employee_id: string; branch_id: string; service_id: string },
    write: EligibilityWrite,
    now: Date,
  ): Promise<void> {
    switch (write.kind) {
      case 'insert':
        await this.repository.insert(tx, { ...key, ...write, id: uuidV7(now.getTime()), now });
        return;
      case 'update':
        await this.repository.update(tx, write.id, { ...write, now });
        return;
      case 'archive':
        await this.repository.archive(tx, write.id, now);
        return;
    }
  }
}
