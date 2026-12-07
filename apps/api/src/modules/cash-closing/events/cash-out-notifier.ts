import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents, type DomainEvent } from '../../../common/events/domain-events.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { DisplayNames } from '../../people/index.js';
import { Notifications } from '../../platform/index.js';

// `cash_out.cancelled` and `cash_out.must_return_converted` (add-cash-outs-returns design D13 · P8-RULE-02 ·
// owner F12). The writes collect one internal event inside their transaction; it is delivered after commit, so
// a rolled-back write notifies nobody, and `Notifications.emit` (which refuses to run inside a transaction) runs
// here. A throw is logged and the write stays committed (the caller's duty in add-notifications-inbox D2).
// The payloads hold ids, the branch, the type, the amount and the dates — never the employee or the note of a
// staff advance.

export const CASH_OUT_CANCEL_NOTICE = 'cash_out.cancel_notice';
export const CASH_OUT_CONVERT_NOTICE = 'cash_out.convert_notice';

const RELATED_CODE = 'cashout.view';

@Injectable()
export class CashOutNotifier {
  constructor(
    private readonly events: DomainEvents,
    private readonly notifications: Notifications,
    private readonly runner: TransactionRunner,
    private readonly names: DisplayNames,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  register(): void {
    this.events.on(CASH_OUT_CANCEL_NOTICE, (event) =>
      this.guarded(event, () => this.cancelled(event)),
    );
    this.events.on(CASH_OUT_CONVERT_NOTICE, (event) =>
      this.guarded(event, () => this.converted(event)),
    );
  }

  private async guarded(event: DomainEvent, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.log.error({ err, event: event.name }, 'cash-out notification failed');
    }
  }

  /** The admins minus the actor (`exclude_actor`); `kind` is `return` for a cash-return cancel. */
  async cancelled(event: DomainEvent): Promise<void> {
    const p = event.payload as Record<string, string | number | null>;
    const { actor_user_id: actor, ...payload } = p;
    await this.notifications.emit('cash_out.cancelled', {
      branch_id: p.branch_id as string,
      entity_type: 'cash_outs',
      entity_id: p.cash_out_id as string,
      link_params: { cash_out_id: p.cash_out_id as string },
      actor_user_id: actor as string,
      payload,
    });
  }

  /** The admins plus the taker when the taker is a user; the row has no link (reading 28). */
  async converted(event: DomainEvent): Promise<void> {
    const p = event.payload as Record<string, string | number | null>;
    const takerUserId = p.taken_by_user_id as string | null;
    const admins = await this.runner.run((tx) =>
      this.notifications.admins(tx, { related_code: RELATED_CODE }),
    );
    const typed = p.taken_by_name as string | null;
    const named =
      takerUserId === null
        ? null
        : (await this.names.ofUsers([takerUserId], await this.names.callerLocale())).get(
            takerUserId,
          );
    const { taken_by_user_id: _user, ...payload } = p;
    await this.notifications.emit('cash_out.must_return_converted', {
      branch_id: p.branch_id as string,
      entity_type: 'cash_outs',
      entity_id: p.cash_out_id as string,
      recipients: [...new Set([...admins, ...(takerUserId === null ? [] : [takerUserId])])],
      payload: { ...payload, taken_by_name: named ?? typed },
    });
  }
}
