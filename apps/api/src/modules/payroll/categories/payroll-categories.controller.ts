import { Controller, Get, Header, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ErrorCode,
  type PayrollCategory,
  type PayrollCategoryCreate,
  type PayrollCategoryListQuery,
  type PayrollCategoryUpdate,
  payrollCategoryCreateSchema,
  payrollCategoryListQuerySchema,
  payrollCategoryUpdateSchema,
} from '@point/shared';

import { decide } from '../../../common/access/decide.js';
import { Can, Staff } from '../../../common/access/declarations.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import {
  PAYROLL_CATEGORY_ARCHIVE,
  PAYROLL_CATEGORY_CREATE,
  PAYROLL_CATEGORY_RESTORE,
  PAYROLL_CATEGORY_UPDATE,
  PayrollCategories,
} from './payroll-categories.js';

// P5.CAT.01 – 05 (API Part 5 §6 · add-salaries-pay-tab design D2): one access declaration each
// (API-PERM-02 · CG-API-02). Pay data is private (P5-RULE-01): a branch-scope grant is 403
// `company_scope_required`. Order of checks: guard (403) → Zod (400) → business rules.
@Controller('v1/payroll-categories')
export class PayrollCategoriesController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly categories: PayrollCategories,
  ) {}

  /**
   * P5.CAT.01 — `payroll_category.view⁺` or `payroll.view⁺`, private. Two modules open this one read, and
   * CG-API-02 allows one decorator, so the route is `@Staff()` and the guard's own `decide()` runs here for
   * the category module first, then the payroll module (the pattern of add-service-catalogue D2). A
   * `company_scope_required` from either is the answer; otherwise the 403 names `payroll_category.view`.
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  @Staff()
  async list(
    @ZQuery(payrollCategoryListQuerySchema) query: PayrollCategoryListQuery,
  ): Promise<{ items: PayrollCategory[] }> {
    const grants = callerGrants();
    const decisions = (['payroll_category', 'payroll'] as const).map((module) =>
      decide({ kind: 'canView', module, level: 'private' }, grants, { kind: 'none' }, 'GET'),
    );
    if (!decisions.some((decision) => decision.allow)) {
      const refusal =
        decisions.find((d) => !d.allow && d.code === ErrorCode.COMPANY_SCOPE_REQUIRED) ??
        decisions[0];
      if (refusal === undefined || refusal.allow) throw new Error('payroll categories: no refusal');
      throw new ProblemException(refusal.code, refusal.status, {
        ...(refusal.required === undefined ? {} : { context: { required: refusal.required } }),
      });
    }
    return { items: await this.runner.run((tx) => this.categories.list(tx, query)) };
  }

  /** P5.CAT.02 — `payroll_category.create`; 201. */
  @Post()
  @Header('Cache-Control', 'no-store')
  @Can('payroll_category.create', { level: 'private' })
  @Audited({ actions: [PAYROLL_CATEGORY_CREATE] })
  create(
    @ZBody(payrollCategoryCreateSchema) body: PayrollCategoryCreate,
  ): Promise<PayrollCategory> {
    return this.runner.run((tx) => this.categories.create(tx, body));
  }

  /** P5.CAT.03 — `payroll_category.update`; `expected_updated_at` is required (API-IDEM-04). */
  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  @Can('payroll_category.update', { level: 'private' })
  @Audited({ actions: [PAYROLL_CATEGORY_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(payrollCategoryUpdateSchema) body: PayrollCategoryUpdate,
  ): Promise<PayrollCategory> {
    return this.runner.run((tx) => this.categories.update(tx, id, body));
  }

  /** P5.CAT.04 — `payroll_category.delete`; 200, not 201. */
  @Post(':id/archive')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('payroll_category.delete', { level: 'private' })
  @Audited({ actions: [PAYROLL_CATEGORY_ARCHIVE] })
  archive(@Param('id') id: string): Promise<PayrollCategory> {
    return this.runner.run((tx) => this.categories.archive(tx, id));
  }

  /** P5.CAT.05 — `payroll_category.delete`; 200. */
  @Post(':id/restore')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Can('payroll_category.delete', { level: 'private' })
  @Audited({ actions: [PAYROLL_CATEGORY_RESTORE] })
  restore(@Param('id') id: string): Promise<PayrollCategory> {
    return this.runner.run((tx) => this.categories.restore(tx, id));
  }
}

/** The caller's grants, which the access guard built for this route's declaration (design D2). */
function callerGrants(): GrantSet {
  const grants = RequestContext.current()?.grants;
  if (grants === undefined)
    throw new Error('payroll categories: the access guard built no grant set');
  return grants;
}
