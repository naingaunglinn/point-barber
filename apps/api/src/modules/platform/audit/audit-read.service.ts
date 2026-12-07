import { Injectable } from '@nestjs/common';
import {
  type AuditEvent,
  type AuditEventList,
  type AuditEventListItem,
  type AuditListQuery,
  ErrorCode,
  auditEventListItemSchema,
  auditEventSchema,
  resolveAuditRange,
  todayMmt,
  toMmtIso,
} from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { UploaderNames } from '../attachments/uploader-names.js';
import { linkPath } from './audit-links.js';
import { AuditReadRepository, type AuditListRow } from './audit-read.repository.js';
import { changesOf, redactImage } from './audit-redaction.js';
import { AuditVisibility } from './audit-visibility.js';

// The audit log's two reads (add-audit-log-screen design D1 · D2 · D4 · D6 · P8.AUD.01 / 02). Reading writes no
// audit row and no event (D-AUD-02 · API-AUD-01). The caller's grants decide every row through one SQL predicate.

/** Whose eyes: the grant set of the request and the signed-in user (`me` of the own-row rule). */
export interface AuditCaller {
  readonly grants: GrantSet;
  readonly userId: string;
}

/** `related[]` is bounded like every list (CG-PERF-02): one request writes a handful of rows. */
const RELATED_LIMIT = 100;

@Injectable()
export class AuditReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: AuditReadRepository,
    private readonly names: UploaderNames,
    private readonly clock: Clock,
  ) {}

  async list(caller: AuditCaller, query: AuditListQuery): Promise<AuditEventList> {
    const range = resolveAuditRange(query, todayMmt(this.clock.now()));
    if (!range.ok) {
      if (range.code === 'range_too_long') {
        throw new ProblemException(ErrorCode.RANGE_TOO_LONG, 422, {
          context: { max_days: range.maxDays },
        });
      }
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'to', code: 'invalid_value' }],
      });
    }
    const cursorId = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    const visible = await this.visible(caller);
    const rows = await this.repository.page(
      this.prisma,
      {
        entityType: query.entity_type,
        entityId: query.entity_id,
        actorUserId: query.actor_user_id,
        branchIds: query.branch_id,
        sources: query.source,
        actionPrefix: query.action,
        requestId: query.request_id,
        from: range.from,
        to: range.to,
      },
      visible,
      cursorId,
      query.limit + 1,
    );
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.items(page),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  async get(caller: AuditCaller, id: string): Promise<AuditEvent> {
    const visible = await this.visible(caller);
    const row = await this.repository.one(this.prisma, id, visible);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const related =
      row.request_id === null
        ? []
        : await this.repository.related(
            this.prisma,
            row.request_id,
            row.id,
            visible,
            RELATED_LIMIT,
          );
    const before = redactImage(row.before_data);
    const after = redactImage(row.after_data);
    const [item] = await this.items([row]);
    return auditEventSchema.parse({
      ...item,
      changes: changesOf(row.entity_type, before, after),
      before_data: before,
      after_data: after,
      related: await this.items(related),
    });
  }

  private async visible(caller: AuditCaller): Promise<Prisma.Sql> {
    return AuditVisibility.predicate({
      grants: caller.grants,
      userId: caller.userId,
      salaryCategoryIds: await this.repository.salaryCategoryIds(this.prisma),
    });
  }

  private async items(rows: readonly AuditListRow[]): Promise<AuditEventListItem[]> {
    const userIds = rows.flatMap((row) => (row.actor_user_id === null ? [] : [row.actor_user_id]));
    const names = await this.names.of(userIds);
    return rows.map((row) =>
      auditEventListItemSchema.parse({
        id: row.id,
        occurred_at: toMmtIso(row.occurred_at),
        source: row.source,
        action: row.action,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        branch_id: row.branch_id,
        actor:
          row.actor_user_id === null
            ? null
            : { user_id: row.actor_user_id, display_name: names.get(row.actor_user_id) ?? '' },
        device_label: row.device_label,
        reason: row.reason,
        has_changes: row.has_changes,
        request_id: row.request_id,
        link_path: linkPath(row.entity_type, row.entity_id, { sale_id: row.image_sale_id }),
      }),
    );
  }
}
