import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Locale,
  type Mmk,
  type VisitListItem,
  type VisitListPage,
  type VisitListQuery,
  businessDateOf,
  moneyToWire,
  normalizeDigits,
  parseCustomerQuery,
  todayMmt,
  toMmtIso,
} from '@point/shared';
import { z } from 'zod';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { DisplayNames } from '../../people/index.js';
import {
  type VisitListFilter,
  type VisitListPosition,
  type VisitListRow,
  VisitsRepository,
} from '../repositories/visits.repository.js';

// P4.VIS.01 — the visits list (add-visit-manager-override design D2 / D3): the business dates asked for
// (today by default), the filters, the search, a keyset cursor, `limit + 1` rows and the total. A
// read only; who may call it and the branches it covers are decided by the access guard (`@CanView`).

const TIMESTAMP_TEXT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The opaque cursor (API-DATA-08): the last row of the page — `started_at` as PostgreSQL prints it, so
// microseconds survive, and its id — as base64url JSON. It names a position, never a row.
const cursorSchema = z.strictObject({
  s: z.string().regex(TIMESTAMP_TEXT),
  i: z.string().regex(UUID_TEXT),
});

export function encodeVisitCursor(row: Pick<VisitListRow, 'started_key' | 'id'>): string {
  return Buffer.from(JSON.stringify({ s: row.started_key, i: row.id }), 'utf8').toString(
    'base64url',
  );
}

export function decodeVisitCursor(cursor: string): VisitListPosition {
  const invalid = new ProblemException(ErrorCode.VALIDATION, 400, {
    errors: [{ field: 'cursor', code: 'invalid_type' }],
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid;
  }
  const result = cursorSchema.safeParse(parsed);
  if (!result.success) throw invalid;
  return { started_key: result.data.s, id: result.data.i };
}

@Injectable()
export class VisitList {
  constructor(
    private readonly visits: VisitsRepository,
    private readonly names: DisplayNames,
    private readonly clock: Clock,
  ) {}

  async page(
    db: Tx,
    scope: ReadScope,
    query: VisitListQuery,
    locale?: Locale,
  ): Promise<VisitListPage> {
    const today = todayMmt(this.clock.now());
    const from = query.from ?? today;
    const to = query.to ?? today;
    if (from > to) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'to', code: 'invalid_value' }],
      });
    }
    const after = query.cursor === undefined ? undefined : decodeVisitCursor(query.cursor);
    const filter = filterOf(scope, from, to, query);
    const descending = query.sort === '-started_at';

    const [rows, total] = await Promise.all([
      this.visits.listPage(db, filter, descending, after, query.limit + 1),
      this.visits.count(db, filter),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const language = locale ?? (await this.names.callerLocale());
    const [performers, starters] = await Promise.all([
      this.names.ofEmployees(
        page.map((row) => row.performed_by_employee_id),
        language,
      ),
      this.names.ofUsers(
        page.map((row) => row.started_by_user_id),
        language,
      ),
    ]);
    return {
      items: page.map((row) => itemOf(row, performers, starters)),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeVisitCursor(last) : null,
      total,
    };
  }
}

function filterOf(
  scope: ReadScope,
  from: string,
  to: string,
  query: VisitListQuery,
): VisitListFilter {
  const text = normalizeDigits(query.q ?? '').trim();
  const parsed = parseCustomerQuery(query.q);
  return {
    scope,
    from,
    to,
    branch_id: query.branch_id,
    performed_by_employee_id: query.performed_by_employee_id,
    status: query.status,
    is_late_entry: query.is_late_entry,
    proxy: query.proxy,
    location_type: query.location_type,
    booking_id: query.booking_id,
    awaiting_payment: query.awaiting_payment,
    search: parsed === null ? undefined : { text, query: parsed },
  };
}

function itemOf(
  row: VisitListRow,
  performers: ReadonlyMap<string, string>,
  starters: ReadonlyMap<string, string>,
): VisitListItem {
  const instant = (date: Date | null): string | null => (date === null ? null : toMmtIso(date));
  return {
    id: row.id,
    branch_id: row.branch_id,
    business_date: businessDateOf(row.business_date),
    status: row.status as VisitListItem['status'],
    performed_by: {
      id: row.performed_by_employee_id,
      display_name: performers.get(row.performed_by_employee_id) ?? '',
    },
    started_by: {
      user_id: row.started_by_user_id,
      display_name: starters.get(row.started_by_user_id) ?? '',
    },
    booking_id: row.booking_id,
    customer_name: row.customer_name,
    services_label_mm: row.services_label_mm,
    services_label_en: row.services_label_en,
    started_at: toMmtIso(row.started_at),
    completed_at: instant(row.completed_at),
    finished_at: instant(row.finished_at),
    sale_id: row.sale_id,
    sale_status: row.sale_status as VisitListItem['sale_status'],
    total_amount: moneyToWire(row.total_amount as Mmk),
    receipt_number: row.receipt_number,
    is_late_entry: row.is_late_entry,
    proxy_reason: row.proxy_reason as VisitListItem['proxy_reason'],
    location_type: row.location_type as VisitListItem['location_type'],
  };
}
