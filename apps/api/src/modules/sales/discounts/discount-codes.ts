import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  type DiscountCode,
  type DiscountCodeCreateBody,
  type DiscountCodeListQuery,
  DiscountScope,
  ErrorCode,
  type FieldError,
  isZawgyi,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { BranchCodes, CurrentCompany, DisplayNames } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  type DiscountCodeRow,
  DiscountCodesRepository,
} from '../repositories/discount-codes.repository.js';
import { auditMembers, toDiscountCode } from './discount-code-mapper.js';

// The discount-code master, P4.DSC.01 – 07 (add-discount-codes design D1 / D3 / D6 / D8 / D10). One
// TransactionRunner.run per write (READ COMMITTED); the code row is the only lock a write takes, and every
// check runs after it (CG-DB-06). Each committed write leaves one audit row with branch_id NULL — a company
// master (P4-RULE-21 · API-AUD-01); a refusal, a no-change edit and a repeat leave none.

export const DISCOUNT_CODE_CREATE = 'discount_code.create';

const ENTITY = 'discount_codes';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const invalid = (errors: FieldError[]) =>
  new ProblemException(ErrorCode.VALIDATION, 400, { errors });

/** 400 zawgyi_text with one `errors[]` item per name typed in Zawgyi (API-SHAPE-05). */
function assertNoZawgyi(members: { name_mm?: string; name_en?: string | null }): void {
  const errors = (['name_mm', 'name_en'] as const).flatMap((member) => {
    const value = members[member];
    return typeof value === 'string' && isZawgyi(value)
      ? [{ field: member, code: ErrorCode.ZAWGYI_TEXT }]
      : [];
  });
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

/** `expected_updated_at` equals the stored `updated_at` to the millisecond (API-IDEM-04). */
const sameMillisecond = (stored: Date, expected: string): boolean =>
  stored.getTime() === new Date(expected).getTime();

@Injectable()
export class DiscountCodes {
  constructor(
    private readonly repository: DiscountCodesRepository,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
    private readonly company: CurrentCompany,
    private readonly branches: BranchCodes,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
  ) {}

  /** P4.DSC.01 — the page by `(code, id)`; `used_count`, `branch_ids` and `created_by` by one read each. */
  async list(query: DiscountCodeListQuery): Promise<CursorPage<DiscountCode>> {
    const rows = await this.repository.list(await this.company.id(), {
      statuses: query.status,
      includeArchived: query.include_archived,
      ...(query.is_public === undefined ? {} : { isPublic: query.is_public }),
      ...(query.branch_id === undefined ? {} : { branchId: query.branch_id }),
      ...(query.q === undefined ? {} : { q: query.q }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.views(page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  /** P4.DSC.04 — archived and INACTIVE codes are readable. */
  async read(id: string): Promise<DiscountCode> {
    const row = isUuid(id) ? await this.repository.byId(await this.company.id(), id) : null;
    if (row === null) throw notFound();
    const [view] = await this.views([row]);
    if (view === undefined) throw notFound();
    return view;
  }

  /** P4.DSC.03 — stored uppercase, unique including archived codes (the unique index decides). */
  create(body: DiscountCodeCreateBody): Promise<DiscountCode> {
    return this.runner.run(async (tx) => {
      assertNoZawgyi(body);
      const branchIds = body.branch_ids ?? [];
      if (body.scope_type === DiscountScope.BRANCHES && branchIds.length === 0) {
        throw new ProblemException(ErrorCode.BRANCHES_REQUIRED, 422);
      }
      await this.assertBranches(tx, branchIds);
      const now = this.clock.now();
      const userId = RequestContext.current()?.user_id;
      if (userId === undefined) throw new Error('discount codes: a write has no signed-in user');
      const row = await this.repository.insert(tx, {
        id: uuidV7(now.getTime()),
        company_id: await this.company.id(tx),
        created_by_user_id: userId,
        at: now,
        code: body.code.toUpperCase(),
        name_mm: body.name_mm,
        name_en: body.name_en ?? null,
        discount_type: body.discount_type,
        discount_percent: body.discount_percent ?? null,
        discount_amount: body.discount_amount ?? null,
        is_public: body.is_public,
        once_per_customer: body.once_per_customer,
        max_uses: body.max_uses ?? null,
        scope_type: body.scope_type,
        valid_from: body.valid_from ?? null,
        valid_to: body.valid_to ?? null,
        status: body.status,
      });
      await this.repository.replaceBranches(
        tx,
        row.id,
        branchIds,
        () => uuidV7(now.getTime()),
        now,
      );
      await this.audit.emit({
        action: DISCOUNT_CODE_CREATE,
        entity_type: ENTITY,
        entity_id: row.id,
        branch_id: null,
        before: null,
        after: auditMembers(row, branchIds),
      });
      return this.one(row);
    });
  }

  private async assertBranches(tx: Tx, ids: readonly string[]): Promise<void> {
    if (!(await this.branches.allExist(tx, ids))) {
      throw invalid([{ field: 'branch_ids', code: 'invalid_value' }]);
    }
  }

  private async one(row: DiscountCodeRow): Promise<DiscountCode> {
    const [view] = await this.views([row]);
    if (view === undefined) throw new Error('discount codes: no view of a stored row');
    return view;
  }

  /** The DTOs of `rows`: the grouped count, the branch sets and the creators' names, one read each. */
  private async views(rows: readonly DiscountCodeRow[]): Promise<DiscountCode[]> {
    const ids = rows.map((row) => row.id);
    const [used, branchIds, names] = await Promise.all([
      this.repository.usedCounts(ids),
      this.repository.branchIdsOf(ids),
      this.names.ofUsers(
        rows.map((row) => row.created_by_user_id),
        await this.names.callerLocale(),
      ),
    ]);
    return rows.map((row) =>
      toDiscountCode(row, {
        used: used.get(row.id) ?? 0,
        branchIds: branchIds.get(row.id) ?? [],
        createdBy: names.get(row.created_by_user_id) ?? '',
      }),
    );
  }
}
