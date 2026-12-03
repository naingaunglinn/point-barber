import { ExpenseCategorySystemCode } from '@point/shared';
import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { ExpenseCategoriesRepository } from '../repositories/expense-categories.repository.js';
import { IncomeCategoriesRepository } from '../repositories/income-categories.repository.js';
import {
  EXPENSE_STARTERS,
  type ExpenseStarterKey,
  INCOME_STARTERS,
  planStarterCategories,
} from './category-presets.js';

/** The category ids the eleven starter reasons point at, by key; `TRANSPORT` is the `system_code` 3 row. */
export type StarterCategoryIds = Readonly<Record<ExpenseStarterKey | 'TRANSPORT', string>>;

/**
 * The starter categories of the cash-out reasons step (design D3 step 2): `cash-closing` calls it, in the
 * transaction of that step, so `finance` writes its own tables and the direction stays cash-closing →
 * finance (D1). Both plans are made before the first insert, so a refused same-name row leaves nothing
 * half written (proposal reading 21).
 */
@Injectable()
export class StarterCategories {
  constructor(
    private readonly expense: ExpenseCategoriesRepository,
    private readonly income: IncomeCategoriesRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  async ensure(tx: Tx): Promise<StarterCategoryIds> {
    const companyId = await this.company.id(tx);
    const expensePlan = planStarterCategories(
      EXPENSE_STARTERS,
      await this.expense.byNames(
        tx,
        companyId,
        EXPENSE_STARTERS.map((starter) => starter.name_mm),
      ),
      await this.expense.highestSortOrder(tx, companyId),
    );
    const incomePlan = planStarterCategories(
      INCOME_STARTERS,
      await this.income.byName(
        tx,
        companyId,
        INCOME_STARTERS.map((starter) => starter.name_mm),
      ),
      await this.income.highestSortOrder(tx, companyId),
    );
    const now = this.clock.now();
    const ids: Partial<Record<ExpenseStarterKey, string>> = { ...expensePlan.reused };
    for (const { key, ...preset } of expensePlan.inserts) {
      const id = uuidV7(now.getTime());
      await this.expense.insert(
        tx,
        { id, company_id: companyId, system_code: null, ...preset },
        now,
      );
      this.emit(id, 'expense_categories', preset);
      ids[key] = id;
    }
    for (const { key: _key, ...preset } of incomePlan.inserts) {
      const id = uuidV7(now.getTime());
      await this.income.insert(tx, { id, company_id: companyId, ...preset }, now);
      this.emit(id, 'income_categories', preset);
    }
    const transport = await this.expense.idBySystemCode(
      tx,
      companyId,
      ExpenseCategorySystemCode.HOME_SERVICE_TRANSPORT,
    );
    if (transport === null)
      throw new Error('finance seed: no system_code 3 category — the system step adds it');
    return {
      STAFF_MEALS: required(ids, 'STAFF_MEALS'),
      ELECTRICITY: required(ids, 'ELECTRICITY'),
      SUPPLIES_SERVICES: required(ids, 'SUPPLIES_SERVICES'),
      UNRETURNED_WITHDRAWALS: required(ids, 'UNRETURNED_WITHDRAWALS'),
      TRANSPORT: transport,
    };
  }

  private emit(id: string, entityType: string, after: object): void {
    this.audit.emitSystem({
      action: 'finance_category.create',
      entity_type: entityType,
      entity_id: id,
      after: { ...after },
    });
  }
}

function required(ids: Partial<Record<ExpenseStarterKey, string>>, key: ExpenseStarterKey): string {
  const id = ids[key];
  if (id === undefined) throw new Error(`finance seed: no id for starter ${key}`);
  return id;
}
