import reportsEn from '@point/i18n/messages/en/reports.json' with { type: 'json' };
import reportEn from '@point/i18n/messages/en/report.json' with { type: 'json' };
import statusEn from '@point/i18n/messages/en/status.json' with { type: 'json' };
import reportsMy from '@point/i18n/messages/my/reports.json' with { type: 'json' };
import reportMy from '@point/i18n/messages/my/report.json' with { type: 'json' };
import statusMy from '@point/i18n/messages/my/status.json' with { type: 'json' };
import {
  BookingCancelActor,
  BookingChannel,
  BookingStatus,
  LocationType,
  MovementType,
} from '@point/shared';

import type { ExportLanguage } from '../exports/export-source.js';

// The words of an export file (design D8 of add-reports-operations · P8-RULE-08): a header is the label of its
// column (`report.<key>.<column>`, the key `ReportColumn.label_key` names) and a code cell is its word under the
// same keys the screen reads (`status.bookings.*`, `reports.choice.*`), in the language of the file — the
// Myanmar or the English values of `packages/i18n`. A key a language file lacks fails loudly: a file never
// carries a code or a key path in place of a word.

const NAMESPACES = {
  1: { report: reportMy, reports: reportsMy, status: statusMy },
  2: { report: reportEn, reports: reportsEn, status: statusEn },
} as const satisfies Record<ExportLanguage, Record<string, unknown>>;

/** The text at a dotted key (`report.stock.product`) in the language; throws when there is none. */
export function exportLabel(language: ExportLanguage, path: string): string {
  const [namespace, ...rest] = path.split('.');
  let node: unknown = (NAMESPACES[language] as Record<string, unknown>)[namespace ?? ''];
  for (const part of rest) {
    node =
      typeof node === 'object' && node !== null
        ? (node as Record<string, unknown>)[part]
        : undefined;
  }
  if (typeof node !== 'string') throw new RangeError(`export label: no text at ${path}`);
  return node;
}

/** The groups of codes a report column may carry: the numbers of the group and where each one's word is. */
export const REPORT_CODE_GROUPS = {
  booking_status: { values: BookingStatus, path: (name: string) => `status.bookings.${name}` },
  channel: {
    values: BookingChannel,
    path: (name: string) => `reports.choice.channel.${name.toLowerCase()}`,
  },
  location_type: {
    values: LocationType,
    path: (name: string) => `reports.choice.location_type.${name}`,
  },
  cancel_actor: {
    values: BookingCancelActor,
    path: (name: string) => `reports.choice.cancel_actor.${name.toLowerCase()}`,
  },
  movement_type: {
    values: MovementType,
    path: (name: string) => `reports.choice.movement_type.${name}`,
  },
} as const;

export type ReportCodeGroup = keyof typeof REPORT_CODE_GROUPS;

/** The word of a code; the number itself for a code the group does not know (a new code never loses a row). */
export function codeLabel(language: ExportLanguage, group: ReportCodeGroup, code: number): string {
  const entry = REPORT_CODE_GROUPS[group];
  const name = Object.entries(entry.values as Readonly<Record<string, number>>).find(
    ([, value]) => value === code,
  )?.[0];
  return name === undefined ? String(code) : exportLabel(language, entry.path(name));
}
