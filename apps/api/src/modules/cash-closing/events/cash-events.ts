import {
  type BusinessDate,
  type CashOutAccountingType,
  branchRoom,
  businessDateOf,
} from '@point/shared';

import type { DomainEvent } from '../../../common/events/domain-events.js';
import { type CashOutRow } from '../repositories/cash-outs.repository.js';
import { cashOutState } from '../rules/cash-out-rules.js';

// The pure builders of the cash-out realtime events (add-cash-outs-returns design D13 · API-RT-02 · P7 §11). Ids,
// the date, the type and the state only: no amount, name or note. The caller collects them with `DomainEvents.collect`
// inside its transaction, so a rolled-back write delivers nothing.

type CashOutEventRow = Pick<
  CashOutRow,
  | 'id'
  | 'branch_id'
  | 'business_date'
  | 'accounting_type'
  | 'cancelled_at'
  | 'settled_at'
  | 'converted_expense_at'
>;

export interface CashReturnEventRow {
  readonly id: string;
  readonly cash_out_id: string;
  /** The returning branch. */
  readonly branch_id: string;
  readonly business_date: Date | BusinessDate;
}

const dateOf = (value: Date | BusinessDate): BusinessDate =>
  typeof value === 'string' ? value : businessDateOf(value);

function cashOutPayload(row: CashOutEventRow): Record<string, unknown> {
  const type = row.accounting_type as CashOutAccountingType;
  return {
    cash_out_id: row.id,
    branch_id: row.branch_id,
    business_date: dateOf(row.business_date),
    accounting_type: type,
    state: cashOutState({ ...row, accounting_type: type }),
  };
}

function returnEvent(name: string, ret: CashReturnEventRow, cashOutBranchId: string): DomainEvent {
  const rooms = [...new Set([ret.branch_id, cashOutBranchId])].map(branchRoom);
  return {
    name,
    payload: {
      cash_return_id: ret.id,
      cash_out_id: ret.cash_out_id,
      branch_id: ret.branch_id,
      business_date: dateOf(ret.business_date),
    },
    rooms,
  };
}

export const cashEvents = {
  created: (row: CashOutEventRow): DomainEvent => ({
    name: 'cash_out.created',
    payload: cashOutPayload(row),
    rooms: [branchRoom(row.branch_id)],
  }),
  updated: (row: CashOutEventRow): DomainEvent => ({
    name: 'cash_out.updated',
    payload: cashOutPayload(row),
    rooms: [branchRoom(row.branch_id)],
  }),
  returnCreated: (ret: CashReturnEventRow, cashOutBranchId: string): DomainEvent =>
    returnEvent('cash_return.created', ret, cashOutBranchId),
  returnCancelled: (ret: CashReturnEventRow, cashOutBranchId: string): DomainEvent =>
    returnEvent('cash_return.cancelled', ret, cashOutBranchId),
};
