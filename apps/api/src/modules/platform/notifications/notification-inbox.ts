import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type NotificationCategory,
  type NotificationList,
  type NotificationListQuery,
  type UnreadCount,
  toMmtIsoMillis,
} from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import {
  type NotificationPageRow,
  NotificationsRepository,
} from '../repositories/notifications.repository.js';

// The bell's reads (add-notifications-inbox design D1 · D7 · P8.NTF.01 / 02): always the caller's own rows,
// newest first, paged by cursor with `take = limit + 1`. The writes (read, read-all, delete) come with the
// next part.

function toItem(row: NotificationPageRow): NotificationList['items'][number] {
  return {
    id: row.id,
    type_code: row.type_code,
    category: row.category as NotificationCategory,
    template_key: row.template_key,
    payload: row.payload,
    link_path: row.link_path,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    branch_id: row.branch_id,
    created_at: toMmtIsoMillis(row.created_at),
    read_at: row.read_at === null ? null : toMmtIsoMillis(row.read_at),
  };
}

@Injectable()
export class NotificationInbox {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly rows: NotificationsRepository,
  ) {}

  list(userId: string, query: NotificationListQuery): Promise<NotificationList> {
    return this.runner.run(async (tx) => {
      let cursorId: string | undefined;
      if (query.cursor !== undefined) {
        cursorId = decodeCursor(query.cursor);
        // A row that is not the caller's is refused alike, so no other user's row is revealed.
        if (!(await this.rows.ownsRow(tx, userId, cursorId))) {
          throw new ProblemException(ErrorCode.VALIDATION, 400, {
            errors: [{ field: 'cursor', code: 'invalid_type' }],
          });
        }
      }
      const found = await this.rows.page(
        tx,
        userId,
        { unread: query.unread, categories: query.category, cursorId },
        query.limit + 1,
      );
      const page = found.slice(0, query.limit);
      const last = page.at(-1);
      return {
        items: page.map(toItem),
        next_cursor:
          found.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
        total: null,
        unread_count: await this.rows.unreadCount(tx, userId),
      };
    });
  }

  unreadCount(userId: string): Promise<UnreadCount> {
    return this.runner.run(async (tx) => ({ count: await this.rows.unreadCount(tx, userId) }));
  }
}
