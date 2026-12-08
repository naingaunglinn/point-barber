import { Controller, Get, Param, Patch } from '@nestjs/common';
import {
  type NotificationType,
  type NotificationTypeList,
  type NotificationTypeListQuery,
  type NotificationTypeUpdate,
  notificationTypeListQuerySchema,
  notificationTypeUpdateSchema,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../audit/audited.js';
import {
  NOTIFICATION_TYPE_DISABLE,
  NOTIFICATION_TYPE_ENABLE,
  NotificationTypes,
} from './notification-types.js';

// P8.NTT.01 / 02 (add-notifications-inbox design D6): the types are company master (API-PERM-03 ·
// ADR-012). The list is open to any holder of a `notification.*` code at any scope; the switch needs
// `notification.update` at company scope. One access declaration each (CG-API-02), one service call each.

@Controller('v1/notification-types')
export class NotificationTypesController {
  constructor(private readonly types: NotificationTypes) {}

  @Get()
  @CanView('notification')
  list(
    @ZQuery(notificationTypeListQuerySchema) query: NotificationTypeListQuery,
  ): Promise<NotificationTypeList> {
    return this.types.list(query);
  }

  @Patch(':code')
  @Can('notification.update', { level: 'company' })
  @Audited({ actions: [NOTIFICATION_TYPE_ENABLE, NOTIFICATION_TYPE_DISABLE] })
  update(
    @Param('code') code: string,
    @ZBody(notificationTypeUpdateSchema) body: NotificationTypeUpdate,
  ): Promise<NotificationType> {
    return this.types.setEnabled(code, body);
  }
}
