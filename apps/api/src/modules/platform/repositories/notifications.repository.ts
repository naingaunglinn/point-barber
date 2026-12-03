import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// Table `notifications` (DB Part 8), written only by `platform` (add-notifications-inbox design D1 � D7):
// the emit inserts; the bell's reads come with the next part.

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

  /** `pg_advisory_xact_lock(hashtextextended('notif:<code>:<occurrence>', 0))`, held to commit (CG-DB-08). */
  async lockOccurrence(tx: Tx, code: string, occurrence: string): Promise<void> {
    const key = `notif:${code}:${occurrence}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}
