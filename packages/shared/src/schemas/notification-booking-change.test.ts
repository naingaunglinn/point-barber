/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { parseCatalogue } from './notification-catalogue.js';

// add-booking-reschedule-cancel task 5.1 (tests first) — the two catalogue rows `booking.rescheduled` and
// `booking.cancelled` (Part 8 §15 · P8-RULE-02 · P3-RULE-12 · AD-NTF-03 · design D11): category 1 BOOKING, recipient rule 3
// TARGET_USER, not mandatory, no related code, the actor excluded, a toast, the link `/bookings/{id}`, `emitted_by`
// `Part 3 · P3-RULE-12`; and their texts in both languages with the placeholders the payload fills.
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const file: unknown = JSON.parse(
  readFileSync(join(shared, 'definitions/notifications.json'), 'utf8'),
);
const texts = z.looseObject({
  booking: z.looseObject({ rescheduled: z.string(), cancelled: z.string() }),
});
const text = (language: 'my' | 'en') =>
  texts.parse(
    JSON.parse(
      readFileSync(join(shared, '../i18n/messages', language, 'notification.json'), 'utf8'),
    ),
  ).booking;

describe.each(['rescheduled', 'cancelled'] as const)(
  'add-booking-reschedule-cancel · the booking.%s notification row',
  (kind) => {
    const code = `booking.${kind}`;

    it('is in notifications.json exactly once, as the design gives it', () => {
      expect(parseCatalogue(file).filter((entry) => entry.code === code)).toStrictEqual([
        {
          code,
          category: 1,
          mandatory: false,
          recipient_rule: 3,
          exclude_actor: true,
          template_key: `notification.${code}`,
          link_pattern: '/bookings/{id}',
          toast: true,
          emitted_by: 'Part 3 · P3-RULE-12',
        },
      ]);
    });

    it('has no related code and no amount member', () => {
      const [entry] = parseCatalogue(file).filter((row) => row.code === code);
      expect(entry).not.toHaveProperty('related_code');
      expect(Object.keys(entry ?? {}).some((name) => name.endsWith('_amount'))).toBe(false);
    });

    it('has its text in my and en, with the same placeholders, all filled by the payload', () => {
      const placeholders = (value: string) =>
        [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      const en = placeholders(text('en')[kind]);
      expect(placeholders(text('my')[kind])).toStrictEqual(en);
      // payload { customer_name, starts_at, … }: `starts_at` gives {starts_at_date} and {starts_at_time}.
      const filled = new Set(['customer_name', 'starts_at_date', 'starts_at_time']);
      for (const name of en) expect(filled.has(name ?? '')).toBe(true);
    });
  },
);
