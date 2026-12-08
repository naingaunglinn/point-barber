import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Notification,
  type NotificationCategory,
  type NotificationList,
  type NotificationListQuery,
  type ReadAllBody,
  type ReadAllResult,
  type UnreadCount,
  toMmtIsoMillis,
  userRoom,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { DomainEvents } from '../../../common/events/domain-events.js';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import {
  type NotificationPageRow,
  NotificationsRepository,
} from '../repositories/notifications.repository.js';

// The bell (add-notifications-inbox design D1 · D6 · D7 · D11 · P8.NTF.01 – 05): always the caller's own rows.
// Reads: newest first, paged by cursor with `take = limit + 1`. Writes: read one (idempotent), read all up to a
// moment, delete softly (idempotent). Each write that changes a row collects one event for the caller's room,
// delivered after the commit; a repeat changes nothing and collects nothing. No write is audited.

function toItem(row: NotificationPageRow): Notification {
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
    private readonly clock: Clock,
    private readonly events: DomainEvents,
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

  /** P8.NTF.03: 200 with the row; a row already read keeps its first `read_at` and raises no event. */
  markRead(userId: string, id: string): Promise<Notification> {
    return this.runner.run(async (tx) => {
      const row = await this.rows.lockLive(tx, userId, id);
      if (row === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (row.read_at !== null) return toItem(row);
      const now = this.clock.now();
      await this.rows.setRead(tx, id, now);
      this.events.collect({
        name: 'notification.updated',
        rooms: [userRoom(userId)],
        payload: {
          notification_id: id,
          change: 'read',
          unread_count: await this.rows.unreadCount(tx, userId),
        },
      });
      return toItem({ ...row, read_at: now });
    });
  }

  /** P8.NTF.04: every unread live row of the caller up to `up_to` (default now). */
  markAllRead(userId: string, body: ReadAllBody): Promise<ReadAllResult> {
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const upTo = body.up_to === undefined ? now : new Date(body.up_to);
      const updated = await this.rows.markAllRead(tx, userId, upTo, now);
      const unread = await this.rows.unreadCount(tx, userId);
      if (updated > 0) {
        this.events.collect({
          name: 'notification.read_all',
          rooms: [userRoom(userId)],
          payload: { unread_count: unread },
        });
      }
      return { updated_count: updated, unread_count: unread };
    });
  }

  /** P8.NTF.05: soft delete; a repeat is a 204 that changes nothing. Another user's or an unknown id: 404. */
  remove(userId: string, id: string): Promise<void> {
    return this.runner.run(async (tx) => {
      const row = await this.rows.lockOwn(tx, userId, id);
      if (row === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (row.deleted_at !== null) return;
      await this.rows.setDeleted(tx, id, this.clock.now());
      this.events.collect({
        name: 'notification.updated',
        rooms: [userRoom(userId)],
        payload: {
          notification_id: id,
          change: 'deleted',
          unread_count: await this.rows.unreadCount(tx, userId),
        },
      });
    });
  }
}
