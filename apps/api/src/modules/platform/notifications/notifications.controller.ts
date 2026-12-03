import { Controller, Get, Header } from '@nestjs/common';
import {
  type NotificationList,
  type NotificationListQuery,
  type UnreadCount,
  notificationListQuerySchema,
} from '@point/shared';

import { Self } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { NotificationInbox } from './notification-inbox.js';

// P8.NTF.01 / 02 (add-notifications-inbox design D6): `@Self()` — any signed-in user, no permission code;
// the inbox always adds `user_id = caller`, the declaration is not the filter. The writes come with the
// next part.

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
}
