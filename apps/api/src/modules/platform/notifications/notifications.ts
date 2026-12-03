import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  DELIVER_TO_INACTIVE,
  OCCURRENCE_MAX_LENGTH,
  todayMmt,
  userRoom,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner, type Tx } from '../../../common/database/transaction-runner.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { NotificationTypesRepository } from '../repositories/notification-types.repository.js';
import { NotificationsRepository } from '../repositories/notifications.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';
import { NotificationCatalogue } from './notification-catalogue.js';
import {
  InvalidEmit,
  NotificationsInTransaction,
  UnknownNotificationType,
} from './notification-errors.js';
import { NotificationOnceLock } from './notification-once-lock.js';
import { RecipientDirectory } from './recipient-directory.js';
import { RecipientRules } from './recipient-rules.js';

// The write port other changes call (add-notifications-inbox design D2 · D4 · D5 · P8-RULE-02): one row per
// eligible recipient, in one transaction of its own, after the caller's business commit. It knows no
// booking, leave or discount rule and renders no text.

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface EmitInput {
  /** The row's branch label and the branch of rules 2 and 4. */
  branch_id?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  /** Template parameters; money as whole-MMK integers; no text. */
  payload: Record<string, JsonValue>;
  /** Fills `{name}` of the type's `link_pattern`; `{id}` falls back to `entity_id`. */
  link_params?: Record<string, string>;
  /** Rule 3: the users; rule 4: the named receiver; rules 1 and 2: an explicit list replaces the rule. */
  recipients?: readonly string[];
  /** Removed from the recipients when the type has `exclude_actor`. */
  actor_user_id?: string | null;
  /** 1 - 120 characters: the same type, occurrence and recipient never gets a second row. */
  occurrence?: string;
  /** The business date of rules 2 and 4; default today (MMT). */
  on_date?: BusinessDate;
}

export interface EmitResult {
  readonly created: number;
  readonly recipient_user_ids: string[];
}

const NONE: EmitResult = { created: 0, recipient_user_ids: [] };

/** `/bookings/{id}` + `{ id }` → `/bookings/<id>`; a placeholder with no value is an `InvalidEmit`. */
function fillLink(code: string, pattern: string | null, input: EmitInput): string | null {
  if (pattern === null) return null;
  return pattern.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = input.link_params?.[name] ?? (name === 'id' ? input.entity_id : undefined);
    if (value === undefined || value === null) throw new InvalidEmit(code, name, 'has no value');
    return value;
  });
}

function checkInput(code: string, input: EmitInput): void {
  const { payload, occurrence } = input;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new InvalidEmit(code, 'payload', 'must be an object');
  }
  if (
    occurrence !== undefined &&
    (occurrence.length < 1 || occurrence.length > OCCURRENCE_MAX_LENGTH)
  ) {
    throw new InvalidEmit(code, 'occurrence', `must be 1 - ${OCCURRENCE_MAX_LENGTH} characters`);
  }
}

@Injectable()
export class Notifications {
  constructor(
    private readonly catalogue: NotificationCatalogue,
    private readonly types: NotificationTypesRepository,
    private readonly rows: NotificationsRepository,
    private readonly rules: RecipientRules,
    private readonly directory: RecipientDirectory,
    private readonly lock: NotificationOnceLock,
    private readonly company: CompanyOfSettings,
    private readonly runner: TransactionRunner,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
  ) {}

  /** Rule 2 for an emitter that combines branches or computes its own list (user ids who can sign in). */
  async branchManagers(
    tx: Tx,
    query: { related_code: string; branch_id: string; on_date: BusinessDate },
  ): Promise<string[]> {
    const ids = await this.rules.managers(tx, { code: 'branchManagers', ...query }, query);
    return this.directory.get().signInEligible(tx, ids);
  }

  /** Rule 1 for an emitter that computes its own list. */
  async admins(tx: Tx, query: { related_code: string | null }): Promise<string[]> {
    const ids = await this.rules.admins(tx, query.related_code);
    return this.directory.get().signInEligible(tx, ids);
  }

  /** After the commit, in a transaction of its own; a throw leaves no row and no event. */
  async emit(code: string, input: EmitInput): Promise<EmitResult> {
    if (TransactionScope.current() !== undefined) throw new NotificationsInTransaction();
    const entry = this.catalogue.get(code);
    if (entry === undefined) throw new UnknownNotificationType(code);
    return this.runner.run(async (tx) => {
      const companyId = await this.company.id();
      if (companyId === null) throw new Error('notifications: no company row yet');
      const type = await this.types.findByCode(tx, companyId, code);
      if (type === null || type.archived_at !== null) throw new UnknownNotificationType(code);
      if (!type.enabled) return NONE;
      checkInput(code, input);
      const linkPath = fillLink(code, entry.link_pattern, input);

      const now = this.clock.now();
      const raw = await this.rules.resolve(tx, entry, {
        branch_id: input.branch_id ?? null,
        recipients: input.recipients,
        on_date: input.on_date ?? todayMmt(now),
      });
      let recipients = [...new Set(raw)];
      if (!DELIVER_TO_INACTIVE.includes(code)) {
        recipients = await this.directory.get().signInEligible(tx, recipients);
      }
      if (entry.exclude_actor && input.actor_user_id) {
        recipients = recipients.filter((id) => id !== input.actor_user_id);
      }
      if (recipients.length > 0 && input.occurrence !== undefined) {
        await this.lock.acquire(tx, code, input.occurrence);
        const held = new Set(
          await this.rows.existingOccurrences(tx, type.id, input.occurrence, recipients),
        );
        recipients = recipients.filter((id) => !held.has(id));
      }
      if (recipients.length === 0) return NONE;

      const payload = {
        ...input.payload,
        ...(input.occurrence === undefined ? {} : { occurrence: input.occurrence }),
      };
      const created = recipients.map((userId) => ({
        id: uuidV7(now.getTime()),
        user_id: userId,
        notification_type_id: type.id,
        template_key: entry.template_key,
        payload,
        link_path: linkPath,
        entity_type: input.entity_type ?? null,
        entity_id: input.entity_id ?? null,
        branch_id: input.branch_id ?? null,
        created_at: now,
      }));
      await this.rows.insertMany(tx, created);
      const unread = await this.rows.unreadCounts(tx, recipients);
      for (const row of created) {
        // One event per recipient: `unread_count` is that user's own (design D5 · D11).
        this.events.collect({
          name: 'notification.created',
          rooms: [userRoom(row.user_id)],
          payload: {
            notification_id: row.id,
            type_code: code,
            category: entry.category,
            unread_count: unread.get(row.user_id) ?? 0,
            toast: entry.toast,
            branch_id: row.branch_id,
            entity_type: row.entity_type,
            entity_id: row.entity_id,
            actor_user_id: input.actor_user_id ?? null,
          },
        });
      }
      return { created: created.length, recipient_user_ids: recipients };
    });
  }
}
