import { Injectable } from '@nestjs/common';
import { ExpenseCategorySystemCode } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { AuditVisibility } from './audit-visibility.js';

// AuditReadRepository (add-audit-log-screen design D1 · D4): the three reads of P8.AUD.01 / 02 over `audit_events`,
// plus `user_sessions` for the device. `platform` owns `audit_events` and reads `user_sessions`, `attachments`,
// `cash_outs` and `expense_categories` here — reads only, never a write (module map). Every list query is bounded
// with `take` (CG-PERF-02). The visibility predicate (alias `a`) is built by `AuditVisibility` and passed in, so the
// list, the single read and `related[]` share it.

/** The members of a row the list item is made of; the images only as the one member a link needs. */
export interface AuditListRow {
  readonly id: string;
  readonly occurred_at: Date;
  readonly source: number;
  readonly action: string;
  readonly entity_type: string;
  readonly entity_id: string | null;
  readonly branch_id: string | null;
  readonly actor_user_id: string | null;
  readonly device_label: string | null;
  readonly reason: string | null;
  readonly has_changes: boolean;
  readonly request_id: string | null;
  readonly image_sale_id: string | null;
}

export interface AuditDetailRow extends AuditListRow {
  readonly before_data: unknown;
  readonly after_data: unknown;
}

/** The filters of the list, in the units the SQL uses. */
export interface AuditListFilter {
  readonly entityType?: string | undefined;
  readonly entityId?: string | undefined;
  readonly actorUserId?: string | undefined;
  readonly branchIds?: readonly string[] | undefined;
  readonly sources?: readonly number[] | undefined;
  readonly actionPrefix?: string | undefined;
  readonly requestId?: string | undefined;
  /** Myanmar business dates, both ends included. */
  readonly from: string;
  readonly to: string;
}

const COLUMNS = Prisma.sql`a.id::text AS id, a.occurred_at, a.source::int AS source, a.action, a.entity_type,
       a.entity_id::text AS entity_id, a.branch_id::text AS branch_id, a.actor_user_id::text AS actor_user_id,
       s.device_label, a.reason, (a.before_data IS DISTINCT FROM a.after_data) AS has_changes,
       a.request_id::text AS request_id,
       COALESCE(a.after_data, a.before_data) ->> 'sale_id' AS image_sale_id`;

const FROM = Prisma.sql`FROM audit_events a LEFT JOIN user_sessions s ON s.id = a.actor_session_id`;

/** Whose eyes: the grant set of the request and the signed-in user (`me` of the own-row rule). */
export interface AuditCaller {
  readonly grants: GrantSet;
  readonly userId: string;
}

/** An opaque SQL fragment over alias `a`; only this repository layer builds or reads it. */
export type AuditVisible = Prisma.Sql;

@Injectable()
export class AuditReadRepository {
  /** The ids of the SALARY system expense category (design D3); none while Part 7 has not made it. */
  /** The row-visibility predicate of one caller (P8-RULE · private rows need company-scope keys). */
  async visibleTo(db: Tx, caller: AuditCaller): Promise<AuditVisible> {
    return AuditVisibility.predicate({
      grants: caller.grants,
      userId: caller.userId,
      salaryCategoryIds: await this.salaryCategoryIds(db),
    });
  }

  async salaryCategoryIds(db: Tx): Promise<string[]> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM expense_categories
       WHERE system_code = ${ExpenseCategorySystemCode.SALARY}`;
    return rows.map((row) => row.id);
  }

  /** Newest first; `take` is the caller's `limit + 1`. The cursor is the last row of the previous page. */
  page(
    db: Tx,
    filter: AuditListFilter,
    visible: AuditVisible,
    cursorId: string | undefined,
    take: number,
  ): Promise<AuditListRow[]> {
    const where: Prisma.Sql[] = [
      Prisma.sql`a.occurred_at >= (${filter.from}::date)::timestamp AT TIME ZONE 'Asia/Yangon'`,
      Prisma.sql`a.occurred_at < ((${filter.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Yangon')`,
      visible,
    ];
    if (filter.entityType !== undefined)
      where.push(Prisma.sql`a.entity_type = ${filter.entityType}`);
    if (filter.entityId !== undefined)
      where.push(Prisma.sql`a.entity_id = ${filter.entityId}::uuid`);
    if (filter.actorUserId !== undefined) {
      where.push(Prisma.sql`a.actor_user_id = ${filter.actorUserId}::uuid`);
    }
    if (filter.branchIds !== undefined) {
      where.push(Prisma.sql`a.branch_id = ANY(${[...filter.branchIds]}::uuid[])`);
    }
    if (filter.sources !== undefined) {
      where.push(Prisma.sql`a.source = ANY(${[...filter.sources]}::smallint[])`);
    }
    if (filter.actionPrefix !== undefined) {
      where.push(Prisma.sql`starts_with(a.action, ${filter.actionPrefix})`);
    }
    if (filter.requestId !== undefined) {
      where.push(Prisma.sql`a.request_id = ${filter.requestId}::uuid`);
    }
    // The keyset compares with the cursor row read in the same statement, so microseconds are never lost.
    if (cursorId !== undefined) {
      where.push(Prisma.sql`(a.occurred_at, a.id) < (SELECT c.occurred_at, c.id FROM audit_events c
                                                       WHERE c.id = ${cursorId}::uuid)`);
    }
    return db.$queryRaw<AuditListRow[]>`
      SELECT ${COLUMNS} ${FROM}
       WHERE ${Prisma.join(where, ' AND ')}
       ORDER BY a.occurred_at DESC, a.id DESC
       LIMIT ${take}`;
  }

  /** One row with its images, only when the caller may see it (a hidden row is no row — 404). */
  async one(db: Tx, id: string, visible: AuditVisible): Promise<AuditDetailRow | null> {
    const rows = await db.$queryRaw<AuditDetailRow[]>`
      SELECT ${COLUMNS}, a.before_data, a.after_data ${FROM}
       WHERE a.id = ${id}::uuid AND ${visible}`;
    return rows[0] ?? null;
  }

  /** The other visible rows of one request, newest first (P8.AUD.02 `related[]`). */
  related(
    db: Tx,
    requestId: string,
    exceptId: string,
    visible: AuditVisible,
    take: number,
  ): Promise<AuditListRow[]> {
    return db.$queryRaw<AuditListRow[]>`
      SELECT ${COLUMNS} ${FROM}
       WHERE a.request_id = ${requestId}::uuid AND a.id <> ${exceptId}::uuid AND ${visible}
       ORDER BY a.occurred_at DESC, a.id DESC
       LIMIT ${take}`;
  }
}
