import { Inject, Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { ATTACHMENT_VARIANTS, AttachmentKind, ErrorCode } from '@point/shared';
import type { Logger } from 'pino';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { StaffSessions } from '../rate-limit/staff-sessions.js';
import { StorageObjectMissing, StorageService } from '../storage/storage.service.js';
import { PublicMediaRules } from './attachment-registries.js';
import { Attachments } from './attachments.service.js';
import { type AttachmentVariant, variantObject } from './variant-object.js';

// The public media path (P8.PUB.05 · P8-RULE-04 · add-attachments-upload design D10): website images by a stable
// address, served only while a public field refers to them. The rate limit runs before this class (the guard of the
// route counts every request without a staff session), so a stream of 404s costs no database read past the limit.

/** The entity types whose live kind-2 rows the path may serve at all (P8-RULE-04); a type needs a registered rule to be public. */
const MEDIA_ENTITY_TYPES: readonly string[] = ['companies', 'employees', 'services', 'site'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PUBLIC_CACHE = 'public, max-age=86400';
export const STAFF_CACHE = 'private, max-age=3600';

export interface MediaHeaders {
  readonly 'Cache-Control': string;
  readonly ETag: string;
}

export type MediaAnswer =
  | { readonly kind: 'not_modified'; readonly headers: MediaHeaders }
  | {
      readonly kind: 'file';
      readonly headers: MediaHeaders;
      readonly mime: string;
      readonly length: number;
      readonly stream: Readable;
    };

/** Whether an `If-None-Match` value names `etag` (a list, weak validators and `*` as RFC 9110 reads them). */
export function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  return header
    .split(',')
    .map((value) => value.trim().replace(/^W\//, ''))
    .some((value) => value === etag || value === '*');
}

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class PublicMedia {
  constructor(
    private readonly attachments: Attachments,
    private readonly rules: PublicMediaRules,
    private readonly sessions: StaffSessions,
    private readonly storage: StorageService,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /**
   * Every refusal is the one 404: an unknown id, a staging, deleted, document or receipt row, a variant outside the
   * four, an image that is not public and no staff session. A conditional request is answered only after the public
   * check has passed again, so a replaced logo is 404 whatever the browser holds.
   */
  async serve(
    id: string,
    variant: string,
    request: { readonly cookie: string | undefined; readonly ifNoneMatch: string | undefined },
  ): Promise<MediaAnswer> {
    if (!UUID.test(id) || !isVariant(variant)) throw notFound();
    const row = await this.attachments.findLive(id);
    if (
      row === null ||
      row.kind !== AttachmentKind.IMAGE ||
      !MEDIA_ENTITY_TYPES.includes(row.entity_type)
    ) {
      throw notFound();
    }
    const etag = `"${id}-${variant}"`;
    const rule = this.rules.of(row.entity_type);
    if (rule !== undefined && (await rule.isPublic({ id, entity_id: row.entity_id }))) {
      const headers = { 'Cache-Control': PUBLIC_CACHE, ETag: etag };
      if (matchesEtag(request.ifNoneMatch, etag)) return { kind: 'not_modified', headers };
      return this.file(row, variant, headers);
    }
    if (!(await this.sessions.hasValidSession(request.cookie))) throw notFound();
    return this.file(row, variant, { 'Cache-Control': STAFF_CACHE, ETag: etag });
  }

  /** Streams the object of the variant (no redirect); an object missing from the bucket is a 404 and one `warn` line. */
  private async file(
    row: NonNullable<Awaited<ReturnType<Attachments['findLive']>>>,
    variant: AttachmentVariant,
    headers: MediaHeaders,
  ): Promise<MediaAnswer> {
    const { key, mime } = variantObject(row, variant);
    try {
      const info = await this.storage.head(key);
      if (info !== null) {
        return {
          kind: 'file',
          headers,
          mime,
          length: info.size_bytes,
          stream: await this.storage.getStream(key),
        };
      }
    } catch (error) {
      if (!(error instanceof StorageObjectMissing)) throw error;
    }
    this.log.warn({ attachment_id: row.id }, 'attachment.object_missing');
    throw notFound();
  }
}

function isVariant(value: string): value is AttachmentVariant {
  return (ATTACHMENT_VARIANTS as readonly string[]).includes(value);
}
