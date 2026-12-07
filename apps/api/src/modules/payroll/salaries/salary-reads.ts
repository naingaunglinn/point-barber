import { Injectable } from '@nestjs/common';
import { type BusinessDate, type Mmk, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { assertWithinCeiling } from '../../../common/limits.js';
import { SalariesRepository, type SalaryRecord } from '../repositories/salaries.repository.js';

// SalaryReads — what payroll reads (add-salaries-pay-tab design D11 · P5-RULE-04 · API-IDEM-06). No lock, no
// refusal: the caller (Calculate) holds its own locks. Never an archived row. At most READ_ROW_CEILING ids
// and READ_ROW_CEILING + 1 rows asked; more fails loudly (CG-PERF-02). The amount stays bigint `Mmk`.

/** A salary row as payroll reads it; `updated_at` joins the inputs fingerprint (design D11). */
export interface SalaryReadRow {
  readonly id: string;
  readonly employee_id: string;
  readonly basic_salary_amount: Mmk;
  readonly effective_from: BusinessDate;
  readonly effective_to: BusinessDate | null;
  readonly updated_at: Date;
}

const toRead = (row: SalaryRecord): SalaryReadRow => ({
  id: row.id,
  employee_id: row.employee_id,
  basic_salary_amount: row.basic_salary_amount as Mmk,
  effective_from: businessDateOf(row.effective_from),
  effective_to: row.effective_to === null ? null : businessDateOf(row.effective_to),
  updated_at: row.updated_at,
});

@Injectable()
export class SalaryReads {
  constructor(private readonly repository: SalariesRepository) {}

  /** Per employee, the row effective on `date`, or null; every asked id has an entry. */
  async effectiveOn(
    db: Tx,
    input: { readonly employee_ids: readonly string[]; readonly date: BusinessDate },
  ): Promise<Map<string, SalaryReadRow | null>> {
    const found = new Map<string, SalaryReadRow | null>(input.employee_ids.map((id) => [id, null]));
    for (const row of await this.overlapping(db, {
      employee_ids: input.employee_ids,
      from: input.date,
      to: input.date,
    })) {
      found.set(row.employee_id, row);
    }
    return found;
  }

  /** The rows that overlap `from` … `to` (inclusive), ordered by employee, then `effective_from`. */
  async overlapping(
    db: Tx,
    input: {
      readonly employee_ids: readonly string[];
      readonly from: BusinessDate;
      readonly to: BusinessDate;
    },
  ): Promise<SalaryReadRow[]> {
    const ids = assertWithinCeiling([...new Set(input.employee_ids)], 'salaryReads.employee_ids');
    if (ids.length === 0) return [];
    const rows = await this.repository.overlapping(db, ids, { from: input.from, to: input.to });
    return rows.map(toRead);
  }
}
