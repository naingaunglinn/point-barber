import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { LIST_MAX } from '../../../common/limits.js';

/** `entity_type` of a staging row: the file is the uploader's own until an owner links it (P8-RULE-03). */
export const STAGING_ENTITY = 'uploads';

// The attachments table (Part 8 — the platform module owns it; F-P8-05 polymorphic rows): the generated
// receipt files (add-walkin-visit-checkout) and the staging rows of an upload (add-attachments-upload).
// Every read names its columns (CG-DB-06); a list ends in `take = LIST_MAX` (CG-PERF-02).

export interface AttachmentRow {
  readonly id: string;
  readonly entity_type: string;
  readonly entity_id: string;
  readonly kind: number;
  readonly storage_key: string;
  readonly file_name: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly uploaded_by_user_id: string;
  readonly uploaded_at: Date;
  /** The stored original's pixels; both NULL for every file that is not a measured image (AT8). */
  readonly image_width: number | null;
  readonly image_height: number | null;
  /** Set on a removed row (P8.ATT.05); a purge or a replacement leaves `deleted_by_user_id` NULL. */
  readonly deleted_at: Date | null;
  readonly deleted_by_user_id: string | null;
}

export interface NewAttachment {
  readonly id: string;
  readonly company_id: string;
  readonly entity_type: string;
  readonly entity_id: string;
  readonly kind: number;
  readonly storage_key: string;
  readonly file_name: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly uploaded_by_user_id: string;
  readonly uploaded_at: Date;
  readonly image_width?: number | null;
  readonly image_height?: number | null;
}

/** The staging row of an upload: the uploader's own, so `entity_id` is the user and is not passed. */
export type NewStaging = Omit<NewAttachment, 'entity_type' | 'entity_id'>;

const SELECT = {
  id: true,
  entity_type: true,
  entity_id: true,
  kind: true,
  storage_key: true,
  file_name: true,
  mime_type: true,
  size_bytes: true,
  uploaded_by_user_id: true,
  uploaded_at: true,
  image_width: true,
  image_height: true,
  deleted_at: true,
  deleted_by_user_id: true,
} as const;

const toRow = <T extends { size_bytes: bigint }>(row: T) => ({
  ...row,
  size_bytes: Number(row.size_bytes),
});

@Injectable()
export class AttachmentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  async insert(tx: Tx, row: NewAttachment): Promise<AttachmentRow> {
    const created = await tx.attachments.create({
      data: { ...row, size_bytes: BigInt(row.size_bytes) },
      select: SELECT,
    });
    return toRow(created);
  }

  /** The row of a new upload, inside the caller's transaction (no bucket call runs in it, CG-DB-10). */
  insertStaging(tx: Tx, row: NewStaging): Promise<AttachmentRow> {
    return this.insert(tx, {
      ...row,
      entity_type: STAGING_ENTITY,
      entity_id: row.uploaded_by_user_id,
    });
  }

  /** The live (not deleted) rows of one entity, ordered by MIME type then id. */
  async liveOf(entityType: string, entityId: string): Promise<AttachmentRow[]> {
    const rows = await this.db.attachments.findMany({
      where: { entity_type: entityType, entity_id: entityId, deleted_at: null },
      orderBy: [{ mime_type: 'asc' }, { id: 'asc' }],
      select: SELECT,
    });
    return rows.map(toRow);
  }

  /** The newest live rows of an entity (of one `kind` when given), at most `LIST_MAX` (P8.ATT.02 · P8.DOC.01). */
  async liveOfEntity(
    entityType: string,
    entityId: string,
    kind?: number,
  ): Promise<AttachmentRow[]> {
    const rows = await this.db.attachments.findMany({
      where: {
        entity_type: entityType,
        entity_id: entityId,
        deleted_at: null,
        ...(kind === undefined ? {} : { kind }),
      },
      orderBy: [{ uploaded_at: 'desc' }, { id: 'desc' }],
      take: LIST_MAX,
      select: SELECT,
    });
    return rows.map(toRow);
  }

  /** A user's own live staging rows, newest first, at most `LIST_MAX`. */
  stagingOf(userId: string): Promise<AttachmentRow[]> {
    return this.liveOfEntity(STAGING_ENTITY, userId);
  }

  /** One live (not deleted) row by id; null when there is none (add-company-profile design D7). */
  async findLive(id: string): Promise<AttachmentRow | null> {
    const row = await this.db.attachments.findFirst({
      where: { id, deleted_at: null },
      select: SELECT,
    });
    return row === null ? null : toRow(row);
  }

  /** Soft delete (D-DAT-05): `by` null is the system (a replacement, the purge). */
  async markDeleted(tx: Tx, id: string, by: string | null, at: Date): Promise<void> {
    await tx.attachments.update({
      where: { id },
      data: { deleted_at: at, deleted_by_user_id: by },
    });
  }

  /**
   * exports.purge step 1 (design D5): one statement soft-deletes every live export file uploaded before
   * `cutoff` as the system (`deleted_by_user_id` NULL) and returns what it touched.
   */
  async softDeleteExportsBefore(cutoff: Date, at: Date): Promise<number> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE attachments SET deleted_at = ${at}, deleted_by_user_id = NULL
      WHERE entity_type = 'exports' AND deleted_at IS NULL AND uploaded_at < ${cutoff}
      RETURNING id`;
    return rows.length;
  }

  /**
   * exports.purge step 2: the objects of export files the system soft-deleted since `since` — the ones just
   * removed and those whose object delete failed earlier — a page after `afterId`, in id order.
   */
  systemDeletedExportKeys(
    since: Date,
    afterId: string | null,
    take: number,
  ): Promise<{ id: string; storage_key: string }[]> {
    return this.db.attachments.findMany({
      where: {
        entity_type: 'exports',
        deleted_by_user_id: null,
        deleted_at: { gte: since },
        ...(afterId === null ? {} : { id: { gt: afterId } }),
      },
      orderBy: { id: 'asc' },
      take,
      select: { id: true, storage_key: true },
    });
  }

  /**
   * uploads.purge step 1 (design D11): every live staging row uploaded before `cutoff` is soft-deleted as the
   * system (`deleted_by_user_id` NULL); returns how many.
   */
  async softDeleteStagingBefore(cutoff: Date, at: Date): Promise<number> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE attachments SET deleted_at = ${at}, deleted_by_user_id = NULL
      WHERE entity_type = ${STAGING_ENTITY} AND deleted_at IS NULL AND uploaded_at < ${cutoff}
      RETURNING id`;
    return rows.length;
  }

  /**
   * uploads.purge step 2: the rows soft-deleted since `since` (a recovered row has no `deleted_at` and is not
   * here), a page after `afterId` in id order.
   */
  deletedSince(
    since: Date,
    afterId: string | null,
    take: number,
  ): Promise<{ id: string; storage_key: string }[]> {
    return this.db.attachments.findMany({
      where: {
        deleted_at: { gte: since },
        ...(afterId === null ? {} : { id: { gt: afterId } }),
      },
      orderBy: { id: 'asc' },
      take,
      select: { id: true, storage_key: true },
    });
  }

  /**
   * `att:<entity_type>:<entity_id>` — exclusive, held to commit (add-attachments-upload design D7 · CG-DB-08 ·
   * API-IDEM-06): the files of one entity change one writer at a time, so a count against a limit is never stale.
   */
  async lockEntity(tx: Tx, entityType: string, entityId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`att:${entityType}:${entityId}`}, 0))`;
  }

  /**
   * Locks the rows of the ids that belong to the company, in id order (`ORDER BY id` orders the row locks: the
   * order of the parameter array does not), and returns them with deleted rows included, by id (design D7).
   */
  async lockByIds(tx: Tx, ids: readonly string[], companyId: string): Promise<AttachmentRow[]> {
    if (ids.length === 0) return [];
    await tx.$queryRaw`SELECT id FROM attachments WHERE id = ANY(${[...ids]}::uuid[]) AND company_id = ${companyId}::uuid ORDER BY id FOR UPDATE`;
    const rows = await tx.attachments.findMany({
      where: { id: { in: [...ids] }, company_id: companyId },
      select: SELECT,
    });
    return rows.map(toRow);
  }

  /** Locks one row of any state, `FOR UPDATE`, and returns it; null when there is none (P8.ATT.05 step 0). */
  async lockOne(tx: Tx, id: string): Promise<AttachmentRow | null> {
    const locked = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM attachments WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) return null;
    const row = await tx.attachments.findUnique({ where: { id }, select: SELECT });
    return row === null ? null : toRow(row);
  }

  /** The live rows of the entity of one of the kinds — what `max` of `link` is counted against. */
  liveCount(
    tx: Tx,
    entityType: string,
    entityId: string,
    kinds: readonly number[],
  ): Promise<number> {
    return tx.attachments.count({
      where: {
        entity_type: entityType,
        entity_id: entityId,
        deleted_at: null,
        kind: { in: [...kinds] },
      },
    });
  }

  /** Points the rows at their entity: `staging` is false from now on, `expires_at` is computed and so null. */
  async repoint(
    tx: Tx,
    ids: readonly string[],
    entityType: string,
    entityId: string,
  ): Promise<void> {
    await tx.attachments.updateMany({
      where: { id: { in: [...ids] } },
      data: { entity_type: entityType, entity_id: entityId },
    });
  }

  /** The id of the one live kind-2 row of the entity — the current file of a `companies` / `employees` image. */
  async currentImage(tx: Tx, entityType: string, entityId: string): Promise<string | null> {
    const row = await tx.attachments.findFirst({
      where: { entity_type: entityType, entity_id: entityId, kind: 2, deleted_at: null },
      orderBy: [{ uploaded_at: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    return row?.id ?? null;
  }

  /** The branch of a sale or of a refund's sale — what the receipt files of a system type are read by. */
  async branchOfSystemFile(tx: Tx, entityType: string, entityId: string): Promise<string | null> {
    if (entityType === 'sales') {
      const sale = await tx.sales.findUnique({
        where: { id: entityId },
        select: { branch_id: true },
      });
      return sale?.branch_id ?? null;
    }
    const refund = await tx.refunds.findUnique({
      where: { id: entityId },
      select: { branch_id: true },
    });
    return refund?.branch_id ?? null;
  }

  /** Who requested an export. */
  async exportRequester(tx: Tx, exportId: string): Promise<string | null> {
    const row = await tx.exports.findUnique({
      where: { id: exportId },
      select: { requested_by_user_id: true },
    });
    return row?.requested_by_user_id ?? null;
  }

  /** `receipt:<entity_id>` — exclusive, held to commit (CG-DB-08 · design D10). */
  async lockReceiptFiles(tx: Tx, entityId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`receipt:${entityId}`}, 0))`;
  }
}
