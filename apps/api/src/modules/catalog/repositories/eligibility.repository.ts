import { Injectable } from '@nestjs/common';
import { type BusinessDate, ServiceStatus, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The rows of `employee_service_eligibilities` and what the matrix lists beside them (add-service-
// eligibility design D3 – D5 · ADR-001 rule 1: `catalog` owns the table). `Eligibility.isEligible` keeps
// its own query in CatalogRepository — the same definition (spec requirement 1), tested together.

/** A non-archived row of one pair, dates as Myanmar calendar dates. */
export interface EligibilityRecord {
  readonly id: string;
  readonly effective_from: BusinessDate;
  readonly effective_to: BusinessDate | null;
  readonly home_allowed: boolean;
}

/** A row of the matrix or of an employee's list. */
export interface EligibilityCell extends EligibilityRecord {
  readonly employee_id: string;
  readonly branch_id: string;
  readonly service_id: string;
}

/** A service sold at a branch, as a matrix column. */
export interface SoldService {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface EligibilityKey {
  readonly employee_id: string;
  readonly branch_id: string;
  readonly service_id: string;
}

const dayOf = (date: BusinessDate): Date => new Date(`${date}T00:00:00Z`);
const isoDate = (value: Date): BusinessDate => businessDateOf(value);

interface RawRow {
  readonly id: string;
  readonly home_allowed: boolean;
  readonly effective_from: string;
  readonly effective_to: string | null;
}

@Injectable()
export class EligibilityRepository {
  /** `eligibility:<branch_id>` — exclusive, held to commit (CG-DB-08 · design D4). */
  async lockBranch(tx: Tx, branchId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`eligibility:${branchId}`}, 0))`;
  }

  /**
   * The non-archived services with an ACTIVE `branch_services` row at the branch, in catalogue order
   * (category, then service — the order of P2.SVC.01), narrowed to one service when asked (design D5).
   */
  soldServices(db: Tx, branchId: string, serviceId?: string): Promise<SoldService[]> {
    return db.services.findMany({
      where: {
        archived_at: null,
        ...(serviceId === undefined ? {} : { id: serviceId }),
        branch_services: { some: { branch_id: branchId, status: ServiceStatus.ACTIVE } },
      },
      orderBy: [
        { service_categories: { sort_order: 'asc' } },
        { sort_order: 'asc' },
        { name_mm: 'asc' },
        { id: 'asc' },
      ],
      select: { id: true, name_mm: true, name_en: true },
      take: READ_ROW_CEILING + 1,
    });
  }

  /** The non-archived rows of the pairs effective on `date` (both ends inclusive). */
  async cellsOn(
    db: Tx,
    key: {
      readonly branch_id: string;
      readonly employee_ids: readonly string[];
      readonly service_ids: readonly string[];
      readonly date: BusinessDate;
    },
  ): Promise<EligibilityCell[]> {
    const day = dayOf(key.date);
    const rows = await db.employee_service_eligibilities.findMany({
      where: {
        branch_id: key.branch_id,
        employee_id: { in: [...key.employee_ids] },
        service_id: { in: [...key.service_ids] },
        archived_at: null,
        effective_from: { lte: day },
        OR: [{ effective_to: null }, { effective_to: { gte: day } }],
      },
      orderBy: [{ employee_id: 'asc' }, { service_id: 'asc' }],
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'EligibilityRepository.cellsOn').map(toCell);
  }

  /**
   * The employee's non-archived rows (P2.ELG.03): effective on `date`, or every one with `history`,
   * limited to `branchIds` when given; ordered by branch code, catalogue order, start date.
   */
  async rowsOfEmployee(
    db: Tx,
    key: {
      readonly employee_id: string;
      readonly branch_ids: readonly string[] | 'all';
      readonly date: BusinessDate;
      readonly history: boolean;
    },
  ): Promise<EligibilityCell[]> {
    const day = dayOf(key.date);
    const rows = await db.employee_service_eligibilities.findMany({
      where: {
        employee_id: key.employee_id,
        archived_at: null,
        ...(key.branch_ids === 'all' ? {} : { branch_id: { in: [...key.branch_ids] } }),
        ...(key.history
          ? {}
          : {
              effective_from: { lte: day },
              OR: [{ effective_to: null }, { effective_to: { gte: day } }],
            }),
      },
      orderBy: [
        { branches: { code: 'asc' } },
        { services: { service_categories: { sort_order: 'asc' } } },
        { services: { sort_order: 'asc' } },
        { services: { name_mm: 'asc' } },
        { service_id: 'asc' },
        { effective_from: 'asc' },
      ],
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'EligibilityRepository.rowsOfEmployee').map(toCell);
  }

  /** The non-archived rows of one pair, locked for the write (design D3 step 5), by start date. */
  async lockRowsOfPair(tx: Tx, key: EligibilityKey): Promise<EligibilityRecord[]> {
    const rows = await tx.$queryRaw<RawRow[]>`
      SELECT id, home_allowed, to_char(effective_from, 'YYYY-MM-DD') AS effective_from,
             to_char(effective_to, 'YYYY-MM-DD') AS effective_to
      FROM employee_service_eligibilities
      WHERE employee_id = ${key.employee_id}::uuid AND branch_id = ${key.branch_id}::uuid
        AND service_id = ${key.service_id}::uuid AND archived_at IS NULL
      ORDER BY effective_from FOR UPDATE`;
    return rows;
  }

  /** The services of the branch that carry an ACTIVE `branch_services` row, among `ids`. */
  async soldAmong(db: Tx, branchId: string, ids: readonly string[]): Promise<Set<string>> {
    const rows = await db.services.findMany({
      where: {
        id: { in: [...ids] },
        archived_at: null,
        branch_services: { some: { branch_id: branchId, status: ServiceStatus.ACTIVE } },
      },
      select: { id: true },
      take: ids.length,
    });
    return new Set(rows.map((row) => row.id));
  }

  async insert(
    tx: Tx,
    row: EligibilityKey & {
      readonly id: string;
      readonly home_allowed: boolean;
      readonly effective_from: BusinessDate;
      readonly effective_to: BusinessDate | null;
      readonly now: Date;
    },
  ): Promise<void> {
    await tx.employee_service_eligibilities.create({
      data: {
        id: row.id,
        employee_id: row.employee_id,
        branch_id: row.branch_id,
        service_id: row.service_id,
        home_allowed: row.home_allowed,
        effective_from: dayOf(row.effective_from),
        effective_to: row.effective_to === null ? null : dayOf(row.effective_to),
        created_at: row.now,
        updated_at: row.now,
      },
    });
  }

  async update(
    tx: Tx,
    id: string,
    change: {
      readonly effective_to: BusinessDate | null;
      readonly home_allowed?: boolean | undefined;
      readonly now: Date;
    },
  ): Promise<void> {
    await tx.employee_service_eligibilities.update({
      where: { id },
      data: {
        effective_to: change.effective_to === null ? null : dayOf(change.effective_to),
        ...(change.home_allowed === undefined ? {} : { home_allowed: change.home_allowed }),
        updated_at: change.now,
      },
    });
  }

  /** Same-day un-tick and rows after the date (D-DB-06 v1.3): the row is kept, never deleted. */
  async archive(tx: Tx, id: string, now: Date): Promise<void> {
    await tx.employee_service_eligibilities.update({
      where: { id },
      data: { archived_at: now, updated_at: now },
    });
  }
}

function toCell(row: {
  id: string;
  employee_id: string;
  branch_id: string;
  service_id: string;
  home_allowed: boolean;
  effective_from: Date;
  effective_to: Date | null;
}): EligibilityCell {
  return {
    id: row.id,
    employee_id: row.employee_id,
    branch_id: row.branch_id,
    service_id: row.service_id,
    home_allowed: row.home_allowed,
    effective_from: isoDate(row.effective_from),
    effective_to: row.effective_to === null ? null : isoDate(row.effective_to),
  };
}
