import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type NotificationCategory,
  type NotificationType,
  type NotificationTypeList,
  type NotificationTypeListQuery,
  type NotificationTypeUpdate,
  toMmtIsoMillis,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Audit } from '../audit/audit.service.js';
import {
  type NotificationTypeListRow,
  NotificationTypesRepository,
} from '../repositories/notification-types.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';
import { NotificationCatalogue } from './notification-catalogue.js';

// The notification types of Settings (add-notifications-inbox design D6 · P8.NTT.01 / 02 · P8-RULE-19 /
// 20 · D-NTF-03): the list for any holder of a `notification.*` code, and the switch on / off for the whole
// company — company master, so `notification.update` at company scope. A mandatory type is never turned
// off (409 `notification_mandatory`); a stale page is a 409 `conflict`; a repeat of the stored value is a
// 200 that writes no audit row. There is no per-user mute.

export const NOTIFICATION_TYPE_ENABLE = 'notification_type.enable';
export const NOTIFICATION_TYPE_DISABLE = 'notification_type.disable';

const ENTITY = 'notification_types';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class NotificationTypes {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly types: NotificationTypesRepository,
    private readonly catalogue: NotificationCatalogue,
    private readonly company: CompanyOfSettings,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  private async companyId(): Promise<string> {
    const id = await this.company.id();
    if (id === null) throw new Error('notification types: no company row yet');
    return id;
  }

  private toType(row: NotificationTypeListRow): NotificationType {
    const entry = this.catalogue.get(row.code);
    return {
      code: row.code,
      category: row.category as NotificationCategory,
      is_mandatory: row.is_mandatory,
      enabled: row.enabled,
      default_recipient_rule:
        row.default_recipient_rule as NotificationType['default_recipient_rule'],
      related_code: entry?.related_code ?? null,
      emitted_by: entry?.emitted_by ?? '',
      updated_at: toMmtIsoMillis(row.updated_at),
    };
  }

  /** P8.NTT.01. */
  async list(query: NotificationTypeListQuery): Promise<NotificationTypeList> {
    const companyId = await this.companyId();
    return this.runner.run(async (tx) => ({
      items: (await this.types.listLive(tx, companyId, query.category)).map((row) =>
        this.toType(row),
      ),
    }));
  }

  /** P8.NTT.02. */
  async setEnabled(code: string, body: NotificationTypeUpdate): Promise<NotificationType> {
    const companyId = await this.companyId();
    return this.runner.run(async (tx) => {
      const stored = await this.types.lockLiveByCode(tx, companyId, code);
      // An unknown and an archived code are alike: 404 (P8.NTT.02).
      if (stored === undefined) throw notFound();
      if (!body.enabled && stored.is_mandatory) {
        throw new ProblemException(ErrorCode.NOTIFICATION_MANDATORY, 409);
      }
      if (
        body.expected_updated_at !== undefined &&
        stored.updated_at.getTime() !== new Date(body.expected_updated_at).getTime()
      ) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      if (stored.enabled === body.enabled) {
        this.audit.skip();
        return this.toType(stored);
      }
      const row = await this.types.setEnabled(tx, stored.id, body.enabled, this.clock.now());
      await this.audit.emit({
        action: body.enabled ? NOTIFICATION_TYPE_ENABLE : NOTIFICATION_TYPE_DISABLE,
        entity_type: ENTITY,
        entity_id: stored.id,
        branch_id: null,
        before: { enabled: stored.enabled },
        after: { enabled: body.enabled },
      });
      return this.toType(row);
    });
  }
}
