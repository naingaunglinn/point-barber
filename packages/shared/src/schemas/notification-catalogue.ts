import { z } from 'zod';

import { PERMISSIONS } from '../permissions/catalogue.js';

// One row of definitions/notifications.json (add-notifications-inbox design D3 · P8-RULE-02): created by
// add-receivables task 1.5 as that change defines it (the first merge creates the file), so the row
// `receivable.issued` is validated from the day it is added. The sync, the emit and the bell come with
// add-notifications-inbox.

export const catalogueRowSchema = z
  .strictObject({
    code: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/),
    category: z.int().min(1).max(6),
    mandatory: z.boolean(),
    recipient_rule: z.int().min(1).max(4),
    related_code: z.string().optional(),
    exclude_actor: z.boolean().default(true),
    template_key: z.string(),
    link_pattern: z.string().startsWith('/').nullable(),
    toast: z.boolean().default(false),
    emitted_by: z.string().min(1),
  })
  .refine((row) => row.template_key === `notification.${row.code}`, {
    message: 'template_key = notification.<code>',
    path: ['template_key'],
  });

export type CatalogueRow = z.infer<typeof catalogueRowSchema>;

/** Every row valid, no code twice, rule 2 with a `related_code` of `permissions.json`. */
export function parseCatalogue(rows: unknown): CatalogueRow[] {
  const parsed = z.array(catalogueRowSchema).parse(rows);
  const permissionCodes = new Set<string>(PERMISSIONS.map((entry) => entry.code));
  const seen = new Set<string>();
  for (const row of parsed) {
    if (seen.has(row.code)) throw new Error(`notification ${row.code}: code is declared twice`);
    seen.add(row.code);
    if (row.recipient_rule === 2 && row.related_code === undefined) {
      throw new Error(`notification ${row.code}: related_code is required for recipient_rule 2`);
    }
    if (row.related_code !== undefined && !permissionCodes.has(row.related_code)) {
      throw new Error(`notification ${row.code}: related_code ${row.related_code} is not a code`);
    }
  }
  return parsed;
}
