import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// Table `notification_types` (DB Part 8), written only by `platform` (add-notifications-inbox design D1
// · D3): the sync from the catalogue file reads, inserts and updates it; the emit reads one row.

export interface NotificationTypeRow {
  readonly id: string;
  readonly code: string;
  readonly category: number;
  readonly is_mandatory: boolean;
  readonly enabled: boolean;
  readonly default_recipient_rule: number;
  readonly archived_at: Date | null;
}

export interface NotificationTypeInsert {
  readonly id: string;
  readonly company_id: string;
  readonly code: string;
  readonly category: number;
  readonly is_mandatory: boolean;
  readonly enabled: boolean;
  readonly default_recipient_rule: number;
}

export type NotificationTypeChange = Partial<
  Pick<
    NotificationTypeRow,
    'category' | 'is_mandatory' | 'enabled' | 'default_recipient_rule' | 'archived_at'
  >
>;

/** A live type as the screen lists it: the sync's row with its `updated_at` (P8.NTT.01). */
export interface NotificationTypeListRow extends NotificationTypeRow {
  readonly updated_at: Date;
}

const SELECT = {
  id: true,
  code: true,
  category: true,
  is_mandatory: true,
  enabled: true,
  default_recipient_rule: true,
  archived_at: true,
} as const;

@Injectable()
export class NotificationTypesRepository {
  /** Every row of the company, archived ones too (the sync restores a code that comes back). */
  forCompany(tx: Tx, companyId: string): Promise<NotificationTypeRow[]> {
    return tx.notification_types.findMany({ where: { company_id: companyId }, select: SELECT });
  }

  findByCode(tx: Tx, companyId: string, code: string): Promise<NotificationTypeRow | null> {
    return tx.notification_types.findUnique({
      where: { company_id_code: { company_id: companyId, code } },
      select: SELECT,
    });
  }

  async insert(tx: Tx, rows: readonly NotificationTypeInsert[], now: Date): Promise<void> {
    await tx.notification_types.createMany({
      data: rows.map((row) => ({ ...row, created_at: now, updated_at: now })),
    });
  }

  async update(tx: Tx, id: string, change: NotificationTypeChange, now: Date): Promise<void> {
    await tx.notification_types.update({ where: { id }, data: { ...change, updated_at: now } });
  }

  /** The non-archived types of the company, by category and then code; `categories` filters (P8.NTT.01). */
  listLive(
    tx: Tx,
    companyId: string,
    categories: readonly number[] | undefined,
  ): Promise<NotificationTypeListRow[]> {
    return tx.notification_types.findMany({
      where: {
        company_id: companyId,
        archived_at: null,
        ...(categories === undefined ? {} : { category: { in: [...categories] } }),
      },
      select: { ...SELECT, updated_at: true },
      orderBy: [{ category: 'asc' }, { code: 'asc' }],
    });
  }

  /** One non-archived type, locked until the transaction ends (the switch checks `updated_at` after it). */
  async lockLiveByCode(
    tx: Tx,
    companyId: string,
    code: string,
  ): Promise<NotificationTypeListRow | undefined> {
    const rows = await tx.$queryRaw<NotificationTypeListRow[]>`
      SELECT id::text AS id, code, category::int AS category, is_mandatory, enabled,
             default_recipient_rule::int AS default_recipient_rule, archived_at, updated_at
        FROM notification_types
       WHERE company_id = ${companyId}::uuid AND code = ${code} AND archived_at IS NULL
         FOR UPDATE`;
    return rows[0];
  }

  /** Switches the type and returns its new `updated_at`. */
  async setEnabled(
    tx: Tx,
    id: string,
    enabled: boolean,
    now: Date,
  ): Promise<NotificationTypeListRow> {
    return tx.notification_types.update({
      where: { id },
      data: { enabled, updated_at: now },
      select: { ...SELECT, updated_at: true },
    });
  }
}
