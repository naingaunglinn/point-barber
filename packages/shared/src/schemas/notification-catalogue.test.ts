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

// add-cash-outs-returns task 2.3 — spec "Cancelling and the month-end conversion notify ...": two rows with
// every member of P8-RULE-02; the second has no link (its taker has no cash-out screen, reading 28).
describe('add-cash-outs-returns · the two cash-out notification rows (task 2.3)', () => {
  const rows = parseCatalogue(file);
  const find = (code: string) => rows.filter((entry) => entry.code === code);

  it('cash_out.cancelled: ADMINS of cashout.view, a link to the open cash out', () => {
    expect(find('cash_out.cancelled')).toStrictEqual([
      {
        code: 'cash_out.cancelled',
        category: 3,
        mandatory: false,
        recipient_rule: 1,
        related_code: 'cashout.view',
        exclude_actor: true,
        template_key: 'notification.cash_out.cancelled',
        link_pattern: '/finance/cash-outs?open={cash_out_id}',
        toast: false,
        emitted_by: 'Part 7 · P7.CSO.06 / P7.CRT.03',
      },
    ]);
  });

  it('cash_out.must_return_converted: ADMINS of cashout.view, no link', () => {
    expect(find('cash_out.must_return_converted')).toStrictEqual([
      {
        code: 'cash_out.must_return_converted',
        category: 3,
        mandatory: false,
        recipient_rule: 1,
        related_code: 'cashout.view',
        exclude_actor: true,
        template_key: 'notification.cash_out.must_return_converted',
        link_pattern: null,
        toast: false,
        emitted_by: 'Part 7 · job `closing.month_end_must_return`',
      },
    ]);
  });
});

// add-notifications-inbox task 1.5 — the two first real types (design D9 · D10): both mandatory, category
// 6 (SECURITY), no toast, no link.
describe('add-notifications-inbox · the login.new_device and job.failed rows (task 1.5)', () => {
  const rows = parseCatalogue(file);

  it('are in the file', () => {
    const codes = rows.map((entry) => entry.code);
    expect(codes).toContain('login.new_device');
    expect(codes).toContain('job.failed');
  });

  it.each(['login.new_device', 'job.failed'])(
    '%s is mandatory, category 6, no toast, no link',
    (code) => {
      expect(rows.find((entry) => entry.code === code)).toMatchObject({
        mandatory: true,
        category: 6,
        toast: false,
        link_pattern: null,
      });
    },
  );

  it('keeps the actor for login.new_device and sends job.failed to the settings.update holders', () => {
    expect(rows.find((entry) => entry.code === 'login.new_device')).toMatchObject({
      recipient_rule: 3,
      exclude_actor: false,
    });
    expect(rows.find((entry) => entry.code === 'job.failed')).toMatchObject({
      recipient_rule: 1,
      related_code: 'settings.update',
    });
  });
});

// add-stock-counts task 5.1 — the `stock.count_posted` row (design D12 · Part 6 §11 · owner D9 / F12): category 4
// (STOCK), rule 1 on the company-scope holders of `stock.count`, not mandatory, the actor left out, a link to the
// count, no toast.
describe('add-stock-counts · the stock.count_posted notification row (task 5.1)', () => {
  const rows = parseCatalogue(file);

  it('is in notifications.json exactly as the design gives it, once', () => {
    expect(rows.filter((entry) => entry.code === 'stock.count_posted')).toStrictEqual([
      {
        code: 'stock.count_posted',
        category: 4,
        mandatory: false,
        recipient_rule: 1,
        related_code: 'stock.count',
        exclude_actor: true,
        template_key: 'notification.stock.count_posted',
        link_pattern: '/stock/counts/{count_id}',
        toast: false,
        emitted_by: 'Part 6 · P6.CNT.07',
      },
    ]);
  });
});
