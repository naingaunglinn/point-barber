import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// Table `notifications` (DB Part 8), written only by `platform` (add-notifications-inbox design D1 � D7):
// the emit inserts, the bell reads (every read filters `user_id` — design D6).

export interface NotificationInsert {
  readonly id: string;
  readonly user_id: string;
  readonly notification_type_id: string;
  readonly template_key: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly link_path: string | null;
  readonly entity_type: string | null;
  readonly entity_id: string | null;
  readonly branch_id: string | null;
  readonly created_at: Date;
}

export interface NotificationPageRow {
  readonly id: string;
  readonly type_code: string;
  readonly category: number;
  readonly template_key: string;
  readonly payload: Record<string, unknown>;
  readonly link_path: string | null;
  readonly entity_type: string | null;
  readonly entity_id: string | null;
  readonly branch_id: string | null;
  readonly created_at: Date;
  readonly read_at: Date | null;
}

export interface NotificationPageFilter {
  readonly unread: boolean;
  readonly categories: readonly number[] | undefined;
  readonly cursorId: string | undefined;
}

interface IdRow {
  readonly id: string;
}

@Injectable()
export class NotificationsRepository {
  /** One INSERT for every row of the call (atomic by statement). */
  async insertMany(tx: Tx, rows: readonly NotificationInsert[]): Promise<void> {
    await tx.notifications.createMany({
      data: rows.map((row) => ({ ...row, payload: row.payload as Prisma.InputJsonObject })),
    });
  }

  /** The users among `userIds` who already hold a row of the type with this `occurrence`. */
  async existingOccurrences(
    tx: Tx,
    typeId: string,
    occurrence: string,
    userIds: readonly string[],
  ): Promise<string[]> {
    const rows = await tx.$queryRaw<IdRow[]>`
      SELECT DISTINCT user_id::text AS id FROM notifications
       WHERE notification_type_id = ${typeId}::uuid AND payload->>'occurrence' = ${occurrence}
         AND user_id = ANY(${[...userIds]}::uuid[])`;
    return rows.map((row) => row.id);
  }

  /** The unread live rows of each user, in one grouped query (`notifications_unread`). */
  async unreadCounts(tx: Tx, userIds: readonly string[]): Promise<Map<string, number>> {
    const rows = await tx.$queryRaw<{ id: string; count: number }[]>`
      SELECT user_id::text AS id, count(*)::int AS count FROM notifications
       WHERE user_id = ANY(${[...userIds]}::uuid[]) AND read_at IS NULL AND deleted_at IS NULL
       GROUP BY user_id`;
    return new Map(rows.map((row) => [row.id, row.count]));
  }

  async unreadCount(tx: Tx, userId: string): Promise<number> {
    return (await this.unreadCounts(tx, [userId])).get(userId) ?? 0;
  }

  /** The cursor row is one of the caller's rows, soft-deleted ones included (P8.NTF.01). */
  async ownsRow(tx: Tx, userId: string, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<IdRow[]>`
      SELECT id::text AS id FROM notifications WHERE id = ${id}::uuid AND user_id = ${userId}::uuid`;
    return rows.length === 1;
  }

  /**
   * Live rows newest first, ties by id; `take` is the caller's `limit + 1` (CG-PERF-02). The keyset
   * compares with the cursor row read in the same statement, so microseconds are never lost.
   */
  page(
    tx: Tx,
    userId: string,
    filter: NotificationPageFilter,
    take: number,
  ): Promise<NotificationPageRow[]> {
    const unread = filter.unread ? Prisma.sql`AND n.read_at IS NULL` : Prisma.empty;
    const category =
      filter.categories === undefined
        ? Prisma.empty
        : Prisma.sql`AND t.category = ANY(${[...filter.categories]}::smallint[])`;
    const after =
      filter.cursorId === undefined
        ? Prisma.empty
        : Prisma.sql`AND (n.created_at, n.id) < (SELECT c.created_at, c.id FROM notifications c
                                                  WHERE c.id = ${filter.cursorId}::uuid)`;
    return tx.$queryRaw<NotificationPageRow[]>`
      SELECT n.id::text AS id, t.code AS type_code, t.category::int AS category, n.template_key,
             n.payload, n.link_path, n.entity_type, n.entity_id::text AS entity_id,
             n.branch_id::text AS branch_id, n.created_at, n.read_at
        FROM notifications n
        JOIN notification_types t ON t.id = n.notification_type_id
       WHERE n.user_id = ${userId}::uuid AND n.deleted_at IS NULL ${unread} ${category} ${after}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT ${take}`;
  }

  /** `pg_advisory_xact_lock(hashtextextended('notif:<code>:<occurrence>', 0))`, held to commit (CG-DB-08). */
  async lockOccurrence(tx: Tx, code: string, occurrence: string): Promise<void> {
    const key = `notif:${code}:${occurrence}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}
