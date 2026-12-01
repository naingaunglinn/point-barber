import { Injectable } from '@nestjs/common';
import {
  ReceiverType,
  type StockTransfer,
  StockTransferStatus,
  type TransferListItem,
  todayMmt,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Assignments, DisplayNames } from '../../people/index.js';
import {
  type TransferItemRow,
  type TransferListRow,
  type TransferRow,
  TransfersRepository,
} from '../repositories/transfers.repository.js';
import { lineDifference, lineFlag, listFlags, totalsOf } from './transfer-rules.js';

// The two response shapes of a transfer (add-stock-transfers design D8 · OpenAPI `StockTransfer` /
// `TransferListItem`): the detail with its lines, totals, `can_receive` and `actions`, and a list row. Names are
// the caller's language by AD-L10N-03; product names are as stored (the client picks the language).

const iso = (value: Date | null): string | null => (value === null ? null : toMmtIso(value));

@Injectable()
export class TransferDtos {
  constructor(
    private readonly repository: TransfersRepository,
    private readonly names: DisplayNames,
    private readonly assignments: Assignments,
    private readonly clock: Clock,
  ) {}

  /** D2 `transfer.receiver`: the named employee, or an ACTIVE employee of the receiving branch today (BRANCH_STAFF). */
  isReceiver(db: Tx, row: TransferRow, employeeId: string): Promise<boolean> {
    if (row.receiver_type === ReceiverType.EMPLOYEE) {
      return Promise.resolve(row.receiver_employee_id === employeeId);
    }
    return this.assignments.isActiveAndAssigned(db, {
      employee_id: employeeId,
      branch_id: row.to_branch_id,
      date: todayMmt(this.clock.now()),
    });
  }

  /** P6.TRF.04 — read in `db` (the caller's transaction after a write, so the new state shows). */
  async detail(db: Tx, row: TransferRow, caller: Actor, grants: GrantSet): Promise<StockTransfer> {
    const lines = await this.repository.items(db, row.id);
    const locale = await this.names.callerLocale();
    const users = await this.names.ofUsers(
      [row.created_by_user_id, row.sent_by_user_id, row.received_by_user_id].filter(
        (id) => id !== null,
      ),
      locale,
    );
    const employees = await this.names.ofEmployees(
      row.receiver_employee_id === null ? [] : [row.receiver_employee_id],
      locale,
    );
    const user = (id: string | null) =>
      id === null ? null : { user_id: id, display_name: users.get(id) ?? '' };
    const draft = row.status === StockTransferStatus.DRAFT;
    const canReceive =
      row.status === StockTransferStatus.SENT &&
      (grants.covers('transfer.receive', row.to_branch_id) ||
        (await this.isReceiver(db, row, caller.employee_id)));
    const created = user(row.created_by_user_id);
    if (created === null) throw new Error('transfer without a creator');
    return {
      id: row.id,
      status: row.status as StockTransfer['status'],
      from_branch_id: row.from_branch_id,
      to_branch_id: row.to_branch_id,
      receiver_type: row.receiver_type as StockTransfer['receiver_type'],
      receiver_employee:
        row.receiver_employee_id === null
          ? null
          : {
              id: row.receiver_employee_id,
              display_name: employees.get(row.receiver_employee_id) ?? '',
            },
      notes: row.notes,
      items: lines.map(lineDto),
      totals: totalsOf(lines),
      created_by: created,
      created_at: toMmtIso(row.created_at),
      sent_at: iso(row.sent_at),
      sent_by: user(row.sent_by_user_id),
      received_at: iso(row.received_at),
      received_by: user(row.received_by_user_id),
      cancelled_at: iso(row.cancelled_at),
      can_receive: canReceive,
      actions: {
        can_edit: draft && grants.covers('transfer.update', row.from_branch_id),
        can_send: draft && grants.covers('transfer.send', row.from_branch_id),
        can_cancel: draft && grants.covers('transfer.delete', row.from_branch_id),
      },
      updated_at: toMmtIsoMillis(row.updated_at),
    };
  }

  /** P6.TRF.01 / 02 rows. */
  async listItems(rows: readonly TransferListRow[]): Promise<TransferListItem[]> {
    const employees = await this.names.ofEmployees(
      rows.flatMap((row) => (row.receiver_employee_id === null ? [] : [row.receiver_employee_id])),
      await this.names.callerLocale(),
    );
    return rows.map((row) => ({
      id: row.id,
      status: row.status as TransferListItem['status'],
      from_branch_id: row.from_branch_id,
      to_branch_id: row.to_branch_id,
      receiver_type: row.receiver_type as TransferListItem['receiver_type'],
      receiver_employee:
        row.receiver_employee_id === null
          ? null
          : {
              id: row.receiver_employee_id,
              display_name: employees.get(row.receiver_employee_id) ?? '',
            },
      line_count: row.line_count,
      quantity_sent: row.qty_sent,
      quantity_received: row.qty_received,
      flags: listFlags(row),
      created_at: toMmtIso(row.created_at),
      sent_at: iso(row.sent_at),
      received_at: iso(row.received_at),
    }));
  }
}

function lineDto(line: TransferItemRow): StockTransfer['items'][number] {
  const product = line.products;
  return {
    id: line.id,
    product: {
      id: product.id,
      name_mm: product.name_mm,
      name_en: product.name_en,
      sku: product.sku,
      is_sellable: product.is_sellable,
      category_id: product.category_id,
    },
    quantity_sent: line.quantity_sent,
    quantity_received: line.quantity_received,
    difference: lineDifference(line),
    difference_reason: line.difference_reason,
    flag: lineFlag(line),
  };
}
