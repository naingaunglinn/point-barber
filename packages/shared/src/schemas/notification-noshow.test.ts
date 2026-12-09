/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseCatalogue } from './notification-catalogue.js';

// add-booking-noshow task 1.3 (tests first) — the catalogue row `booking.noshow_alarm` (Part 8 §15 · P8-RULE-02 ·
// P3-RULE-08 · design D4): category 1 BOOKING, recipient rule 2 with the related code `booking.update`, not mandatory,
// a toast, the link `/bookings/{id}`; and its text in both languages with the placeholders `{customer}` and `{time}`.
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const file: unknown = JSON.parse(
  readFileSync(join(shared, 'definitions/notifications.json'), 'utf8'),
);
const texts = z.looseObject({ booking: z.looseObject({ noshow_alarm: z.string() }) });
const text = (language: 'my' | 'en'): string =>
  texts.parse(
    JSON.parse(
      readFileSync(join(shared, '../i18n/messages', language, 'notification.json'), 'utf8'),
    ),
  ).booking.noshow_alarm;

describe('add-booking-noshow · the booking.noshow_alarm notification row', () => {
  it('is in notifications.json exactly once, as the design gives it', () => {
    const rows = parseCatalogue(file).filter((entry) => entry.code === 'booking.noshow_alarm');
    expect(rows).toStrictEqual([
      {
        code: 'booking.noshow_alarm',
        category: 1,
        mandatory: false,
        recipient_rule: 2,
        related_code: 'booking.update',
        exclude_actor: true,
        template_key: 'notification.booking.noshow_alarm',
        link_pattern: '/bookings/{id}',
        toast: true,
        emitted_by: 'Part 3 · P3-RULE-08',
      },
    ]);
  });

  it('has no amount member in its row', () => {
    const [entry] = parseCatalogue(file).filter((row) => row.code === 'booking.noshow_alarm');
    expect(Object.keys(entry ?? {}).some((name) => name.endsWith('_amount'))).toBe(false);
  });

  it('has its text in my and en, with the same placeholders {customer} and {time}', () => {
    const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    expect(placeholders(text('my'))).toStrictEqual(placeholders(text('en')));
    expect(placeholders(text('en'))).toStrictEqual(['customer', 'time']);
  });
});
