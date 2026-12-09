import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AttachmentKind, type SettingKey } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  AttachmentPolicies,
  PublicMediaRules,
  SingleImageFields,
} from '../attachments/attachment-registries.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';

// What the website registers with the attachments module (add-website-management design D13 ·
// add-attachments-upload D8 · P8-RULE-03 / 04): the policy `site` kind 2, the two single-image fields and the
// public rule. The current file of a field is the file its setting names — not the newest live kind-2 row of
// the entity, which would make the share image replace the cover.

/** The site images: the registry field, the body member and the setting that holds the attachment id. */
export const SITE_IMAGES = {
  cover: {
    field: 'site_cover',
    member: 'site.cover_attachment_id',
    key: 'site.cover_attachment_id',
  },
  share: {
    field: 'site_share',
    member: 'site.share_image_attachment_id',
    key: 'site.share_image_attachment_id',
  },
} as const satisfies Record<string, { field: string; member: string; key: SettingKey }>;

/** `attachments.entity_type` of the site's images; `entity_id` is the company. */
export const SITE_ENTITY = 'site';

export interface WebsiteAttachmentReads {
  /** The one company (D-ORG-03); null before the base seed. */
  companyId(): Promise<string | null>;
  /** The attachment a site image setting names, read through `tx`; null when unset. */
  imageOf(tx: Tx, key: SettingKey): Promise<string | null>;
  /** The attachments the two site image settings name now (not inside a transaction). */
  publicImages(): Promise<readonly string[]>;
}

export function registerWebsiteAttachments(
  policies: AttachmentPolicies,
  fields: SingleImageFields,
  rules: PublicMediaRules,
  reads: WebsiteAttachmentReads,
): void {
  // Any signed-in staff member reads, and may ask to remove: the live file is always the current one of a field,
  // so the remove ends in 409 `attachment_in_use`, never 403. An id that is not the company is not found.
  const ofCompany = async (_caller: unknown, entityId: string) =>
    (await reads.companyId()) === entityId ? 'allow' : 'hidden';
  policies.register({
    entity_type: SITE_ENTITY,
    kind: AttachmentKind.IMAGE,
    read: ofCompany,
    remove: ofCompany,
  });
  for (const image of Object.values(SITE_IMAGES)) {
    fields.register({
      field: image.field,
      member: image.member,
      entity_type: SITE_ENTITY,
      current: (tx) => reads.imageOf(tx, image.key),
    });
  }
  rules.register({
    entity_type: SITE_ENTITY,
    isPublic: async (row) => (await reads.publicImages()).includes(row.id),
  });
}

@Injectable()
export class WebsiteAttachments implements OnModuleInit, WebsiteAttachmentReads {
  constructor(
    private readonly policies: AttachmentPolicies,
    private readonly fields: SingleImageFields,
    private readonly rules: PublicMediaRules,
    private readonly settings: SettingsRepository,
    private readonly company: CompanyOfSettings,
  ) {}

  onModuleInit(): void {
    registerWebsiteAttachments(this.policies, this.fields, this.rules, this);
  }

  companyId(): Promise<string | null> {
    return this.company.id();
  }

  async imageOf(tx: Tx, key: SettingKey): Promise<string | null> {
    const companyId = await this.company.id();
    if (companyId === null) return null;
    const value = await this.settings.companyValue(tx, companyId, key);
    return typeof value === 'string' ? value : null;
  }

  async publicImages(): Promise<readonly string[]> {
    const companyId = await this.company.id();
    if (companyId === null) return [];
    const keys = Object.values(SITE_IMAGES).map((image) => image.key);
    const rows = await this.settings.rowsOf(companyId, keys, null);
    return rows.flatMap((row) => (typeof row.value === 'string' ? [row.value] : []));
  }
}
