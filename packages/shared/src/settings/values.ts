import { z } from 'zod';

import { sharePercentSchema } from '../schemas/salaries.js';
import { galleryWriteSchema, siteContentWriteSchema } from '../schemas/website.js';
import type { Instant } from '../time/instant.js';
import { toMmtIso } from '../time/mmt-iso.js';
import type { SettingType } from './entry.js';
import { optionalText, textMmEnSchema } from './text-mm-en.js';

export { textMmEnSchema };

// One value schema for the app and the API (D-PLT-16 · P1-RULE-08 · API-ERR-03 · add-settings-store
// design D2 / D9): a whole number within the entry's limits (owner SS3), one of the listed choices,
// a boolean, a Myanmar / English text (SS1 / SS2 · D-DB-04) or the maintenance value (P1.SYS.03 ·
// SS2). The API answers a failure with 400 `validation` at `value`, `value.mm`, `value.en`; the
// screens run the same schema before they send.

/** A `text_mm_en` value: the Myanmar text is required, the English one may be null (D-DB-04). */
export interface TextMmEn {
  readonly mm: string;
  readonly en: string | null;
}

/**
 * The value of `system.maintenance` (D-PLT-08): the default is `{ enabled: false }`; a value written
 * by P1.SYS.03 always has the four members.
 */
export interface MaintenanceSetting {
  readonly enabled: boolean;
  readonly until?: Instant | null;
  readonly message_mm?: string | null;
  readonly message_en?: string | null;
}

/** The maintenance messages: at most 200 characters after trimming (owner SS2 · P1.SYS.03). */
export const MAINTENANCE_MESSAGE_MAX = 200;

/**
 * The body of P1.SYS.03 and the value it stores: `enabled` required; `until` an ISO 8601 time with
 * an offset, written with +06:30 (API-DATA-03), or null; each message trimmed, ≤ 200, empty → null.
 * The parsed value always has the four members (absent → null).
 */
export const maintenanceBodySchema = z.object({
  enabled: z.boolean(),
  until: z.iso
    .datetime({ offset: true })
    .nullish()
    .transform((value) =>
      value === undefined || value === null ? null : toMmtIso(new Date(value)),
    ),
  message_mm: optionalText(MAINTENANCE_MESSAGE_MAX),
  message_en: optionalText(MAINTENANCE_MESSAGE_MAX),
});

export type MaintenanceBody = z.input<typeof maintenanceBodySchema>;
export type MaintenanceValue = z.output<typeof maintenanceBodySchema>;

/** `site.announcement` (Part 8 §17): the announcement of the content save, or null. */
export type SiteAnnouncement = NonNullable<z.output<typeof siteContentWriteSchema>['announcement']>;

/** `site.gallery` (Part 8 §17 v1.8): the photos in display order, `[]` for none. */
export type SiteGallery = z.output<typeof galleryWriteSchema>;

/** What valueSchema reads of an entry — a settings.json entry or its typed copy. */
export interface ValueSchemaEntry {
  readonly key: string;
  readonly type: SettingType;
  readonly validation: {
    readonly min?: number;
    readonly max?: number;
    readonly choices?: readonly number[];
    readonly max_length?: number;
    readonly min_length?: number;
    readonly nullable?: boolean;
    readonly min_key?: string;
    readonly max_key?: string;
  };
}

/**
 * The effective values a cross-key bound reads, by key (add-customer-management design D9 · owner CM3):
 * `min_key` floors the value at that key's value (`too_small`), `max_key` caps it (`too_big`), each
 * checked after the entry's own limits. Without a value for the key there is no cross-key bound — the
 * definitions check and the screens' row check pass none.
 */
export type ValueBounds = Readonly<Record<string, unknown>>;

const boundOf = (bounds: ValueBounds, key: string | undefined): number | undefined => {
  const value = key === undefined ? undefined : bounds[key];
  return typeof value === 'number' ? value : undefined;
};

/** The `json` keys and their schema; a `json` key without one is a programming error. */
const JSON_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  'system.maintenance': maintenanceBodySchema,
  'site.announcement': siteContentWriteSchema.shape.announcement,
  'site.gallery': galleryWriteSchema,
  // add-salaries-pay-tab D5 · Part 5 §17: `{ "<employee_id>": { "<branch_id>": <percent> } }`.
  'payroll.manual_allocation': z.record(z.uuid(), z.record(z.uuid(), sharePercentSchema)),
};

/** A `time` value: `HH:mm`, 24-hour, Myanmar Time (API-DATA-03 · add-settings-store design D2 note 05/Nov/2026). */
export const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** The Zod schema of a value of `entry` (design D2), with the cross-key bounds of `bounds`. */
export function valueSchema(entry: ValueSchemaEntry, bounds: ValueBounds = {}): z.ZodType {
  const { validation } = entry;
  switch (entry.type) {
    case 'number': {
      let schema = z.int();
      if (validation.min !== undefined) schema = schema.min(validation.min);
      if (validation.max !== undefined) schema = schema.max(validation.max);
      const floor = boundOf(bounds, validation.min_key);
      if (floor !== undefined) schema = schema.min(floor);
      const ceiling = boundOf(bounds, validation.max_key);
      if (ceiling !== undefined) schema = schema.max(ceiling);
      return schema;
    }
    case 'choice': {
      if (validation.choices === undefined || validation.choices.length === 0) {
        throw new Error(`the choice setting ${entry.key} lists no choices`);
      }
      return z.literal([...validation.choices]);
    }
    case 'boolean':
      return z.boolean();
    case 'time':
      return z.string().regex(TIME_PATTERN);
    case 'text_mm_en': {
      if (validation.max_length === undefined) {
        throw new Error(`the text setting ${entry.key} has no max_length`);
      }
      const schema = textMmEnSchema(validation.max_length, validation.min_length);
      return validation.nullable === true ? schema.nullable() : schema;
    }
    case 'uuid':
      return validation.nullable === true ? z.uuid().nullable() : z.uuid();
    case 'ref:stock_adjustment_reasons':
      // A UUID here; that it names an ACTIVE row of the table is the API's check (SettingRefs).
      return z.uuid();
    case 'json': {
      const schema = JSON_SCHEMAS[entry.key];
      if (schema === undefined)
        throw new Error(`no value schema for the json setting ${entry.key}`);
      return schema;
    }
  }
}
