import { readdirSync } from 'node:fs';

import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, LOCALES, NAMESPACES } from './config';
import { loadMessages } from './messages';

// D-PLT-03 · AD-L10N-01 · AD-L10N-02 · design D6: one JSON file per namespace and language.
describe('language files', () => {
  it('has the two locales, Myanmar first and default', () => {
    expect(LOCALES).toEqual(['my', 'en']);
    expect(DEFAULT_LOCALE).toBe('my');
  });

  it.each(LOCALES)('loads the namespaces of this change for %s', (locale) => {
    expect(Object.keys(loadMessages(locale)).sort()).toEqual([...NAMESPACES].sort());
  });

  // `NAMESPACES` is the file list: a file nobody registered, or a name without a file, fails here. It
  // is also kept sorted, so two changes that add a namespace do not collide at the end of the list.
  it('lists exactly the files of messages/en, sorted', () => {
    const files = readdirSync(new URL('../messages/en/', import.meta.url))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .sort();
    expect([...NAMESPACES]).toEqual(files);
  });

  // add-customer-management task 1.2 — the label `permission.<code>` of each `customer.*` code (D12).
  it.each(LOCALES)('labels the four customer codes in %s', (locale) => {
    expect(Object.keys(loadMessages(locale).permission.customer)).toStrictEqual([
      'view',
      'create',
      'update',
      'delete',
    ]);
  });

  // add-service-catalogue task 1.2 — the label `permission.<code>` of each Part 2 service code.
  it.each(LOCALES)('labels the four service codes in %s', (locale) => {
    expect(Object.keys(loadMessages(locale).permission.service)).toStrictEqual([
      'view',
      'create',
      'update',
      'delete',
    ]);
  });

  // add-service-prices task 1.1 — the label `permission.<code>` of each `price.*` code.
  it.each(LOCALES)('labels the three price codes in %s', (locale) => {
    expect(Object.keys(loadMessages(locale).permission.price)).toStrictEqual([
      'view',
      'update',
      'delete',
    ]);
  });

  // add-leave-requests task 1.8 — the label `permission.<code>` of each `leave.*` code (design D11).
  it.each(LOCALES)('labels the five leave codes in %s', (locale) => {
    expect(Object.keys(loadMessages(locale).permission.leave)).toStrictEqual([
      'view',
      'create',
      'update',
      'delete',
      'approve',
    ]);
  });

  // add-leave-requests task 1.8 — the `leave` namespace: both languages carry the same keys, the notice of
  // AD-LV-01 is the locked English text, and the two menu items exist.
  it('has the leave namespace, the AD-LV-01 notice and the two menu items', () => {
    const en = loadMessages('en');
    expect(en.leave.form.blocksBookings).toBe('Pending leave already blocks bookings.');
    expect(en.me.nav.leave).toBe('My leave');
    expect(en.team.nav.leave).toBe('Leave');
    for (const locale of LOCALES) {
      expect(typeof loadMessages(locale).leave.portion.morningUntil).toBe('string');
      expect(typeof loadMessages(locale).me.nav.leave).toBe('string');
    }
  });

  // add-leave-types task 1.2 — the label `permission.<code>` of each `leave_type.*` code (design D10).
  it.each(LOCALES)('labels the four leave-type codes in %s', (locale) => {
    expect(Object.keys(loadMessages(locale).permission.leave_type)).toStrictEqual([
      'view',
      'create',
      'update',
      'delete',
    ]);
  });

  // add-product-catalogue task 1.2 — the label `permission.<code>` of the twelve Part 6 codes (design D13).
  it.each(LOCALES)('labels the twelve product-catalogue codes in %s', (locale) => {
    const permission = loadMessages(locale).permission;
    for (const module of [
      permission.product,
      permission.supplier,
      permission.stock_adjustment_reason,
    ]) {
      expect(Object.keys(module)).toStrictEqual(['view', 'create', 'update', 'delete']);
    }
  });

  // ui-foundation "Every visible string comes from the my and en language files" — receipt labels are
  // English only; their Myanmar values are null until a Myanmar receipt is wanted (owner 12/Oct/2026).
  it('receipt labels: text in English, null in Myanmar', () => {
    const en = Object.values(loadMessages('en').receipt);
    const my = Object.values(loadMessages('my').receipt) as unknown[];
    expect(en.length).toBeGreaterThan(0);
    for (const value of en) expect(value).toMatch(/\S/);
    expect(my).toEqual(en.map(() => null));
  });
});

// add-attachments-upload task 1.2 — `error.attachment_invalid` is one ICU `select` on `reason` (D12).
describe('attachment texts', () => {
  it.each(LOCALES)('attachment_invalid has its own text for each reason in %s', (locale) => {
    const t = createTranslator({ locale, messages: loadMessages(locale) });
    const reasons =
      'not_found not_yours expired already_linked type_not_allowed too_many other'.split(' ');
    const texts = reasons.map((reason) => t('error.attachment_invalid', { reason }));
    expect(new Set(texts).size).toBe(reasons.length);
    expect(t('error.attachment_invalid', { reason: 'unknown' })).toBe(texts.at(-1));
  });
});

// add-discount-requests task 1.1 — each new error code has its `error.<code>` slot in both languages.
describe('discount request error codes', () => {
  it.each(LOCALES)('discount_request_pending and self_approval have a text in %s', (locale) => {
    const t = createTranslator({ locale, messages: loadMessages(locale) });
    for (const code of ['discount_request_pending', 'self_approval'] as const) {
      expect(t(`error.${code}`)).toMatch(/\S/);
    }
  });
});

// add-employee-documents task 1.3 — the label `permission.employee.documents` (owner answer 08/Dec/2026, point-sdd
// #40 comment 7502758982): one text per language, the English one the owner chose.
describe('employee documents permission label', () => {
  it.each(LOCALES)('permission.employee.documents has a text in %s', (locale) => {
    const t = createTranslator({ locale, messages: loadMessages(locale) });
    expect(t('permission.employee.documents')).toMatch(/\S/);
  });

  it('permission.employee.documents is the owner text in English', () => {
    const t = createTranslator({ locale: 'en', messages: loadMessages('en') });
    expect(t('permission.employee.documents')).toBe('View, attach and remove staff documents');
  });
});
