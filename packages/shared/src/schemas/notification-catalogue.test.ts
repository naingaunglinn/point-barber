/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { catalogueRowSchema, parseCatalogue } from './notification-catalogue.js';

// add-receivables task 1.5 — the catalogue row `receivable.issued` (Part 5 §15 · P5-RULE-19 · D9) and
// the row schema it is validated with (add-notifications-inbox task 1.3, created here).

const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const file: unknown = JSON.parse(
  readFileSync(join(shared, 'definitions/notifications.json'), 'utf8'),
);

const row = {
  code: 'receivable.issued',
  category: 3,
  mandatory: false,
  recipient_rule: 3,
  exclude_actor: true,
  template_key: 'notification.receivable.issued',
  link_pattern: '/me/receivables',
  toast: false,
  emitted_by: 'Part 5 · §15',
};

describe('add-receivables · the receivable.issued notification row (task 1.5)', () => {
  it('is in notifications.json exactly as the design gives it, once', () => {
    const rows = parseCatalogue(file);
    expect(rows.filter((entry) => entry.code === 'receivable.issued')).toStrictEqual([row]);
  });

  it('carries no amount and no money member', () => {
    expect(Object.keys(row).some((name) => name.endsWith('_amount'))).toBe(false);
  });

  it('refuses a row with a wrong template key, a bad link or a missing emitted_by', () => {
    expect(catalogueRowSchema.safeParse({ ...row, template_key: 'notification.x' }).success).toBe(
      false,
    );
    expect(catalogueRowSchema.safeParse({ ...row, link_pattern: 'me/receivables' }).success).toBe(
      false,
    );
    expect(catalogueRowSchema.safeParse({ ...row, emitted_by: '' }).success).toBe(false);
    expect(catalogueRowSchema.safeParse({ ...row, link_pattern: null }).success).toBe(true);
  });

  it('refuses a repeated code and a rule 2 without a related code', () => {
    expect(() => parseCatalogue([row, row])).toThrow(/declared twice/);
    expect(() => parseCatalogue([{ ...row, recipient_rule: 2 }])).toThrow(/related_code/);
    expect(() => parseCatalogue([{ ...row, recipient_rule: 2, related_code: 'no.such' }])).toThrow(
      /not a code/,
    );
  });
});
