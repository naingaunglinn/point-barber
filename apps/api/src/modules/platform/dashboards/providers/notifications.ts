import { Injectable } from '@nestjs/common';

import { NotificationsRepository } from '../../repositories/notifications.repository.js';
import { DashboardRegistry } from '../dashboard-registry.js';

// The *My day* section of the bell (add-dashboards task 2.1 · design D2 · supplier #18 · P8.NTF.02): the caller's
// unread notifications. It reads the same rows as `GET /v1/notifications/unread-count`, inside the dashboard's
// snapshot, for the signed-in user only.
@Injectable()
export class NotificationsDashboard {
  constructor(private readonly notifications: NotificationsRepository) {}

  register(registry: DashboardRegistry): void {
    registry.registerSection({
      name: 'notifications',
      compute: async (ctx) => ({
        unread_notifications: await this.notifications.unreadCount(ctx.tx, ctx.userId),
      }),
    });
  }
}
