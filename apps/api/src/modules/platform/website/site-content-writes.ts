import { Inject, Injectable } from '@nestjs/common';
import {
  COMPANY_ROOM,
  ErrorCode,
  type FieldError,
  type SettingKey,
  type SiteContent as SiteContentView,
  type SiteContentWriteBody,
  isZawgyi,
  settingEntry,
  todayMmt,
} from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { Audit } from '../audit/audit.service.js';
import { Attachments } from '../attachments/attachments.service.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import { CompanyOfSettings } from '../settings/ports.js';
import { resolveSetting, sameValue } from '../settings/resolve.js';
import { wellFormedRows } from '../settings/well-formed.js';
import { SiteContent, type SiteTag } from './site-content.js';
import { SiteContentReader, newestSetting } from './site-content-reader.js';
import { SITE_ENTITY, SITE_IMAGES } from './website-attachments.js';
import { WebsiteDirectory } from './website-ports.js';

// P8.WEB.02 — the whole site content in one PUT (P8-RULE-11 · P8-RULE-19 · owner WM2 ★ · add-website-management
// design D4). In one transaction: the company's `site.*` rows are locked, a stale `expected_updated_at` is refused,
// the announcement's dates are checked when it changed, each key is compared with its effective value, the two
// images go through `Attachments.replace`, every changed key is upserted (the trigger writes its history), the
// revalidation tags of what changed are queued, one audit row lists the changed keys, and `settings.changed` is
// collected per key. A body equal to the stored values writes nothing.

export const WEBSITE_CONTENT_UPDATE = 'website.content_update';

/** The body members that hold Myanmar or English text, with their form field path (API-SHAPE-05). */
function textFields(body: SiteContentWriteBody): { field: string; text: string | null }[] {
  const pair = (name: string, value: { mm: string; en: string | null } | null | undefined) =>
    value === null || value === undefined
      ? []
      : [
          { field: `${name}.mm`, text: value.mm },
          { field: `${name}.en`, text: value.en },
        ];
  return [
    ...pair('hero_title', body.hero_title),
    ...pair('hero_subtitle', body.hero_subtitle),
    ...pair('seo_title', body.seo_title),
    ...pair('seo_description', body.seo_description),
    ...(body.announcement === null
      ? []
      : [
          { field: 'announcement.text_mm', text: body.announcement.text_mm },
          { field: 'announcement.text_en', text: body.announcement.text_en ?? null },
        ]),
  ];
}

interface Announcement {
  readonly text_mm: string;
  readonly text_en: string | null;
  readonly start_date: string;
  readonly end_date: string;
}

/** The announcement as stored: an absent or blank English text is null. */
function announcementOf(value: SiteContentWriteBody['announcement']): Announcement | null {
  if (value === null) return null;
  const textEn = value.text_en ?? null;
  return {
    text_mm: value.text_mm,
    text_en: textEn === '' ? null : textEn,
    start_date: value.start_date,
    end_date: value.end_date,
  };
}

/** What a stored announcement value normalises to, so a form that sends back what it read is unchanged. */
function storedAnnouncement(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const text = (value as { text_en?: unknown }).text_en;
  return { ...value, text_en: text === undefined || text === '' ? null : text };
}

/** The date rules of an announcement that changed (owner WM2 ★), as field errors on its date members. */
function announcementProblems(value: Announcement, today: string): FieldError[] {
  const errors: FieldError[] = [];
  if (value.end_date < value.start_date) {
    errors.push({ field: 'announcement.end_date', code: ErrorCode.END_BEFORE_START });
  }
  if (value.end_date < today) {
    errors.push({
      field: 'announcement.end_date',
      code: 'too_small',
      params: { minimum: today },
    });
  }
  return errors;
}

@Injectable()
export class SiteContentWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly settings: SettingsRepository,
    private readonly company: CompanyOfSettings,
    private readonly attachments: Attachments,
    private readonly reader: SiteContentReader,
    private readonly directory: WebsiteDirectory,
    private readonly site: SiteContent,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async save(body: SiteContentWriteBody): Promise<SiteContentView> {
    const actor = RequestContext.current()?.user_id;
    if (actor === undefined) throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
    const zawgyi = textFields(body)
      .filter(({ text }) => text !== null && isZawgyi(text))
      .map(({ field }): FieldError => ({ field, code: ErrorCode.ZAWGYI_TEXT }));
    if (zawgyi.length > 0) {
      throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors: zawgyi });
    }
    return this.runner.run(async (tx) => {
      const companyId = await this.company.id();
      if (companyId === null) throw new Error('site content save before the base seed');
      const rows = wellFormedRows(await this.settings.lockSiteRows(tx, companyId), this.log);
      const newest = newestSetting(rows);
      const expected = body.expected_updated_at;
      if (
        expected !== undefined &&
        expected !== null &&
        newest !== undefined &&
        new Date(expected).getTime() < newest.updated_at.getTime()
      ) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      const effective = (key: SettingKey): unknown =>
        resolveSetting(settingEntry(key), rows).effective;
      const announcement = announcementOf(body.announcement);
      const wanted: [SettingKey, unknown][] = [
        ['site.hero_title', body.hero_title],
        ['site.hero_subtitle', body.hero_subtitle],
        ['site.cover_attachment_id', body.cover_attachment_id],
        ['site.share_image_attachment_id', body.share_image_attachment_id],
        ['site.seo_title', body.seo_title],
        ['site.seo_description', body.seo_description],
        ['site.announcement', announcement],
        ['site.show_prices', body.show_prices],
        ['site.show_barbers', body.show_barbers],
      ];
      const changed = wanted.filter(([key, value]) => {
        const stored = effective(key);
        return !sameValue(key === 'site.announcement' ? storedAnnouncement(stored) : stored, value);
      });
      if (changed.length === 0) {
        this.audit.skip();
        return this.reader.read();
      }
      const now = this.clock.now();
      if (changed.some(([key]) => key === 'site.announcement') && announcement !== null) {
        const errors = announcementProblems(announcement, todayMmt(now));
        if (errors.length > 0) throw new ProblemException(ErrorCode.VALIDATION, 400, { errors });
      }
      for (const image of Object.values(SITE_IMAGES)) {
        const change = changed.find(([key]) => key === image.key);
        if (change === undefined) continue;
        const id = typeof change[1] === 'string' ? change[1] : null;
        await this.attachments.replace(
          tx,
          { entity_type: SITE_ENTITY, entity_id: companyId },
          image.field,
          id,
        );
      }
      for (const [key, value] of changed) {
        await this.settings.upsert(tx, {
          id: uuidV7(now.getTime()),
          company_id: companyId,
          branch_id: null,
          key,
          value,
          actor_user_id: actor,
          at: now,
        });
        // To the `company` room (Part 1 §11): the key only, never the value.
        this.events.collect({
          name: 'settings.changed',
          payload: { key, branch_id: null },
          rooms: [COMPANY_ROOM],
        });
      }
      const keys = changed.map(([key]) => key);
      const tags: SiteTag[] = ['site', 'home'];
      if (keys.includes('site.show_barbers')) tags.push('barbers');
      if (keys.includes('site.show_prices')) {
        // Every ACTIVE branch, ordered by code (proposal reading 4).
        const branches = await this.directory.branchesForWebsite();
        tags.push(...branches.map((branch): SiteTag => `branch:${branch.code}`));
      }
      await this.site.touch(tx, tags);
      await this.audit.emit({
        action: WEBSITE_CONTENT_UPDATE,
        entity_type: 'settings',
        entity_id: null,
        branch_id: null,
        before: Object.fromEntries(changed.map(([key]) => [key, effective(key)])),
        after: Object.fromEntries(changed),
      });
      return this.reader.read();
    });
  }
}
