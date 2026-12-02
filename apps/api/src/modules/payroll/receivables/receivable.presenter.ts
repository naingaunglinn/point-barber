import { Injectable } from '@nestjs/common';
import { type Receivable, moneyToWire, toMmtIsoMillis } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { DisplayNames } from '../../people/index.js';
import { ReceivableReads } from './receivable-reads.js';
import {
  ReceivablesRepository,
  type ReceivableRow,
  type RepaymentRow,
} from './receivables.repository.js';

// A stored receivable as the `Receivable` of OpenAPI Part 5 (design D1 · D3): the names through
// `DisplayNames` in the caller's language, the money as JSON integers, the balance from the one
// definition (`ReceivableReads`), and `repayments` with their `source`. A page of receivables costs
// a fixed number of statements — the two sums, the repayments and the names — never one per row.

const instant = (value: Date): string => toMmtIsoMillis(value);

@Injectable()
export class ReceivablePresenter {
  constructor(
    private readonly repository: ReceivablesRepository,
    private readonly reads: ReceivableReads,
    private readonly names: DisplayNames,
    private readonly prisma: PrismaService,
  ) {}

  async present(rows: readonly ReceivableRow[]): Promise<Receivable[]> {
    if (rows.length === 0) return [];
    const db = TransactionScope.current()?.tx ?? this.prisma;
    const ids = rows.map((row) => row.id);
    const sums = await this.repository.sums(db, ids);
    const repayments = await this.repository.repaymentsOf(db, ids);
    const locale = await this.names.callerLocale();
    const employees = await this.names.ofEmployees(
      rows.map((row) => row.employee_id),
      locale,
    );
    const users = await this.names.ofUsers(
      [
        ...rows.map((row) => row.issued_by_user_id),
        ...repayments.flatMap((row) =>
          row.received_by_user_id === null ? [] : [row.received_by_user_id],
        ),
      ],
      locale,
    );
    const userRef = (userId: string) => ({
      user_id: userId,
      display_name: users.get(userId) ?? '',
    });
    return rows.map((row): Receivable => {
      const sum = sums.get(row.id);
      if (sum === undefined)
        throw new Error('ReceivablesRepository.sums returned no row for an id');
      const balance = this.reads.balanceOf(row.id, row.principal_amount, row.status, sum);
      return {
        id: row.id,
        employee: { id: row.employee_id, display_name: employees.get(row.employee_id) ?? '' },
        kind: row.kind as Receivable['kind'],
        principal_amount: moneyToWire(row.principal_amount),
        installment_amount:
          row.installment_amount === null ? null : moneyToWire(row.installment_amount),
        repayment_start_date: row.repayment_start_date,
        issued_at: instant(row.issued_at),
        issued_by: userRef(row.issued_by_user_id),
        cash_out_id: row.cash_out_id,
        reason: row.reason,
        status: row.status as Receivable['status'],
        settled_at: row.settled_at === null ? null : instant(row.settled_at),
        repaid_amount: moneyToWire(balance.repaid_amount),
        pending_deduction_amount: moneyToWire(balance.pending_deduction_amount),
        balance_amount: moneyToWire(balance.balance_amount),
        repayments: repayments
          .filter((repayment) => repayment.employee_receivable_id === row.id)
          .map((repayment) => repaymentOf(repayment, userRef)),
        updated_at: instant(row.updated_at),
      };
    });
  }
}

function repaymentOf(
  row: RepaymentRow,
  userRef: (userId: string) => { user_id: string; display_name: string },
): Receivable['repayments'][number] {
  const payroll = row.run_id !== null;
  return {
    id: row.id,
    amount: moneyToWire(row.amount),
    source: payroll ? 'payroll' : 'cash',
    run_id: row.run_id,
    period_start: row.period_start,
    received_at: row.received_at === null ? null : instant(row.received_at),
    received_by: row.received_by_user_id === null ? null : userRef(row.received_by_user_id),
    note: row.note,
    created_at: instant(row.created_at),
  };
}
