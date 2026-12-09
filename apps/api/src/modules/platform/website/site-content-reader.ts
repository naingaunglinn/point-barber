import { Inject, Injectable } from '@nestjs/common';
import {
  AttachmentKind,
  SETTINGS,
  type SettingKey,
  type SiteContent,
  galleryWriteSchema,
  settingEntry,
  siteContentSchema,
  toMmtIsoMillis,
} from '@point/shared';
import type { Logger } from 'pino';

import { AppConfig } from '../../../common/config/config.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { Attachments } from '../attachments/attachments.service.js';
import { publicMediaPath } from '../attachments/public-media-path.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';
import { type StoredSetting, resolveSetting } from '../settings/resolve.js';
import { wellFormedRows } from '../settings/well-formed.js';
import { WebsitePeople } from './website-people.js';

// The thirteen `site.*` keys as one `SiteContent` (P8.WEB.01 / 02 · P8-RULE-11 · add-website-management
// design D4 · change-home-page-design design D3 / D6): each key's row or its Part 8 §17 default, the newest
// row's `updated_at` / `updated_by`, `site_origin` and `live_within_seconds`. The About image and the gallery
// are mapped through `publicMediaPath` for the live image rows of the `site` entity; the cover and the share
// image stay null until add-website-management part A6 maps them.

/** "Live on the website within a few seconds" (P8-RULE-11): the number the form shows. */
export const LIVE_WITHIN_SECONDS = 10;

const SITE_KEYS = SETTINGS.map((entry) => entry.key).filter((key) => key.startsWith('site.'));

/** A live image row of the `site` entity: what the public payload adds to the path (P8.PUB.01 v1.8). */
export interface LiveImage {
  readonly width: number | null;
  readonly height: number | null;
}

/** The newest row of a set (`updated_at`, then id), or undefined for none. */
export function newestSetting(rows: readonly StoredSetting[]): StoredSetting | undefined {
  return rows.reduce<StoredSetting | undefined>(
    (newest, row) => (newest === undefined || row.updated_at > newest.updated_at ? row : newest),
    undefined,
  );
}

/** The user ids a `SiteContent` names: the writer of the newest row. */
export function siteContentUserIds(rows: readonly StoredSetting[]): string[] {
  const newest = newestSetting(rows);
  return newest === undefined ? [] : [newest.updated_by_user_id];
}

/** Pure: the content of `rows` (the stored `site.*` rows, any order) — the unit under test of task 5.1. */
export function siteContentOf(
  rows: readonly StoredSetting[],
  options: {
    readonly siteOrigin: string;
    readonly names: ReadonlyMap<string, string>;
    /** The live image rows of the `site` entity by id; an id that is not here is not live (D6). */
    readonly images?: ReadonlyMap<string, LiveImage>;
  },
): SiteContent {
  const value = (key: SettingKey): unknown => resolveSetting(settingEntry(key), rows).effective;
  const newest = newestSetting(rows);
  const images = options.images ?? new Map<string, LiveImage>();
  const aboutId = value('site.about_attachment_id');
  const gallery = galleryWriteSchema.parse(value('site.gallery'));
  return siteContentSchema.parse({
    hero_title: value('site.hero_title'),
    hero_subtitle: value('site.hero_subtitle'),
    cover_image: null,
    share_image: null,
    seo_title: value('site.seo_title'),
    seo_description: value('site.seo_description'),
    announcement: value('site.announcement'),
    show_prices: value('site.show_prices'),
    show_barbers: value('site.show_barbers'),
    about_title: value('site.about_title'),
    about_text: value('site.about_text'),
    about_image:
      typeof aboutId === 'string' && images.has(aboutId)
        ? { attachment_id: aboutId, url: publicMediaPath(aboutId) }
        : null,
    gallery: gallery
      .filter((item) => images.has(item.attachment_id))
      .map((item) => ({ ...item, url: publicMediaPath(item.attachment_id) })),
    site_origin: options.siteOrigin,
    updated_at: newest === undefined ? null : toMmtIsoMillis(newest.updated_at),
    updated_by:
      newest === undefined
        ? null
        : {
            user_id: newest.updated_by_user_id,
            display_name: options.names.get(newest.updated_by_user_id) ?? '',
          },
    live_within_seconds: LIVE_WITHIN_SECONDS,
  });
}

@Injectable()
export class SiteContentReader {
  constructor(
    private readonly settings: SettingsRepository,
    private readonly company: CompanyOfSettings,
    private readonly people: WebsitePeople,
    private readonly config: AppConfig,
    private readonly attachments: Attachments,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async read(): Promise<SiteContent> {
    return (await this.readWithImages()).content;
  }

  /** The content and the live image rows behind its About image and gallery (the public payload needs the pixels). */
  async readWithImages(): Promise<{
    content: SiteContent;
    images: ReadonlyMap<string, LiveImage>;
  }> {
    const companyId = await this.company.id();
    const rows =
      companyId === null
        ? []
        : wellFormedRows(await this.settings.rowsOf(companyId, SITE_KEYS, null), this.log);
    const images =
      companyId === null ? new Map<string, LiveImage>() : await this.liveImages(companyId, rows);
    const content = siteContentOf(rows, {
      siteOrigin: this.config.env.SITE_ORIGIN,
      names: await this.people.userDisplayNames(siteContentUserIds(rows)),
      images,
    });
    return { content, images };
  }

  /** One query for the live image rows of the `site` entity, only when an image is stored (D6). */
  private async liveImages(
    companyId: string,
    rows: readonly StoredSetting[],
  ): Promise<ReadonlyMap<string, LiveImage>> {
    const stored = (key: SettingKey): unknown => resolveSetting(settingEntry(key), rows).effective;
    if (
      stored('site.about_attachment_id') === null &&
      galleryWriteSchema.parse(stored('site.gallery')).length === 0
    ) {
      return new Map();
    }
    const live = await this.attachments.findGenerated('site', companyId);
    return new Map(
      live
        .filter((row) => row.kind === AttachmentKind.IMAGE)
        .map((row) => [row.id, { width: row.image_width, height: row.image_height }]),
    );
  }
}
