import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ReceiverType, todayMmt } from '@point/shared';
import { z } from 'zod';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { Notifications, RecipientDirectory } from '../../platform/index.js';
import {
  type TransferItemRow,
  type TransferRow,
  TransfersRepository,
} from '../repositories/transfers.repository.js';
import { totalsOf } from './transfer-rules.js';

// The events and notifications of a send and a receive (add-stock-transfers design D10 · Part 6 §11 · API-RT-01 / 02 /
// 03 · P8-RULE-02 · AD-NTF-03 · owner D4 / F12 · RT-11 = B). `TransferEvents` collects inside the write's transaction, so
// nothing is delivered after a rollback, a refusal or a repeat by state: the realtime `stock.transfer_sent` and
// `stock.transfer_received` (rooms of both branches and of each receiver — ids and counts only) and one in-process notice
// per write with no rooms, so no socket gets it. `TransferNotifier` hears the notices after the commit and calls
// `Notifications.emit` in a transaction of its own; a failing emit is logged by the background task and leaves the
// transfer committed. No payload holds a product, branch or person name, a note or a reason (RT-11 = B).

/** The realtime events (Part 6 §11). */
export const STOCK_TRANSFER_SENT = 'stock.transfer_sent';
export const STOCK_TRANSFER_RECEIVED = 'stock.transfer_received';
/** The in-process notices: what the notifier needs to compute `occurrence`-free, ids-only notifications. */
export const TRANSFER_SENT_NOTICE = 'stock.transfer_sent_notice';
export const TRANSFER_RECEIVED_NOTICE = 'stock.transfer_received_notice';

const ENTITY = 'stock_transfers';

const sentNotice = z.strictObject({
  transfer_id: z.uuid(),
  from_branch_id: z.uuid(),
  to_branch_id: z.uuid(),
  line_count: z.int().min(1),
  recipients: z.array(z.uuid()),
  actor_user_id: z.uuid(),
});

const receivedNotice = z.strictObject({
  transfer_id: z.uuid(),
  from_branch_id: z.uuid(),
  to_branch_id: z.uuid(),
  sent: z.int().min(0),
  received: z.int().min(0),
  short: z.int().min(0),
  over: z.int().min(0),
  recipients: z.array(z.uuid()),
  actor_user_id: z.uuid(),
});

@Injectable()
export class TransferEvents {
  constructor(
    private readonly events: DomainEvents,
    private readonly directory: RecipientDirectory,
    private readonly repository: TransfersRepository,
    private readonly clock: Clock,
  ) {}

  /**
   * After a send: the receivers are the named employee's user (EMPLOYEE) or every user assigned to the receiving branch
   * today (BRANCH_STAFF), able to sign in, minus the sender. They are the `user:` rooms of the event and the recipients
   * of the notification, so both name the same people.
   */
  async sent(tx: Tx, row: TransferRow, lineCount: number, actorUserId: string): Promise<void> {
    const reads = this.directory.get();
    const raw: string[] =
      row.receiver_type === ReceiverType.EMPLOYEE && row.receiver_employee_id !== null
        ? await this.namedReceiver(tx, row.receiver_employee_id)
        : await reads.staffAssignedTo(tx, row.to_branch_id, todayMmt(this.clock.now()));
    const eligible = await reads.signInEligible(tx, raw);
    const receivers = [...new Set(eligible)].filter((id) => id !== actorUserId).sort();
    this.events.collect({
      name: STOCK_TRANSFER_SENT,
      payload: {
        transfer_id: row.id,
        from_branch_id: row.from_branch_id,
        to_branch_id: row.to_branch_id,
        receiver_type: row.receiver_type,
        receiver_employee_id: row.receiver_employee_id,
        line_count: lineCount,
      },
      rooms: [
        `branch:${row.from_branch_id}`,
        `branch:${row.to_branch_id}`,
        ...receivers.map((id) => `user:${id}` as const),
      ],
    });
    this.events.collect({
      name: TRANSFER_SENT_NOTICE,
      payload: {
        transfer_id: row.id,
        from_branch_id: row.from_branch_id,
        to_branch_id: row.to_branch_id,
        line_count: lineCount,
        recipients: receivers,
        actor_user_id: actorUserId,
      },
    });
  }

  /** After a receive (the lines as the write left them): the totals in pieces, to both branches; the notice to the creator and the sender. */
  received(row: TransferRow, lines: readonly TransferItemRow[], actorUserId: string): void {
    const totals = totalsOf(lines);
    this.events.collect({
      name: STOCK_TRANSFER_RECEIVED,
      payload: { transfer_id: row.id, short: totals.short, over: totals.over },
      rooms: [`branch:${row.from_branch_id}`, `branch:${row.to_branch_id}`],
    });
    const recipients = [
      ...new Set([
        row.created_by_user_id,
        ...(row.sent_by_user_id === null ? [] : [row.sent_by_user_id]),
      ]),
    ].sort();
    this.events.collect({
      name: TRANSFER_RECEIVED_NOTICE,
      payload: {
        transfer_id: row.id,
        from_branch_id: row.from_branch_id,
        to_branch_id: row.to_branch_id,
        sent: totals.sent,
        received: totals.received ?? 0,
        short: totals.short,
        over: totals.over,
        recipients,
        actor_user_id: actorUserId,
      },
    });
  }

  private async namedReceiver(tx: Tx, employeeId: string): Promise<string[]> {
    const user = await this.repository.userOfEmployee(tx, employeeId);
    return user === null ? [] : [user];
  }
}

@Injectable()
export class TransferNotifier implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly notifications: Notifications,
  ) {}

  onModuleInit(): void {
    this.events.on(TRANSFER_SENT_NOTICE, (event) => this.onSent(event.payload));
    this.events.on(TRANSFER_RECEIVED_NOTICE, (event) => this.onReceived(event.payload));
  }

  /** `stock.transfer_sent` (rule 4, a toast) to the receivers the send computed; nobody to tell, nothing to emit. */
  async onSent(raw: unknown): Promise<void> {
    const event = sentNotice.parse(raw);
    if (event.recipients.length === 0) return;
    await this.notifications.emit('stock.transfer_sent', {
      branch_id: event.to_branch_id,
      entity_type: ENTITY,
      entity_id: event.transfer_id,
      payload: {
        transfer_id: event.transfer_id,
        from_branch_id: event.from_branch_id,
        to_branch_id: event.to_branch_id,
        line_count: event.line_count,
      },
      link_params: { transfer_id: event.transfer_id },
      recipients: event.recipients,
      actor_user_id: event.actor_user_id,
    });
  }

  /**
   * `stock.transfer_received` (rule 3) to the creator and the sender minus the receiver who acted, and — when any line is
   * short or over — `stock.transfer_difference` (rule 1) to the company-scope `transfer.view` holders. The two are
   * independent: one failing does not stop the other.
   */
  async onReceived(raw: unknown): Promise<void> {
    const event = receivedNotice.parse(raw);
    const link = { transfer_id: event.transfer_id };
    const ids = {
      transfer_id: event.transfer_id,
      from_branch_id: event.from_branch_id,
      to_branch_id: event.to_branch_id,
    };
    const jobs: Promise<unknown>[] = [
      this.notifications.emit('stock.transfer_received', {
        branch_id: event.to_branch_id,
        entity_type: ENTITY,
        entity_id: event.transfer_id,
        payload: { ...ids, sent: event.sent, received: event.received },
        link_params: link,
        recipients: event.recipients,
        actor_user_id: event.actor_user_id,
      }),
    ];
    if (event.short + event.over > 0) {
      jobs.push(
        this.notifications.emit('stock.transfer_difference', {
          branch_id: event.to_branch_id,
          entity_type: ENTITY,
          entity_id: event.transfer_id,
          payload: { ...ids, short: event.short, over: event.over },
          link_params: link,
        }),
      );
    }
    const settled = await Promise.allSettled(jobs);
    for (const result of settled) {
      if (result.status === 'rejected') throw result.reason;
    }
  }
}
