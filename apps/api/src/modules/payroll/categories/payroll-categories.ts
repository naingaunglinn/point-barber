import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type PayrollCategory,
  type PayrollCategoryCreate,
  type PayrollCategoryListQuery,
  type PayrollCategoryUpdate,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { zawgyiCheck } from '../../../common/http/zawgyi-check.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  type PayrollCategoryRow,
  PayrollCategoriesRepository,
} from '../repositories/payroll-categories.repository.js';

// P5.CAT.01 – 05 — the payroll line categories (add-salaries-pay-tab design D8 · P5-RULE-19). Each write
// runs inside the caller's TransactionRunner.run; the audit rows carry no branch (a private company
// master). Order of checks on a PATCH: Zod → Zawgyi → the row under its lock (404 for an unknown or
// archived row) → `expected_updated_at` → the system-row rule → the name → the diff.

export const PAYROLL_CATEGORY_CREATE = 'payroll_category.create';
export const PAYROLL_CATEGORY_UPDATE = 'payroll_category.update';
export const PAYROLL_CATEGORY_ARCHIVE = 'payroll_category.archive';
export const PAYROLL_CATEGORY_RESTORE = 'payroll_category.restore';
const ENTITY = 'payroll_line_categories';

const EDITABLE = ['name_mm', 'name_en', 'status', 'sort_order'] as const;
type Editable = (typeof EDITABLE)[number];

/** The wire form of a row; `updated_at` keeps its milliseconds (API-IDEM-04), `archived_at` does not. */
export function toPayrollCategory(row: PayrollCategoryRow): PayrollCategory {
  return {
    id: row.id,
    name_mm: row.name_mm,
    name_en: row.name_en,
    kind: row.kind,
    system_code: row.system_code,
    sort_order: row.sort_order,
    status: row.status,
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

/** The members sent with a value other than the stored one, in EDITABLE order. */
function changedMembers(stored: PayrollCategoryRow, sent: PayrollCategoryUpdate): Editable[] {
  return EDITABLE.filter((member) => sent[member] !== undefined && sent[member] !== stored[member]);
}

@Injectable()
export class PayrollCategories {
  constructor(
    private readonly repository: PayrollCategoriesRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** P5.CAT.01 — the access check is the controller's; this reads what it is asked. */
  async list(db: Tx, query: PayrollCategoryListQuery): Promise<PayrollCategory[]> {
    const rows = await this.repository.list(db, {
      kind: query.kind,
      statuses: query.status,
      includeArchived: query.include_archived,
    });
    return rows.map(toPayrollCategory);
  }

  /**
   * The category a new payroll line may use — ACTIVE and not archived — or null (add-payroll-runs reads it
   * for a MANUAL line; the codes `category_inactive` / `category_not_allowed` are that change's).
   */
  findActive(db: Tx, id: string): Promise<PayrollCategoryRow | null> {
    return isUuid(id) ? this.repository.findActive(db, id) : Promise.resolve(null);
  }

  /** The system category of a code 1 – 8, for the `category_id` of an AUTO line; null when not seeded. */
  systemCategory(db: Tx, systemCode: number): Promise<PayrollCategoryRow | null> {
    return this.repository.findBySystemCode(db, systemCode);
  }

  /**
   * P5.CAT.02 — a custom row: `system_code` null, ACTIVE, placed after the highest non-archived
   * `sort_order` unless one is sent (SA4). The name is checked first (409 `already_exists`); the unique
   * index decides a race (SA5) and the error filter maps it to the same answer.
   */
  async create(tx: Tx, body: PayrollCategoryCreate): Promise<PayrollCategory> {
    zawgyiCheck({ name_mm: body.name_mm, name_en: body.name_en });
    if (await this.repository.nameTaken(tx, body.name_mm))
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    const companyId = await this.company.id(tx);
    const now = this.clock.now();
    const row = {
      id: uuidV7(now.getTime()),
      company_id: companyId,
      name_mm: body.name_mm,
      name_en: body.name_en ?? null,
      kind: body.kind,
      sort_order: body.sort_order ?? (await this.repository.maxSortOrder(tx)) + 1,
    };
    await this.repository.insert(tx, row, now);
    await this.audit.emit({
      action: PAYROLL_CATEGORY_CREATE,
      entity_type: ENTITY,
      entity_id: row.id,
      branch_id: null,
      before: null,
      after: {
        name_mm: row.name_mm,
        name_en: row.name_en,
        kind: row.kind,
        sort_order: row.sort_order,
      },
    });
    return toPayrollCategory(await this.stored(tx, row.id));
  }

  /** P5.CAT.03 — only the changed members are written; a PATCH that changes nothing writes no audit row. */
  async update(tx: Tx, id: string, body: PayrollCategoryUpdate): Promise<PayrollCategory> {
    zawgyiCheck({ name_mm: body.name_mm, name_en: body.name_en });
    const stored = isUuid(id) ? await this.repository.lockById(tx, id) : null;
    if (stored === null || stored.archived_at !== null)
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (stored.updated_at.getTime() !== new Date(body.expected_updated_at).getTime())
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    const changes = changedMembers(stored, body);
    if (stored.system_code !== null && changes.includes('status'))
      throw new ProblemException(ErrorCode.SYSTEM_ROW, 409);
    if (
      body.name_mm !== undefined &&
      changes.includes('name_mm') &&
      (await this.repository.nameTaken(tx, body.name_mm, id))
    )
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    if (changes.length === 0) {
      this.audit.skip();
      return toPayrollCategory(stored);
    }
    const after = Object.fromEntries(changes.map((member) => [member, body[member]]));
    const row = await this.repository.update(tx, id, after, this.clock.now());
    await this.audit.emit({
      action: PAYROLL_CATEGORY_UPDATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: Object.fromEntries(changes.map((member) => [member, stored[member]])),
      after,
    });
    return toPayrollCategory(row);
  }

  /**
   * P5.CAT.04 — set `archived_at`, keep `status`. A system row: 409 `system_row`; an archived row: 200 as
   * it is, no write, no audit row; unknown: 404.
   */
  async archive(tx: Tx, id: string): Promise<PayrollCategory> {
    const stored = await this.lockedOrNotFound(tx, id);
    if (stored.system_code !== null) throw new ProblemException(ErrorCode.SYSTEM_ROW, 409);
    if (stored.archived_at !== null) {
      this.audit.skip();
      return toPayrollCategory(stored);
    }
    const at = this.clock.now();
    const row = await this.repository.update(tx, id, { archived_at: at }, at);
    await this.emitState(PAYROLL_CATEGORY_ARCHIVE, id, { archived_at: toMmtIso(at) });
    return toPayrollCategory(row);
  }

  /**
   * P5.CAT.05 — clear `archived_at`; `status` and `sort_order` stay. A row that is not archived: 200 as it
   * is, no audit row; a name now held by a non-archived category: 409 `already_exists`.
   */
  async restore(tx: Tx, id: string): Promise<PayrollCategory> {
    const stored = await this.lockedOrNotFound(tx, id);
    if (stored.archived_at === null) {
      this.audit.skip();
      return toPayrollCategory(stored);
    }
    if (await this.repository.nameTaken(tx, stored.name_mm, id))
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    const row = await this.repository.update(tx, id, { archived_at: null }, this.clock.now());
    await this.emitState(PAYROLL_CATEGORY_RESTORE, id, { archived_at: null });
    return toPayrollCategory(row);
  }

  private async lockedOrNotFound(tx: Tx, id: string): Promise<PayrollCategoryRow> {
    const stored = isUuid(id) ? await this.repository.lockById(tx, id) : null;
    if (stored === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return stored;
  }

  private emitState(action: string, id: string, after: Record<string, unknown>): Promise<void> {
    return this.audit.emit({
      action,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: null,
      after,
    });
  }

  private async stored(tx: Tx, id: string): Promise<PayrollCategoryRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`payroll category ${id} vanished inside its own transaction`);
    return row;
  }
}
