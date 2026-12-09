import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  type CustomerDto,
  type CustomerListItemDto,
  type CustomerArchiveBody,
  type CustomerCreateBody,
  type CustomerListQuery,
  type CustomerLookupDto,
  type CustomerQuery,
  type CustomerSearchHit,
  type CustomerStatusBody,
  CustomerStatus,
  type CustomerTimelineQuery,
  type CustomerUpdateBody,
  type E164,
  ErrorCode,
  type FieldError,
  type Mmk,
  type SaleStatus,
  type VisitStatus,
  archiveNoteOf,
  isZawgyi,
  maskPhone,
  normalizeCustomerMembers,
  normalizeDigits,
  normalizePhone,
  parseCustomerQuery,
  type TimelineEntryDto,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { isCustomerPhoneTaken } from '../../../common/database/errors.js';
import {
  type SqlPiece,
  TransactionRunner,
  type Tx,
} from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { CustomerBookingsRepository } from '../repositories/customer-bookings.repository.js';
import {
  type CustomerListRow,
  type CustomerRow,
  CustomersRepository,
} from '../repositories/customers.repository.js';
import { decodeListCursor, decodeTimelineCursor, encodeListCursor } from './customer-cursors.js';
import {
  type ChangedMember,
  type StoredCustomer,
  changedMembers,
  sameMillisecond,
} from './changed-members.js';
import { CustomerStats } from './customer-stats.js';
import { CustomerTimeline } from './customer-timeline.js';
import type { RecentVisit } from './preferred-barber.js';

// One customer identity function (P3-RULE-01 · D-CUS-02 / 03 · add-walkin-visit-checkout design D1):
// the only way a FINISH (and later a booking) finds its customer. `INSERT … ON CONFLICT DO NOTHING` +
// `SELECT … FOR UPDATE`, so two first-time sales for one phone never create two rows. The stored name
// is never overwritten; INACTIVE → ACTIVE, archived → restored, each with a warning and an audit row.
// No permission code is needed (D-CUS-03 "auto").

/** The audit actions of the customer identity function; an endpoint that calls it lists them in @Audited. */
export const CUSTOMER_CREATE = 'customer.create';
export const CUSTOMER_RESTORE = 'customer.restore';
export const CUSTOMER_REACTIVATE = 'customer.reactivate';
export const CUSTOMER_UPDATE = 'customer.update';
export const CUSTOMER_DEACTIVATE = 'customer.deactivate';
export const CUSTOMER_ARCHIVE = 'customer.archive';

export interface CustomerRef {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly phone_normalized: string;
  readonly status: number;
}

export interface MatchResult {
  readonly customer: CustomerRef;
  readonly warnings: readonly { readonly code: 'customer_restored' | 'customer_reactivated' }[];
}

/** A customer's figures in a read scope (P3-RULE-03 · add-customer-management design D6). */
export interface CustomerTotals {
  /** FINISHED sales of the customer that have a visit. */
  readonly visit_count: number;
  /** Σ total of the FINISHED sales (with or without a visit) − Σ their kind-1 refunds. */
  readonly total_spent_amount: Mmk;
  readonly last_visit_at: Date | null;
}

/**
 * The customer's Part 4 history in a read scope — `last_visit_at` of P3.CUS.02, and the list, the
 * statistics and the timeline of add-customer-management (design D1 / D3 / D6). Declared here,
 * implemented by `sales`, which owns the finished sales (walk-in design D1).
 */
export interface CustomerActivity {
  lastVisitAt(db: Tx, customerId: string, branchIds: ReadScope): Promise<Date | null>;
  /** `customer_id, last_visit_at, visit_count` per customer — the list joins and sorts on it (D3). */
  visitAggregate(scope: ReadScope): SqlPiece;
  totals(db: Tx, customerId: string, scope: ReadScope): Promise<CustomerTotals>;
  /** The last `window` FINISHED visits, newest first, with their performers (D6). */
  recentVisits(
    db: Tx,
    customerId: string,
    scope: ReadScope,
    window: number,
  ): Promise<readonly RecentVisit[]>;
  /**
   * The visits of the customer's sales and the FINISHED visit-less sales strictly older than `before`
   * (`(at, id)`), newest first, at most `take` — cut in SQL (design D10 · R6 · CG-PERF-02).
   */
  timelineEntries(
    db: Tx,
    customerId: string,
    scope: ReadScope,
    before: { readonly at: Date; readonly id: string } | null,
    take: number,
  ): Promise<readonly ActivityEntry[]>;
}

/** A timeline entry of `sales`: a visit at `started_at`, a visit-less FINISHED sale at `finished_at`. */
export type ActivityEntry =
  | {
      readonly type: 'visit';
      readonly id: string;
      readonly at: Date;
      readonly branch_id: string;
      readonly status: VisitStatus;
      readonly employee_id: string;
      /** Set only once the sale is FINISHED. */
      readonly receipt_number: string | null;
      readonly total_amount: Mmk | null;
    }
  | {
      readonly type: 'sale';
      readonly id: string;
      readonly at: Date;
      readonly branch_id: string;
      readonly status: SaleStatus;
      readonly receipt_number: string;
      readonly total_amount: Mmk;
    };

const notFound = (): ProblemException => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** The members checked for Zawgyi after the schema passed (API-SHAPE-05 · design D4). */
const ZAWGYI_MEMBERS = ['name', 'notes'] as const;

/** Every member with Zawgyi text, one `errors[]` item each (`code` zawgyi_text); none → no throw. */
function assertNoZawgyi(members: { readonly name?: string; readonly notes?: string | null }): void {
  const errors: FieldError[] = [];
  for (const member of ZAWGYI_MEMBERS) {
    const value = members[member];
    if (typeof value === 'string' && isZawgyi(value)) {
      errors.push({ field: member, code: ErrorCode.ZAWGYI_TEXT });
    }
  }
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

/** The `before_data` / `after_data` of an update: the changed members, `phone` always with its E.164 form. */
function auditMembers(
  changes: readonly ChangedMember[],
  stored: StoredCustomer,
  side: 'before' | 'after',
): Record<string, string | null> {
  const members: Record<string, string | null> = {};
  for (const change of changes) members[change.member] = change[side];
  if ('phone' in members && !('phone_normalized' in members)) {
    members.phone_normalized = stored.phone_normalized;
  }
  return members;
}

/** 409 `already_exists` with the holder of the phone: its id, status and archive flag, never its name. */
const phoneTaken = (holder: {
  readonly id: string;
  readonly status: number;
  readonly archived_at: Date | null;
}): ProblemException =>
  new ProblemException(ErrorCode.ALREADY_EXISTS, 409, {
    context: {
      customer_id: holder.id,
      status: holder.status,
      archived: holder.archived_at !== null,
    },
  });

/** `CustomerListItem` — the counts are the caller's read scope's (P3.CUS.01 · P3-RULE-03). */
const toListItem = (row: CustomerListRow): CustomerListItemDto => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  phone_normalized: row.phone_normalized,
  status: row.status,
  archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
  last_visit_at: row.last_visit_at === null ? null : toMmtIso(row.last_visit_at),
  visit_count: row.visit_count,
});

const ref = (row: CustomerRow): CustomerRef => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  phone_normalized: row.phone_normalized,
  status: row.status,
});

@Injectable()
export class Customers {
  private activity: CustomerActivity | undefined;

  constructor(
    private readonly repository: CustomersRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly stats: CustomerStats,
    private readonly timelines: CustomerTimeline,
    private readonly runner: TransactionRunner,
    private readonly bookings: CustomerBookingsRepository,
  ) {}

  /** Called once by the sales module at start-up; booking never imports sales. */
  useActivity(activity: CustomerActivity): void {
    this.activity = activity;
  }

  async matchOrCreate(
    tx: Tx,
    input: {
      readonly phone: string;
      readonly name?: string | null;
      /** Null for a website booking: the customer is found or created as `system` (P3-RULE-01). */
      readonly actor_user_id: string | null;
    },
  ): Promise<MatchResult> {
    const normalized = normalizePhone(input.phone);
    if (normalized === 'phone_invalid') throw new ProblemException(ErrorCode.PHONE_INVALID, 400);
    const companyId = await this.company.id(tx);
    const now = this.clock.now();
    const name = input.name?.trim() ?? '';
    const id = uuidV7(now.getTime());
    const created =
      name !== '' &&
      (await this.repository.insertIfNew(tx, {
        id,
        company_id: companyId,
        name,
        // Stored as typed, but with Western digits (AD-FMT-10): `၀၉ ၇၇၁၂ ၃၄၅၆` → `09 7712 3456`.
        phone: normalizeDigits(input.phone).trim(),
        phone_normalized: normalized,
        at: now,
      }));
    const row = await this.repository.lockByPhone(tx, companyId, normalized);
    if (row === null) {
      // An unknown phone needs the typed name (customers.name NOT NULL — Part 4 §10.6 #11).
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'customer.name', code: 'invalid_type', params: { expected: 'string' } }],
      });
    }
    if (created) {
      await this.audit.emit({
        action: CUSTOMER_CREATE,
        entity_type: 'customers',
        entity_id: row.id,
        after: { name: row.name, phone_normalized: row.phone_normalized },
        actor_user_id: input.actor_user_id,
      });
      return { customer: ref(row), warnings: [] };
    }
    if (row.archived_at !== null) {
      await this.repository.reactivate(tx, row.id, now);
      await this.audit.emit({
        action: CUSTOMER_RESTORE,
        entity_type: 'customers',
        entity_id: row.id,
        before: { status: row.status, archived: true },
        after: { status: CustomerStatus.ACTIVE, archived: false },
        actor_user_id: input.actor_user_id,
      });
      return {
        customer: { ...ref(row), status: CustomerStatus.ACTIVE },
        warnings: [{ code: 'customer_restored' }],
      };
    }
    if (row.status !== CustomerStatus.ACTIVE) {
      await this.repository.reactivate(tx, row.id, now);
      await this.audit.emit({
        action: CUSTOMER_REACTIVATE,
        entity_type: 'customers',
        entity_id: row.id,
        before: { status: row.status },
        after: { status: CustomerStatus.ACTIVE },
        actor_user_id: input.actor_user_id,
      });
      return {
        customer: { ...ref(row), status: CustomerStatus.ACTIVE },
        warnings: [{ code: 'customer_reactivated' }],
      };
    }
    return { customer: ref(row), warnings: [] };
  }

  /** `{ id, name, phone }` of customers (the Sale DTO's `customer`), keyed by id. */
  async summaries(
    db: Tx,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, { id: string; name: string; phone: string }>> {
    const rows = await this.repository.summaries(db, [...new Set(ids)]);
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** The customer as a receipt prints them (AD-RCPT-01 item 4): the name and the masked phone only. */
  async forReceipt(
    db: Tx,
    id: string,
  ): Promise<{ name: string; phone_masked: string | null } | null> {
    const row = await this.repository.nameAndPhone(db, id);
    return row === null
      ? null
      : { name: row.name, phone_masked: maskPhone(row.phone_normalized as E164) };
  }

  /**
   * P3.CUS.02 — an exact match of the normalised phone, inactive customers included; an archived one
   * is `{ customer: null, archived: true }`. `last_visit_at` counts only branches in the read scope.
   */
  async lookup(
    db: Tx,
    phone: string,
    scope: ReadScope,
  ): Promise<{ customer: CustomerLookupDto | null; archived?: true }> {
    const normalized = normalizePhone(phone);
    if (normalized === 'phone_invalid') throw new ProblemException(ErrorCode.PHONE_INVALID, 400);
    const row = await this.repository.findByPhone(db, await this.company.id(db), normalized);
    if (row === null) return { customer: null };
    if (row.archived_at !== null) return { customer: null, archived: true };
    const lastVisit = await this.port().lastVisitAt(db, row.id, scope);
    // P3-RULE-03 · add-staff-booking task 5.1: the BOOKED bookings from now on at a branch in the read scope.
    const upcoming = await this.bookings.upcoming(db, row.id, scope, this.clock.now());
    return {
      customer: {
        id: row.id,
        name: row.name,
        phone: row.phone,
        status: row.status as CustomerLookupDto['status'],
        notes: row.notes,
        last_visit_at: lastVisit === null ? null : toMmtIso(lastVisit),
        upcoming_bookings: upcoming.map((booking) => ({
          id: booking.id,
          starts_at: toMmtIso(booking.starts_at),
          branch_id: booking.branch_id,
        })),
      },
    };
  }

  /**
   * P3.CUS.01 — the company's customers by status (default ACTIVE), archived ones on request, `q`
   * by name or phone (owner CM1); sorted, keyset-paged, `total` of the filter (design D3).
   */
  async list(
    db: Tx,
    query: CustomerListQuery,
    scope: ReadScope,
  ): Promise<CursorPage<CustomerListItemDto>> {
    const filter = {
      companyId: await this.company.id(db),
      status: query.status,
      includeArchived: query.include_archived,
      query: parseCustomerQuery(query.q),
    };
    const after = query.cursor === undefined ? null : decodeListCursor(query.cursor, query.sort);
    const visits = this.port().visitAggregate(scope);
    const rows = await this.repository.listPage(db, filter, query.sort, after, query.limit, visits);
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    const key =
      query.sort === 'name'
        ? null
        : query.sort === '-created_at'
          ? last?.created_key
          : last?.visit_key;
    return {
      items: items.map(toListItem),
      next_cursor:
        rows.length > query.limit && last !== undefined
          ? encodeListCursor({ sort: query.sort, key, name: last.name, id: last.id })
          : null,
      total: await this.repository.listTotal(db, filter),
    };
  }

  /**
   * The customers group of global search (add-global-search D3 · owner GS1): ACTIVE, non-archived customers
   * the query finds by name or phone, the latest visit in `scope` first — the order and the filter of
   * P3.CUS.01, cut at `limit`.
   */
  async search(
    db: Tx,
    query: CustomerQuery,
    scope: ReadScope,
    limit: number,
  ): Promise<CustomerSearchHit[]> {
    const filter = {
      companyId: await this.company.id(db),
      status: [CustomerStatus.ACTIVE],
      includeArchived: false,
      query,
    };
    const visits = this.port().visitAggregate(scope);
    const rows = await this.repository.listPage(db, filter, '-last_visit_at', null, limit, visits);
    return rows
      .slice(0, limit)
      .map((row) => ({ id: row.id, name: row.name, phone: row.phone, status: row.status }));
  }

  /** P3.CUS.04 — any customer of the company, archived ones included; statistics in the scope. */
  async detail(db: Tx, id: string, scope: ReadScope): Promise<CustomerDto> {
    const row = await this.customerOf(db, id);
    const { stats, upcoming } = await this.stats.of(db, this.port(), id, scope, this.clock.now());
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      phone_normalized: row.phone_normalized,
      status: row.status as CustomerDto['status'],
      archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
      last_visit_at: stats.last_visit_at,
      visit_count: stats.visit_count,
      notes: row.notes,
      stats,
      upcoming_bookings: upcoming,
      created_at: toMmtIso(row.created_at),
      // The edit stamp carries milliseconds (design D8 · API-IDEM-04).
      updated_at: toMmtIsoMillis(row.updated_at),
    };
  }

  /** P3.CUS.09 — bookings, visits and visit-less sales in the scope, newest first (design D10). */
  async timeline(
    db: Tx,
    id: string,
    query: CustomerTimelineQuery,
    scope: ReadScope,
  ): Promise<CursorPage<TimelineEntryDto>> {
    await this.customerOf(db, id);
    const before = query.cursor === undefined ? null : decodeTimelineCursor(query.cursor);
    return this.timelines.page(db, this.port(), id, scope, before, query.limit);
  }

  /**
   * P3.CUS.03 — a new ACTIVE customer (design D5 step 1): the phone is normalised and the text checked
   * before the insert; a phone that exists answers 409 with its holder, nothing stored. `insertNew`
   * does not abort the transaction, so the holder is read in it.
   */
  create(body: CustomerCreateBody, scope: ReadScope): Promise<CustomerDto> {
    return this.runner.run(async (tx) => {
      const members = normalizeCustomerMembers(body);
      const normalized = normalizePhone(body.phone);
      if (normalized === 'phone_invalid') throw new ProblemException(ErrorCode.PHONE_INVALID, 400);
      assertNoZawgyi(members);
      const now = this.clock.now();
      const companyId = await this.company.id(tx);
      const id = uuidV7(now.getTime());
      const row = {
        id,
        company_id: companyId,
        name: body.name,
        // Stored as typed, but with Western digits (AD-FMT-10).
        phone: normalizeDigits(body.phone).trim(),
        phone_normalized: normalized,
        notes: members.notes ?? null,
        at: now,
      };
      if (!(await this.repository.insertNew(tx, row))) {
        const holder = await this.repository.findByPhone(tx, companyId, normalized);
        if (holder === null)
          throw new Error('Customers.create: the phone conflicted but has no holder');
        throw phoneTaken(holder);
      }
      await this.audit.emit({
        action: CUSTOMER_CREATE,
        entity_type: 'customers',
        entity_id: id,
        // The stored members (API-AUD-01): what the row holds now.
        after: {
          name: row.name,
          phone: row.phone,
          phone_normalized: row.phone_normalized,
          notes: row.notes,
          status: CustomerStatus.ACTIVE,
        },
      });
      return this.detail(tx, id, scope);
    });
  }

  /**
   * P3.CUS.05 — only the members sent (design D5 step 2): the row is locked first, then the stale
   * check (D8), the phone, the text, the diff (D7). A phone another customer holds answers 409 with its
   * holder — checked under the lock, and again from the unique index when a FINISH took the number while
   * this transaction waited (that violation aborts the transaction, so the holder is read in a new one).
   */
  async update(id: string, body: CustomerUpdateBody, scope: ReadScope): Promise<CustomerDto> {
    let wanted: string | undefined;
    try {
      return await this.runner.run(async (tx) => {
        const stored = await this.locked(tx, id);
        if (stored.archived_at !== null) {
          throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
        }
        if (!sameMillisecond(stored.updated_at, body.expected_updated_at)) {
          throw new ProblemException(ErrorCode.CONFLICT, 409);
        }
        const members = normalizeCustomerMembers(body);
        let normalized: E164 | undefined;
        if (members.phone !== undefined) {
          const phone = normalizePhone(members.phone);
          if (phone === 'phone_invalid') throw new ProblemException(ErrorCode.PHONE_INVALID, 400);
          normalized = phone;
        }
        assertNoZawgyi(members);
        const write = {
          ...members,
          ...(normalized === undefined ? {} : { phone_normalized: normalized }),
        };
        const changes = changedMembers(stored, write);
        if (changes.length === 0) {
          // Nothing changed: no UPDATE, no audit row, the stored updated_at (D7).
          this.audit.skip();
          return this.detail(tx, id, scope);
        }
        if (normalized !== undefined && normalized !== stored.phone_normalized) {
          wanted = normalized;
          const holder = await this.repository.findByPhone(
            tx,
            await this.company.id(tx),
            normalized,
          );
          if (holder !== null && holder.id !== id) throw phoneTaken(holder);
        }
        await this.repository.updateMembers(tx, id, write, this.clock.now());
        await this.audit.emit({
          action: CUSTOMER_UPDATE,
          entity_type: 'customers',
          entity_id: id,
          // A phone change always carries both members (D7), the E.164 form even when only the typing differs.
          before: auditMembers(changes, stored, 'before'),
          after: auditMembers(changes, stored, 'after'),
        });
        return this.detail(tx, id, scope);
      });
    } catch (error) {
      if (!isCustomerPhoneTaken(error) || wanted === undefined) throw error;
      const phone = wanted;
      const holder = await this.runner.run(async (tx) => {
        this.audit.skip();
        return this.repository.findByPhone(tx, await this.company.id(tx), phone);
      });
      if (holder === null) throw error;
      throw phoneTaken(holder);
    }
  }

  /**
   * P3.CUS.06 — Inactive or Active (design D5 step 3): an archived customer is refused (owner CM5), the
   * same status again writes nothing. The `customer.deactivate` / `customer.reactivate` row follows the
   * new status.
   */
  setStatus(id: string, body: CustomerStatusBody, scope: ReadScope): Promise<CustomerDto> {
    return this.runner.run(async (tx) => {
      const stored = await this.locked(tx, id);
      if (stored.archived_at !== null) {
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
      }
      if (stored.status === body.status) {
        this.audit.skip();
        return this.detail(tx, id, scope);
      }
      await this.repository.setStatus(tx, id, body.status, this.clock.now());
      await this.audit.emit({
        action: body.status === CustomerStatus.INACTIVE ? CUSTOMER_DEACTIVATE : CUSTOMER_REACTIVATE,
        entity_type: 'customers',
        entity_id: id,
        before: { status: stored.status },
        after: { status: body.status },
      });
      return this.detail(tx, id, scope);
    });
  }

  /**
   * P3.CUS.07 — hides the customer (design D5 step 4): after the row lock the BOOKED and STARTED
   * bookings at every branch are counted, and any refuses with 409 and the count (R1). Archiving an
   * archived customer writes nothing. The note is the audit `reason` and stored nowhere else (owner CM4).
   */
  archive(id: string, body: CustomerArchiveBody, scope: ReadScope): Promise<CustomerDto> {
    return this.runner.run(async (tx) => {
      const stored = await this.locked(tx, id);
      if (stored.archived_at !== null) {
        this.audit.skip();
        return this.detail(tx, id, scope);
      }
      const count = await this.bookings.activeCount(tx, id);
      if (count > 0) {
        throw new ProblemException(ErrorCode.CUSTOMER_HAS_ACTIVE_BOOKINGS, 409, {
          context: { count },
        });
      }
      await this.repository.setArchived(tx, id, this.clock.now());
      await this.audit.emit({
        action: CUSTOMER_ARCHIVE,
        entity_type: 'customers',
        entity_id: id,
        before: { archived: false },
        after: { archived: true },
        reason: archiveNoteOf(body),
      });
      return this.detail(tx, id, scope);
    });
  }

  /**
   * P3.CUS.08 — an archived customer back as ACTIVE (design D5 step 5); a customer who is not archived
   * answers 200 and nothing is written. The audit row has the shape the walk-in FINISH writes.
   */
  restore(id: string, scope: ReadScope): Promise<CustomerDto> {
    return this.runner.run(async (tx) => {
      const stored = await this.locked(tx, id);
      if (stored.archived_at === null) {
        this.audit.skip();
        return this.detail(tx, id, scope);
      }
      await this.repository.reactivate(tx, id, this.clock.now());
      await this.audit.emit({
        action: CUSTOMER_RESTORE,
        entity_type: 'customers',
        entity_id: id,
        before: { status: stored.status, archived: true },
        after: { status: CustomerStatus.ACTIVE, archived: false },
      });
      return this.detail(tx, id, scope);
    });
  }

  /** The customer's row locked FOR UPDATE (design D5); 404 for an id that is no customer. */
  private async locked(tx: Tx, id: string) {
    if (!isUuid(id)) throw notFound();
    const row = await this.repository.lockById(tx, await this.company.id(tx), id);
    if (row === null) throw notFound();
    return row;
  }

  /** The company's customer of `id`; 404 for an id that is no uuid or names no customer. */
  private async customerOf(db: Tx, id: string) {
    if (!isUuid(id)) throw notFound();
    const row = await this.repository.byId(db, await this.company.id(db), id);
    if (row === null) throw notFound();
    return row;
  }

  private port(): CustomerActivity {
    if (this.activity === undefined) {
      throw new Error('Customers: no CustomerActivity registered (SalesModule not loaded)');
    }
    return this.activity;
  }
}
