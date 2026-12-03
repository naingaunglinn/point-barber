/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseCatalogue } from './notification-catalogue.js';

// add-staff-booking task 6.2 (tests first) — the catalogue row `booking.new` (Part 8 §15 · P8-RULE-02 · P3-RULE-12 ·
// proposal reading 20): category 1 BOOKING, recipient rule 3 TARGET_USER, not mandatory, no related code, the actor
// excluded, a toast, the link `/bookings/{id}`; and its texts in both languages (design D12 · S18).
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const file: unknown = JSON.parse(
  readFileSync(join(shared, 'definitions/notifications.json'), 'utf8'),
);
const text = (language: 'my' | 'en'): Record<string, Record<string, string>> =>
  JSON.parse(
    readFileSync(join(shared, '../i18n/messages', language, 'notification.json'), 'utf8'),
  ) as Record<string, Record<string, string>>;

describe('add-staff-booking · the booking.new notification row', () => {
  it('is in notifications.json exactly once, as the design gives it', () => {
    const rows = parseCatalogue(file).filter((entry) => entry.code === 'booking.new');
    expect(rows).toStrictEqual([
      {
        code: 'booking.new',
        category: 1,
        mandatory: false,
        recipient_rule: 3,
        exclude_actor: true,
        template_key: 'notification.booking.new',
        link_pattern: '/bookings/{id}',
        toast: true,
        emitted_by: 'Part 3 · P3-RULE-12',
      },
    ]);
  });

  it('has no related code (rule 3 names its recipients) and no amount', () => {
    const [entry] = parseCatalogue(file).filter((row) => row.code === 'booking.new');
    expect(entry).not.toHaveProperty('related_code');
    expect(Object.keys(entry ?? {}).some((name) => name.endsWith('_amount'))).toBe(false);
  });

  it('has its text in my and en, with the same placeholders', () => {
    const placeholders = (value: string | undefined) =>
      [...(value ?? '').matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    const en = text('en').booking?.new;
    const my = text('my').booking?.new;
    expect(en).toBeTypeOf('string');
    expect(my).toBeTypeOf('string');
    expect(placeholders(my)).toStrictEqual(placeholders(en));
    expect(placeholders(en)).toStrictEqual(['customer', 'date', 'time']);
  });
});
