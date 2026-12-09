import { Injectable } from '@nestjs/common';

import { AttachmentKind, ErrorCode, STAGING_HOURS, businessDateOf } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { AppConfig } from '../../../common/config/config.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  type AttachmentRow,
  AttachmentsRepository,
  STAGING_ENTITY,
} from '../repositories/attachments.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';
import { SingleImageFields } from './attachment-registries.js';
import { publicMediaPath, publicMediaUrl } from './public-media-path.js';
import {
  type AttachmentVariant,
  objectKey,
  variantObject,
  type VariantSource,
} from './variant-object.js';

// Generated files (ADR-014 · P4-RULE-18 · add-walkin-visit-checkout design D10): the rows of objects
// the API rendered and stored itself — a receipt's PDF and PNG. Uploads (staging rows, policy table,
// image pipeline) are in attachment-uploads.ts and attachment-reads.ts. The caller passes the company:
// platform does not read the people tables.

export interface GeneratedFile {
  /** From newGeneratedKey — the id inside the storage key. */
  readonly id: string;
  readonly company_id: string;
  /** `sales` or `refunds` for a receipt. */
  readonly entity_type: string;
  readonly entity_id: string;
  readonly kind: number;
  readonly file_name: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  /** The key the object was stored under (StorageService.put) — from newGeneratedKey. */
  readonly storage_key: string;
  readonly uploaded_by_user_id: string;
}

export type { AttachmentRow };

/** What `link` moves the files into (add-attachments-upload design D7). */
export interface LinkTarget {
  readonly entity_type: string;
  readonly entity_id: string;
  /** The kinds the target accepts; a row of another kind is `type_not_allowed`. */
  readonly kinds: readonly number[];
  /** The most live files of these kinds the entity may hold; `too_many` only when given. */
  readonly max?: number;
}

const invalid = (attachmentId: string, reason: string) =>
  new ProblemException(ErrorCode.ATTACHMENT_INVALID, 422, {
    context: { attachment_id: attachmentId, reason },
  });

/** The signed-in user of the request: a call outside a request (a job) is refused (design D7). */
function callerOf(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined)
    throw new Error('Attachments: link and replace need a signed-in request');
  return userId;
}

@Injectable()
export class Attachments {
  constructor(
    private readonly repository: AttachmentsRepository,
    private readonly clock: Clock,
    private readonly config: AppConfig,
    private readonly companies: CompanyOfSettings,
    private readonly fields: SingleImageFields,
  ) {}

  /**
   * A new attachment id and the key to store its object under before the row exists:
   * `att/<yyyy>/<mm>/<id>/original.<ext>` (ADR-014), the month in Myanmar Time. An export file takes the
   * prefix `exports` instead (add-data-export D4).
   */
  newGeneratedKey(
    ext: string,
    prefix: 'att' | 'exports' = 'att',
  ): { id: string; storage_key: string } {
    const now = this.clock.now();
    const id = uuidV7(now.getTime());
    const [year, month] = businessDateOf(now).split('-');
    return { id, storage_key: `${prefix}/${year ?? ''}/${month ?? ''}/${id}/original.${ext}` };
  }

  /** One row for an object already in storage, inside the caller's transaction. */
  storeGenerated(tx: Tx, file: GeneratedFile): Promise<AttachmentRow> {
    return this.repository.insert(tx, { ...file, uploaded_at: this.clock.now() });
  }

  /**
   * The non-deleted row with that id, or null when there is none or it is soft-deleted (add-company-profile
   * design D7 · add-attachments-upload design D1). It checks no read right: it is for server code that
   * asks for a row it already knows, such as the receipt's logo.
   */
  findLive(id: string): Promise<AttachmentRow | null> {
    return this.repository.findLive(id);
  }

  /** `/api/v1/public/media/<id>/<variant>` — what `logo_url`, `photo_url` and `image_url` hold (P8-RULE-04). */
  publicMediaPath(attachmentId: string, variant: AttachmentVariant = 'original'): string {
    return publicMediaPath(attachmentId, variant);
  }

  /** The same path under `SITE_ORIGIN`, for an Open Graph image. */
  publicMediaUrl(attachmentId: string, variant: AttachmentVariant = 'original'): string {
    return publicMediaUrl(this.config.env.SITE_ORIGIN, attachmentId, variant);
  }

  /** The key of a variant object of a row (`original` is the row's own key). */
  objectKey(row: VariantSource, variant: AttachmentVariant): string {
    return objectKey(row, variant);
  }

  /**
   * The object and content type that answer a variant of a row held by server code — the same rule
   * as the signed link and the public path (AT3). Checks no read right; use the returned `mime`.
   */
  variantObject(row: VariantSource, variant: AttachmentVariant): { key: string; mime: string } {
    return variantObject(row, variant);
  }

  /**
   * The live rows of one `(entity_type, kind)`, newest first (`uploaded_at`, then `id`, descending), at most
   * `LIST_MAX`: the list of an entity's own files (P8.DOC.01). It checks no read right — the caller's rule does.
   */
  liveOfKind(entityType: string, entityId: string, kind: number): Promise<AttachmentRow[]> {
    return this.repository.liveOfEntity(entityType, entityId, kind);
  }

  /** The live rows of an entity (PDF before PNG); inside a transaction, through it. */
  findGenerated(entityType: string, entityId: string): Promise<AttachmentRow[]> {
    return this.repository.liveOf(entityType, entityId);
  }

  /**
   * Re-points the caller's own fresh staging files at an entity, inside the caller's transaction (P8-RULE-03 ·
   * add-attachments-upload design D7 · API-IDEM-06): the entity's advisory lock `att:<type>:<id>` first, then the
   * rows `FOR UPDATE` in id order, then the checks in the order of the spec and of `ids`; the first failing id
   * throws 422 `attachment_invalid` and nothing is moved. Returns the ids it moved, in the order of `ids`; an id
   * that already belongs to the entity is skipped, so a caller that audits each file audits what changed.
   * Writes no audit row: the owning endpoint's own row is the record.
   */
  async link(tx: Tx, ids: readonly string[], target: LinkTarget): Promise<string[]> {
    const userId = callerOf();
    await this.repository.lockEntity(tx, target.entity_type, target.entity_id);
    const companyId = await this.companies.id();
    if (companyId === null) throw new Error('Attachments: the company does not exist yet');
    const rows = new Map(
      (await this.repository.lockByIds(tx, ids, companyId)).map((row) => [row.id, row]),
    );
    const now = this.clock.now().getTime();
    const held =
      target.max === undefined
        ? 0
        : await this.repository.liveCount(tx, target.entity_type, target.entity_id, target.kinds);
    const moving: string[] = [];
    for (const id of ids) {
      const row = rows.get(id);
      if (row === undefined || row.deleted_at !== null) throw invalid(id, 'not_found');
      if (row.entity_type === target.entity_type && row.entity_id === target.entity_id) continue;
      if (moving.includes(id)) continue;
      if (row.entity_type !== STAGING_ENTITY) throw invalid(id, 'already_linked');
      if (row.entity_id !== userId) throw invalid(id, 'not_yours');
      if (now - row.uploaded_at.getTime() >= STAGING_HOURS * 3_600_000)
        throw invalid(id, 'expired');
      if (!target.kinds.includes(row.kind)) throw invalid(id, 'type_not_allowed');
      if (target.max !== undefined && held + moving.length + 1 > target.max) {
        throw invalid(id, 'too_many');
      }
      moving.push(id);
    }
    if (moving.length > 0) {
      await this.repository.repoint(tx, moving, target.entity_type, target.entity_id);
    }
    return moving;
  }

  /**
   * Swaps the file of a single-image field (P8-RULE-03 · design D7): `newId` is linked as kind 2 with no `max`
   * and the previous file is soft-deleted by the system (`deleted_by_user_id` NULL). `null` removes the current
   * file; the file that is already current is a no-op; a failed check leaves the previous file in place. The
   * entity's lock is taken before `current()` is read, so two replaces run one after the other.
   */
  async replace(
    tx: Tx,
    target: { readonly entity_type: string; readonly entity_id: string },
    field: string,
    newId: string | null,
  ): Promise<void> {
    callerOf();
    const registered = this.fields.of(field);
    if (registered === undefined || registered.entity_type !== target.entity_type) {
      throw new Error(
        `Attachments.replace: "${field}" is not a single-image field of ${target.entity_type}`,
      );
    }
    await this.repository.lockEntity(tx, target.entity_type, target.entity_id);
    const current = await registered.current(tx, target.entity_id);
    if (newId === current) return;
    if (newId !== null) await this.link(tx, [newId], { ...target, kinds: [2] });
    if (current !== null) await this.repository.markDeleted(tx, current, null, this.clock.now());
  }

  /**
   * The system removal of linked images of one entity, inside the caller's transaction (change-home-page-design
   * design D4 — the gallery photos a save leaves out): the entity's lock first, then the rows `FOR UPDATE`; each
   * live image row (kind 2) of `(entity_type, entity_id)` among `ids` is soft-deleted with `deleted_at` = the
   * clock and `deleted_by_user_id` NULL (`attachments_deleted_chk`), as `replace` retires a file. An id that is
   * unknown, already removed, of another entity or not an image is skipped, so a repeated call is a no-op.
   * Returns the ids it removed, in the order of `ids`. It checks no remove policy and writes no audit row: the
   * caller's own audit row is the record. Needs no signed-in request.
   */
  async removeLinked(
    tx: Tx,
    target: {
      readonly entity_type: string;
      readonly entity_id: string;
      readonly ids: readonly string[];
    },
  ): Promise<string[]> {
    if (target.ids.length === 0) return [];
    await this.repository.lockEntity(tx, target.entity_type, target.entity_id);
    const companyId = await this.companies.id();
    if (companyId === null) throw new Error('Attachments: the company does not exist yet');
    const rows = new Map(
      (await this.repository.lockByIds(tx, target.ids, companyId)).map((row) => [row.id, row]),
    );
    const now = this.clock.now();
    const removed: string[] = [];
    for (const id of target.ids) {
      const row = rows.get(id);
      if (
        row === undefined ||
        row.deleted_at !== null ||
        row.entity_type !== target.entity_type ||
        row.entity_id !== target.entity_id ||
        row.kind !== AttachmentKind.IMAGE ||
        removed.includes(id)
      ) {
        continue;
      }
      await this.repository.markDeleted(tx, id, null, now);
      removed.push(id);
    }
    return removed;
  }
}
