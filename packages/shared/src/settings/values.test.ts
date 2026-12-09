import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { settingEntry } from './catalogue.js';
import { maintenanceBodySchema, valueSchema } from './values.js';

// add-settings-store tasks 1.4 – 1.6 — one value schema for the app and the API (design D2 · D9):
// the limits of owner SS3, the listed choices (D-BKG-07 · D-PAY-07 · D-PLT-03), the thank-you text
// of SS1 / SS2 (D-DB-04) and the maintenance body of P1.SYS.03 (SS2). A failure carries the Zod
// issue name the API returns unchanged (API-ERR-03).

type Issue = { readonly code: string; readonly path: readonly PropertyKey[] } & Record<
  string,
  unknown
>;

function issuesOf(schema: z.ZodType, value: unknown): Issue[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => ({ ...issue }));
}

const schemaOf = (key: Parameters<typeof settingEntry>[0]) => valueSchema(settingEntry(key));

describe('add-settings-store · settings · Number settings are whole numbers within their limits', () => {
  it('Scenario: Zero transport fee — 0 passes, −1 is too_small with minimum 0', () => {
    const fee = schemaOf('home_service.transport_fee_amount');
    expect(fee.parse(0)).toBe(0);
    expect(issuesOf(fee, -1)).toMatchObject([{ code: 'too_small', minimum: 0, path: [] }]);
  });

  it('Scenario: Negative tolerance — −1 is too_small with minimum 0', () => {
    expect(issuesOf(schemaOf('closing.cash_difference_tolerance_amount'), -1)).toMatchObject([
      { code: 'too_small', minimum: 0 },
    ]);
  });

  it('Scenario: Not a whole number — travel minutes 30.5 and "30" are refused', () => {
    const travel = schemaOf('home_service.travel_minutes');
    expect(issuesOf(travel, 30.5)).toMatchObject([{ code: 'invalid_type' }]);
    expect(issuesOf(travel, '30')).toMatchObject([{ code: 'invalid_type' }]);
    expect(travel.parse(30)).toBe(30);
  });

  it('Scenario: Upload size at its limits — 1 and 10 pass, 0 too_small 1, 11 too_big 10', () => {
    const upload = schemaOf('system.upload_max_mb');
    expect(upload.parse(1)).toBe(1);
    expect(upload.parse(10)).toBe(10);
    expect(issuesOf(upload, 0)).toMatchObject([{ code: 'too_small', minimum: 1 }]);
    expect(issuesOf(upload, 11)).toMatchObject([{ code: 'too_big', maximum: 10 }]);
  });

  it('Scenario: Advance window of zero days — 0 passes', () => {
    expect(schemaOf('booking.advance_window_days').parse(0)).toBe(0);
  });

  it('the four open-ended number keys keep no maximum of their own (owner SS3 = C)', () => {
    for (const key of [
      'home_service.transport_fee_amount',
      'closing.cash_difference_tolerance_amount',
      'home_service.travel_minutes',
      'booking.advance_window_days',
    ] as const) {
      expect(schemaOf(key).parse(200_000_000), key).toBe(200_000_000);
    }
  });
});

describe('add-settings-store · settings · Choice and switch settings accept only their listed values', () => {
  it('Scenario: A listed interval — 30 passes', () => {
    expect(schemaOf('booking.slot_interval_minutes').parse(30)).toBe(30);
  });

  it('Scenario: An interval that is not listed — 20 is invalid_value', () => {
    expect(issuesOf(schemaOf('booking.slot_interval_minutes'), 20)).toMatchObject([
      { code: 'invalid_value' },
    ]);
  });

  it('Scenario: Printer width — 80 passes, 76 is invalid_value', () => {
    const width = schemaOf('receipt.printer_width_mm');
    expect(width.parse(80)).toBe(80);
    expect(issuesOf(width, 76)).toMatchObject([{ code: 'invalid_value' }]);
  });

  it('Scenario: Language code — 3 is invalid_value', () => {
    expect(issuesOf(schemaOf('system.default_language'), 3)).toMatchObject([
      { code: 'invalid_value' },
    ]);
  });

  it('Scenario: A switch is a boolean — "yes" is invalid_type', () => {
    const autoPrint = schemaOf('receipt.auto_print');
    expect(issuesOf(autoPrint, 'yes')).toMatchObject([{ code: 'invalid_type' }]);
    expect(autoPrint.parse(true)).toBe(true);
  });
});

describe('add-settings-store · settings · The receipt thank-you text', () => {
  const text = schemaOf('receipt.thank_you_text');

  it('null means no thank-you line and is accepted', () => {
    expect(text.parse(null)).toBeNull();
  });

  it('Scenario: Myanmar only prints no line — an English text of spaces is stored as null', () => {
    expect(text.parse({ mm: 'ကျေးဇူးတင်ပါတယ်', en: '  ' })).toStrictEqual({
      mm: 'ကျေးဇူးတင်ပါတယ်',
      en: null,
    });
    expect(text.parse({ mm: 'ကျေးဇူးတင်ပါတယ်' })).toStrictEqual({
      mm: 'ကျေးဇူးတင်ပါတယ်',
      en: null,
    });
  });

  it('Scenario: Text lengths — en 200 passes, en 201 too_big at en, mm empty too_small at mm', () => {
    expect(text.parse({ mm: 'မ', en: 'e'.repeat(200) })).toStrictEqual({
      mm: 'မ',
      en: 'e'.repeat(200),
    });
    expect(issuesOf(text, { mm: 'မ', en: 'e'.repeat(201) })).toMatchObject([
      { code: 'too_big', maximum: 200, path: ['en'] },
    ]);
    expect(issuesOf(text, { mm: '   ', en: 'Thank you!' })).toMatchObject([
      { code: 'too_small', minimum: 1, path: ['mm'] },
    ]);
  });

  it('the Myanmar text is trimmed and at most 200 characters', () => {
    expect(text.parse({ mm: '  ကျေးဇူး  ', en: ' Thank you! ' })).toStrictEqual({
      mm: 'ကျေးဇူး',
      en: 'Thank you!',
    });
    expect(issuesOf(text, { mm: 'မ'.repeat(201) })).toMatchObject([
      { code: 'too_big', maximum: 200, path: ['mm'] },
    ]);
  });

  it('reordered members give the same value', () => {
    expect(text.parse({ en: 'Thank you!', mm: 'က' })).toStrictEqual(
      text.parse({ mm: 'က', en: 'Thank you!' }),
    );
  });
});

describe('add-settings-store · settings · Maintenance mode is switched by a company-scope settings.update holder', () => {
  it('enabled is a required boolean', () => {
    expect(issuesOf(maintenanceBodySchema, {})).toMatchObject([
      { code: 'invalid_type', path: ['enabled'] },
    ]);
    expect(issuesOf(maintenanceBodySchema, { enabled: 'yes' })).toMatchObject([
      { code: 'invalid_type', path: ['enabled'] },
    ]);
  });

  it('Scenario: Turn maintenance on — the four members as sent', () => {
    expect(
      maintenanceBodySchema.parse({
        enabled: true,
        until: '2026-10-05T22:00:00+06:30',
        message_mm: 'ဆာဗာ ပြင်နေပါတယ်',
        message_en: 'Server update',
      }),
    ).toStrictEqual({
      enabled: true,
      until: '2026-10-05T22:00:00+06:30',
      message_mm: 'ဆာဗာ ပြင်နေပါတယ်',
      message_en: 'Server update',
    });
  });

  it('Scenario: Turn it off — absent members are stored as null', () => {
    expect(maintenanceBodySchema.parse({ enabled: false })).toStrictEqual({
      enabled: false,
      until: null,
      message_mm: null,
      message_en: null,
    });
  });

  it('until is an ISO 8601 time with an offset, written with +06:30 (API-DATA-03)', () => {
    expect(
      issuesOf(maintenanceBodySchema, { enabled: true, until: '2026-10-05T22:00:00' }),
    ).toMatchObject([{ path: ['until'] }]);
    expect(
      maintenanceBodySchema.parse({ enabled: true, until: '2026-10-05T15:30:00Z' }).until,
    ).toBe('2026-10-05T22:00:00+06:30');
  });

  it('Scenario: A message that is too long — message_en of 201 is too_big 200; empty is null', () => {
    expect(
      issuesOf(maintenanceBodySchema, { enabled: true, message_en: 'e'.repeat(201) }),
    ).toMatchObject([{ code: 'too_big', maximum: 200, path: ['message_en'] }]);
    expect(
      maintenanceBodySchema.parse({ enabled: true, message_en: ` ${'e'.repeat(200)} ` }).message_en,
    ).toBe('e'.repeat(200));
    expect(maintenanceBodySchema.parse({ enabled: true, message_mm: '   ' }).message_mm).toBeNull();
  });

  it('the value schema of system.maintenance is the body schema', () => {
    expect(schemaOf('system.maintenance').parse({ enabled: false })).toStrictEqual({
      enabled: false,
      until: null,
      message_mm: null,
      message_en: null,
    });
  });
});

// add-customer-management task 1.8 — customers "The preferred-barber settings are company values with
// min ≤ window" (Part 3 §10 · owner CM3 ★ · design D9): whole numbers ≥ 1 with no maximum; the bound of
// the other key comes from its effective value, after the entry's own limit.
describe('add-customer-management · the preferred-barber settings bound each other', () => {
  const minVisits = (value: unknown, window: number) =>
    issuesOf(
      valueSchema(settingEntry('customer.preferred_barber_min_visits'), {
        'customer.preferred_barber_window': window,
      }),
      value,
    );
  const window = (value: unknown, min: number) =>
    issuesOf(
      valueSchema(settingEntry('customer.preferred_barber_window'), {
        'customer.preferred_barber_min_visits': min,
      }),
      value,
    );

  it('Scenario: A minimum within the window — 2 and 5 pass with the window 5', () => {
    expect(minVisits(2, 5)).toStrictEqual([]);
    expect(minVisits(5, 5)).toStrictEqual([]);
  });

  it('Scenario: A minimum above the window — 6 is too_big with maximum 5', () => {
    expect(minVisits(6, 5)).toMatchObject([{ code: 'too_big', maximum: 5, path: [] }]);
  });

  it('Scenario: A window below the minimum — 2 is too_small with minimum 3', () => {
    expect(window(2, 3)).toMatchObject([{ code: 'too_small', minimum: 3, path: [] }]);
  });

  it('Scenario: Zero — the own limit comes first: too_small with minimum 1', () => {
    expect(window(0, 3)[0]).toMatchObject({ code: 'too_small', minimum: 1 });
    expect(minVisits(0, 5)).toMatchObject([{ code: 'too_small', minimum: 1 }]);
  });

  it('no maximum of their own; without the other value there is no cross-key bound', () => {
    expect(window(1000, 3)).toStrictEqual([]);
    expect(issuesOf(schemaOf('customer.preferred_barber_min_visits'), 6)).toStrictEqual([]);
  });
});

// add-website-management task 1.3 — the value schemas of the nine `site.*` keys (Part 8 §17 · design
// D3 · proposal reading 2). They are read-only for P1.SET.03 / 04; the website content save checks
// its body with the same bounds (schemas/website.ts).
describe('add-website-management · website · The site.* values', () => {
  it('a hero text may have an empty Myanmar text; 80 / 81 characters', () => {
    const hero = schemaOf('site.hero_title');
    expect(hero.parse({ mm: '', en: null })).toStrictEqual({ mm: '', en: null });
    expect(hero.parse({ mm: 'က'.repeat(80), en: null })).toMatchObject({ en: null });
    expect(issuesOf(hero, { mm: 'က'.repeat(81), en: null })).toMatchObject([
      { code: 'too_big', maximum: 80, path: ['mm'] },
    ]);
    expect(issuesOf(hero, null)).toMatchObject([{ code: 'invalid_type' }]);
  });

  it('the SEO texts are null or a text of 0 … 70 / 160 characters', () => {
    expect(schemaOf('site.seo_title').parse(null)).toBeNull();
    expect(
      schemaOf('site.seo_description').parse({ mm: '', en: 'Haircuts in Yangon' }),
    ).toStrictEqual({ mm: '', en: 'Haircuts in Yangon' });
    expect(issuesOf(schemaOf('site.seo_title'), { mm: '', en: 'a'.repeat(71) })).toMatchObject([
      { code: 'too_big', maximum: 70, path: ['en'] },
    ]);
  });

  it('an image key is a UUID or null', () => {
    const cover = schemaOf('site.cover_attachment_id');
    expect(cover.parse(null)).toBeNull();
    expect(cover.parse('0190c3a0-0000-7000-8000-0000000000c1')).toBe(
      '0190c3a0-0000-7000-8000-0000000000c1',
    );
    expect(issuesOf(cover, 'cover-a.jpg')).toMatchObject([{ code: 'invalid_format' }]);
  });

  // change-home-page-design task 1.2 — the four About and gallery keys (Part 8 §17 v1.8 · design D1 / D2).
  it('the About texts are 0 … 80 (title) and 0 … 1,000 (text) characters; the image key is a UUID or null', () => {
    const title = schemaOf('site.about_title');
    const text = schemaOf('site.about_text');
    expect(title.parse({ mm: '', en: null })).toStrictEqual({ mm: '', en: null });
    expect(text.parse({ mm: 'က'.repeat(1000), en: null })).toMatchObject({ en: null });
    expect(issuesOf(title, { mm: 'က'.repeat(81), en: null })).toMatchObject([
      { code: 'too_big', maximum: 80, path: ['mm'] },
    ]);
    expect(issuesOf(text, { mm: '', en: 'a'.repeat(1001) })).toMatchObject([
      { code: 'too_big', maximum: 1000, path: ['en'] },
    ]);
    expect(schemaOf('site.about_attachment_id').parse(null)).toBeNull();
    expect(issuesOf(schemaOf('site.about_attachment_id'), 'about-a.jpg')).toMatchObject([
      { code: 'invalid_format' },
    ]);
  });

  it('the gallery is a list of at most six photos, none twice', () => {
    const gallery = schemaOf('site.gallery');
    const photo = (n: number) => ({
      attachment_id: `0190c3a0-0000-7000-8000-00000000000${String(n)}`,
      caption_mm: '',
      caption_en: null,
    });
    expect(gallery.parse([])).toStrictEqual([]);
    expect(gallery.parse([photo(1), photo(2)])).toHaveLength(2);
    expect(issuesOf(gallery, [1, 2, 3, 4, 5, 6, 7].map(photo))).toMatchObject([
      { code: 'too_big', maximum: 6, path: [] },
    ]);
    expect(issuesOf(gallery, [photo(1), photo(1)])).toMatchObject([
      { code: 'custom', path: [1, 'attachment_id'] },
    ]);
  });

  it('the announcement is null or { text_mm 1 … 200, text_en?, start_date, end_date }', () => {
    const announcement = schemaOf('site.announcement');
    expect(announcement.parse(null)).toBeNull();
    const value = {
      text_mm: 'ဒီနေ့ ညနေ ၆ နာရီ ပိတ်ပါမယ်',
      text_en: 'Closing at 6:00 PM today',
      start_date: '2026-10-05',
      end_date: '2026-10-05',
    };
    expect(announcement.parse(value)).toStrictEqual(value);
    expect(issuesOf(announcement, { ...value, text_mm: '' })).toMatchObject([
      { code: 'too_small', path: ['text_mm'] },
    ]);
  });
});

// add-salaries-pay-tab task 1.6 — the value of payroll.manual_allocation (design D5): an object
// { "<employee_id>": { "<branch_id>": <percent> } }, each percent a decimal above 0, at most 100, with at
// most 2 decimals.
describe('payroll.manual_allocation value schema', () => {
  const schema = valueSchema(settingEntry('payroll.manual_allocation'));
  const EMPLOYEE = '0194a1c0-0000-7000-8000-0000000000e1';
  const BRANCH_1 = '0194a1c0-0000-7000-8000-0000000000b1';
  const BRANCH_2 = '0194a1c0-0000-7000-8000-0000000000b2';

  it('takes the empty default and a split of 33.33 / 66.67', () => {
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ [EMPLOYEE]: { [BRANCH_1]: 33.33, [BRANCH_2]: 66.67 } }).success).toBe(
      true,
    );
  });

  it('refuses a key that is no id and a percent out of range or with three decimals', () => {
    expect(schema.safeParse({ nobody: { [BRANCH_1]: 100 } }).success).toBe(false);
    expect(schema.safeParse({ [EMPLOYEE]: { branch: 100 } }).success).toBe(false);
    for (const percent of [0, 100.01, 33.333, '50'])
      expect(schema.safeParse({ [EMPLOYEE]: { [BRANCH_1]: percent } }).success).toBe(false);
  });
});

// add-discount-codes task 1.7 — "A value outside the choices": 75 is refused with the Zod issue
// `invalid_value`, the four listed choices pass (D12 · owner B6).
describe('add-discount-codes · settings · sales.discount_round_to_amount takes 1, 50, 100 or 500', () => {
  it('Scenario: A value outside the choices — 75 is invalid_value', () => {
    expect(issuesOf(schemaOf('sales.discount_round_to_amount'), 75)).toMatchObject([
      { code: 'invalid_value', path: [] },
    ]);
  });

  it.each([1, 50, 100, 500])('%s passes', (value) => {
    expect(schemaOf('sales.discount_round_to_amount').parse(value)).toBe(value);
  });
});

// add-product-lines task 1.3 — the value of `ref:stock_adjustment_reasons` is a UUID (design D3); that it
// names an ACTIVE reason is the API's check (SettingRefs). A failure is the Zod issue at `value`.
describe('add-product-lines · settings · The write-off reason value is a UUID', () => {
  const reason = schemaOf('stock.refund_damaged_reason_id');
  const ENTRY_ERROR = '0199a3f2-0000-7000-8014-000000000003';

  it('a UUID passes', () => {
    expect(reason.parse(ENTRY_ERROR)).toBe(ENTRY_ERROR);
  });

  it('Scenario: Not a UUID — "damaged" is invalid_format', () => {
    expect(issuesOf(reason, 'damaged')).toMatchObject([{ code: 'invalid_format', path: [] }]);
  });

  it('null, a number and an empty string are refused', () => {
    for (const value of [null, 12, '']) expect(issuesOf(reason, value)).not.toStrictEqual([]);
  });
});

describe('add-availability-lookup · settings · The half-day cut-off is a 24-hour time (task 1.4 · D-LV-05)', () => {
  const cutoff = schemaOf('leave.half_day_cutoff_time');

  it('the default and the other times of the day pass', () => {
    for (const value of ['13:00', '12:00', '00:00', '09:05', '23:59']) {
      expect(cutoff.parse(value)).toBe(value);
    }
  });

  it('a 12-hour text, an hour of 24, minutes of 60, seconds and a missing zero are invalid_format', () => {
    for (const value of ['1:00 PM', '24:00', '13:60', '13:00:00', '9:05', '13.00', '']) {
      expect(issuesOf(cutoff, value), value).toMatchObject([{ code: 'invalid_format', path: [] }]);
    }
  });

  it('null and a number are refused', () => {
    for (const value of [null, 13, 1300]) expect(issuesOf(cutoff, value)).not.toStrictEqual([]);
  });
});

// add-attendance-clock task 1.4 — "Four company settings control the clock" (Part 5 §17 · owner AC-S2 = A ·
// owner AC2 ★): the accuracy limit 10 – 2,000 m and the late grace from 0 with no maximum; the two
// switches are booleans.
describe('add-attendance-clock · attendance · Four company settings control the clock — the values', () => {
  it('Scenario: Accuracy limit bounds — 10 and 2000 pass, 9 too_small 10, 2001 too_big 2000', () => {
    const limit = schemaOf('attendance.max_gps_accuracy_meters');
    expect(limit.parse(10)).toBe(10);
    expect(limit.parse(2000)).toBe(2000);
    expect(issuesOf(limit, 9)).toMatchObject([{ code: 'too_small', minimum: 10 }]);
    expect(issuesOf(limit, 2001)).toMatchObject([{ code: 'too_big', maximum: 2000 }]);
  });

  it('Scenario: Grace bounds — 0 and 240 pass, −1 is too_small with minimum 0', () => {
    const grace = schemaOf('payroll.late_grace_minutes');
    expect(grace.parse(0)).toBe(0);
    expect(grace.parse(240)).toBe(240);
    expect(issuesOf(grace, -1)).toMatchObject([{ code: 'too_small', minimum: 0 }]);
  });

  it('Scenario (add-attendance-records): the automatic clock-out — 0 and 30 pass, −1 is too_small with minimum 0, no maximum', () => {
    const minutes = schemaOf('attendance.auto_clock_out_after_shift_minutes');
    expect(minutes.parse(0)).toBe(0);
    expect(minutes.parse(30)).toBe(30);
    expect(minutes.parse(100_000)).toBe(100_000);
    expect(issuesOf(minutes, -1)).toMatchObject([{ code: 'too_small', minimum: 0 }]);
  });

  it('the two switches are booleans', () => {
    for (const key of ['attendance.qr_required', 'attendance.gps_required'] as const) {
      expect(schemaOf(key).parse(false)).toBe(false);
      expect(issuesOf(schemaOf(key), 'true')).toMatchObject([{ code: 'invalid_type' }]);
    }
  });
});
