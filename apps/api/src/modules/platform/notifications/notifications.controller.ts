import { Controller, Delete, Get, Header, HttpCode, Post } from '@nestjs/common';
import {
  type Notification,
  type NotificationList,
  type NotificationListQuery,
  type ReadAllBody,
  type ReadAllResult,
  type UnreadCount,
  notificationListQuerySchema,
  readAllBodySchema,
} from '@point/shared';
import { z } from 'zod';

import { Self } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZParam, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { NotificationInbox } from './notification-inbox.js';

// P8.NTF.01 – 05 (add-notifications-inbox design D6): `@Self()` — any signed-in user, no permission code;
// the inbox always adds `user_id = caller`, the declaration is not the filter. The writes need the app header
// (API-AUTH-02, the global CSRF guard) and are not audited.

const idParam = z.object({ id: z.uuid() });

function callerId(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined) throw new Error('no signed-in caller in the request context');
  return userId;
}

@Controller('v1/notifications')
export class NotificationsController {
  constructor(private readonly inbox: NotificationInbox) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Self()
  list(
    @ZQuery(notificationListQuerySchema) query: NotificationListQuery,
  ): Promise<NotificationList> {
    return this.inbox.list(callerId(), query);
  }

  @Get('unread-count')
  @Header('Cache-Control', 'no-store')
  @Self()
  unreadCount(): Promise<UnreadCount> {
    return this.inbox.unreadCount(callerId());
  }

  @Post('read-all')
  @HttpCode(200)
  @Self()
  readAll(@ZBody(readAllBodySchema) body: ReadAllBody): Promise<ReadAllResult> {
    return this.inbox.markAllRead(callerId(), body);
  }

  @Post(':id/read')
  @HttpCode(200)
  @Self()
  read(@ZParam(idParam) params: { id: string }): Promise<Notification> {
    return this.inbox.markRead(callerId(), params.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @Self()
  remove(@ZParam(idParam) params: { id: string }): Promise<void> {
    return this.inbox.remove(callerId(), params.id);
  }
}
