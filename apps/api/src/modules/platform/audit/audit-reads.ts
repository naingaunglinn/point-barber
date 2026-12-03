import { Injectable } from '@nestjs/common';
import { AuditSource } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// `AuditReads.insertActor` — who inserted a row, read from the audit row the database trigger wrote for its
// INSERT (source 2, `action` INSERT — D-AUD-02). A sale without a visit has no creator column: its creator is
// this user (P4-RULE-03 · add-product-lines design D1). Served by the index (entity_type, entity_id,
// occurred_at); the oldest row is the insert.
@Injectable()
export class AuditReads {
  /** The `actor_user_id` of the oldest trigger INSERT row of the entity; null when there is none. */
  async insertActor(db: Tx, entityType: string, entityId: string): Promise<string | null> {
    const row = await db.audit_events.findFirst({
      where: {
        entity_type: entityType,
        entity_id: entityId,
        source: AuditSource.DB_TRIGGER,
        action: 'INSERT',
      },
      orderBy: { occurred_at: 'asc' },
      select: { actor_user_id: true },
    });
    return row?.actor_user_id ?? null;
  }

  /**
   * The `after_data` of the oldest application audit row (source 1) of the entity with `action`; null when
   * there is none (add-commission-plans task 3.10: `closed_previous` of a `commission.assign` row).
   */
  async appAfterImage(
    db: Tx,
    entityType: string,
    entityId: string,
    action: string,
  ): Promise<Readonly<Record<string, unknown>> | null> {
    const row = await db.audit_events.findFirst({
      where: { entity_type: entityType, entity_id: entityId, source: AuditSource.APP, action },
      orderBy: { occurred_at: 'asc' },
      select: { after_data: true },
    });
    const image = row?.after_data;
    return typeof image === 'object' && image !== null && !Array.isArray(image)
      ? (image as Record<string, unknown>)
      : null;
  }
}
