import { Injectable } from '@nestjs/common';
import type { CatalogueRow } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  type NotificationTypeChange,
  type NotificationTypeInsert,
  type NotificationTypeRow,
  NotificationTypesRepository,
} from '../repositories/notification-types.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';
import { NotificationCatalogue } from './notification-catalogue.js';

// The `sync.code_tables` step "notification types" (order 40 — add-notifications-inbox design D3 ·
// P8-RULE-02 · D-NTF-03): the catalogue file into `notification_types` for the one company. A new code
// starts enabled; `enabled` of an existing row is the admin's choice and is kept, except that a mandatory
// type is forced on; a code missing from the file is archived and a code that returns is restored. Rows
// that already match are not written, so a second run moves no `updated_at`.

export interface TypeSyncPlan {
  readonly inserts: readonly Omit<NotificationTypeInsert, 'id' | 'company_id'>[];
  readonly updates: readonly { readonly id: string; readonly change: NotificationTypeChange }[];
}

export function planTypeSync(
  existing: readonly NotificationTypeRow[],
  catalogue: readonly CatalogueRow[],
  now: Date,
): TypeSyncPlan {
  const byCode = new Map(existing.map((row) => [row.code, row]));
  const inserts: Omit<NotificationTypeInsert, 'id' | 'company_id'>[] = [];
  const updates: { id: string; change: NotificationTypeChange }[] = [];
  for (const entry of catalogue) {
    const row = byCode.get(entry.code);
    if (row === undefined) {
      inserts.push({
        code: entry.code,
        category: entry.category,
        is_mandatory: entry.mandatory,
        enabled: true,
        default_recipient_rule: entry.recipient_rule,
      });
      continue;
    }
    const change: NotificationTypeChange = {
      ...(row.category === entry.category ? {} : { category: entry.category }),
      ...(row.is_mandatory === entry.mandatory ? {} : { is_mandatory: entry.mandatory }),
      ...(row.default_recipient_rule === entry.recipient_rule
        ? {}
        : { default_recipient_rule: entry.recipient_rule }),
      ...(entry.mandatory && !row.enabled ? { enabled: true } : {}),
      ...(row.archived_at === null ? {} : { archived_at: null }),
    };
    if (Object.keys(change).length > 0) updates.push({ id: row.id, change });
  }
  const inFile = new Set(catalogue.map((entry) => entry.code));
  for (const row of existing) {
    if (!inFile.has(row.code) && row.archived_at === null) {
      updates.push({ id: row.id, change: { archived_at: now } });
    }
  }
  return { inserts, updates };
}

@Injectable()
export class NotificationTypesSync {
  constructor(
    private readonly catalogue: NotificationCatalogue,
    private readonly types: NotificationTypesRepository,
    private readonly company: CompanyOfSettings,
    private readonly clock: Clock,
  ) {}

  async run(tx: Tx): Promise<void> {
    const companyId = await this.company.id();
    if (companyId === null) throw new Error('notification types: no company row yet');
    const now = this.clock.now();
    const plan = planTypeSync(
      await this.types.forCompany(tx, companyId),
      this.catalogue.all(),
      now,
    );
    await this.types.insert(
      tx,
      plan.inserts.map((row) => ({ ...row, id: uuidV7(now.getTime()), company_id: companyId })),
      now,
    );
    for (const update of plan.updates) await this.types.update(tx, update.id, update.change, now);
  }
}
