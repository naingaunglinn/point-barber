// The package itself does no I/O (CG-ARCH-07); only this test reads files, so only it sees Node.
/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { REFUND_DAMAGED_REASON_ID } from '../seed/ids.js';
import {
  SETTINGS,
  SETTING_KEYS,
  type SettingKey,
  settingDefault,
  settingEntry,
} from './catalogue.js';
import { type MessageTree, settingDefinitionProblems, settingTextProblems } from './definitions.js';
import { valueSchema } from './values.js';

// add-settings-store tasks 1.1 – 1.3 — the definition file (D-PLT-16 · P1-RULE-08 · design D2 / D3):
// the entry shape, the key pattern of the DB CHECK, unique keys, every default within its own
// validation, the typed copy kept current, and the sixteen entries (design D3, and its note).
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const definitionsFile = join(shared, 'definitions/settings.json');
const json = z
  .array(z.record(z.string(), z.unknown()))
  .parse(JSON.parse(readFileSync(definitionsFile, 'utf8')));
const generator = join(shared, 'scripts/generate-settings.mjs');

/** settings.json with one entry changed. */
const withEntry = (key: string, change: Record<string, unknown>): unknown[] =>
  json.map((entry) => (entry.key === key ? { ...entry, ...change } : entry));

/** The `settings` namespace of one language (packages/i18n — the owner-approved copy, S18). */
const messageTree: z.ZodType<MessageTree> = z.lazy(() =>
  z.record(z.string(), z.union([z.string(), messageTree])),
);
const settingsTexts = (language: 'my' | 'en'): MessageTree =>
  messageTree.parse(
    JSON.parse(readFileSync(join(shared, `../i18n/messages/${language}/settings.json`), 'utf8')),
  );

const runGenerator = (...args: string[]) =>
  spawnSync(process.execPath, [generator, '--check', ...args], { encoding: 'utf8' });

describe('add-settings-store · settings · Setting definitions live in one file in code', () => {
  it('the file is valid: entry shape, key pattern, unique keys, every default in its validation', () => {
    expect(settingDefinitionProblems(json)).toStrictEqual([]);
  });

  it('Scenario: A key the file does not define does not compile', () => {
    const known: SettingKey = 'booking.slot_interval_minutes';
    // @ts-expect-error — 'booking.slot_intervall_minutes' is not in settings.json; `pnpm typecheck`
    // fails here the day SettingKey accepts any string.
    const typo: SettingKey = 'booking.slot_intervall_minutes';
    expect([known, typo]).toHaveLength(2);
  });

  it('Scenario: A stale generated copy fails the check', () => {
    const dir = mkdtempSync(join(tmpdir(), 'point-settings-'));
    try {
      const source = join(dir, 'settings.json');
      const added = {
        ...json[0],
        key: 'booking.extra_minutes',
        label_key: 'settings.booking.extra_minutes.label',
        help_key: 'settings.booking.extra_minutes.help',
        impact_key: null,
      };
      writeFileSync(source, JSON.stringify([...json, added]));
      const result = runGenerator(`--source=${source}`);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('src/settings/settings.generated.ts is stale');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the typed copy equals the JSON file (settings:generate --check)', () => {
    const result = runGenerator();
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(SETTINGS).toStrictEqual(json);
  });

  it('Scenario: A malformed key is refused', () => {
    const problems = settingDefinitionProblems(
      withEntry('booking.slot_interval_minutes', {
        key: 'BOOKING interval',
        label_key: 'settings.BOOKING interval.label',
        help_key: 'settings.BOOKING interval.help',
        impact_key: null,
      }),
    );
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((problem) => problem.startsWith('BOOKING interval: '))).toBe(true);
  });

  it('a cross-key bound names a number setting, and the defaults keep it (add-customer-management D9)', () => {
    expect(
      settingDefinitionProblems(
        withEntry('customer.preferred_barber_window', {
          validation: { min: 1, min_key: 'receipt.auto_print' },
        }),
      ),
    ).toStrictEqual([
      'customer.preferred_barber_window: the bound receipt.auto_print is not a number setting',
    ]);
    expect(
      settingDefinitionProblems(withEntry('customer.preferred_barber_min_visits', { default: 6 })),
    ).toStrictEqual([
      // 6 > the window 5, and the window 5 < the minimum 6: the pair no longer fits.
      'customer.preferred_barber_min_visits: the default 6 fails its validation',
      'customer.preferred_barber_window: the default 5 fails its validation',
    ]);
  });

  it('Scenario: A default outside its own validation is refused', () => {
    expect(
      settingDefinitionProblems(withEntry('system.upload_max_mb', { default: 11 })),
    ).toStrictEqual(['system.upload_max_mb: the default 11 fails its validation']);
  });

  it('label_key, help_key and impact_key — and the group, unit and choice labels — exist in my and en', () => {
    expect(
      settingTextProblems(SETTINGS, { my: settingsTexts('my'), en: settingsTexts('en') }),
    ).toStrictEqual([]);
  });

  it('a text key missing in one language is refused and named', () => {
    const my = z
      .looseObject({
        booking: z.looseObject({ slot_interval_minutes: z.record(z.string(), z.unknown()) }),
      })
      .parse(settingsTexts('my'));
    const { impact: _impact, ...slotWithoutImpact } = my.booking.slot_interval_minutes;
    const broken = messageTree.parse({
      ...my,
      booking: { ...my.booking, slot_interval_minutes: slotWithoutImpact },
    });
    expect(settingTextProblems(SETTINGS, { my: broken, en: settingsTexts('en') })).toStrictEqual([
      'my: booking.slot_interval_minutes: no text for settings.booking.slot_interval_minutes.impact',
    ]);
  });

  it('a key declared twice, an unknown scope and text keys of another key are refused', () => {
    expect(settingDefinitionProblems([...json, json[0]])).toStrictEqual([
      'booking.advance_window_days: declared twice',
    ]);
    expect(
      settingDefinitionProblems(withEntry('receipt.auto_print', { scope: 'global' })),
    ).toMatchObject([expect.stringMatching(/^receipt\.auto_print: .* at scope$/)]);
    expect(
      settingDefinitionProblems(
        withEntry('receipt.auto_print', { label_key: 'settings.receipt.autoprint.label' }),
      ),
    ).toStrictEqual(['receipt.auto_print: label_key = settings.<key>.label']);
  });
});

/**
 * The entries of this change and its note: every module but the later changes' (website, stock — each
 * has its own block below).
 */
// The ten payroll rules of add-payroll-runs (their own block below); payroll.manual_allocation stays here.
const PAYROLL_RUN_KEYS: readonly string[] = [
  'payroll.absent_daily_rate_basis',
  'payroll.absent_deduction_enabled',
  'payroll.branch_allocation_basis',
  'payroll.early_leave_deduction_amount',
  'payroll.early_leave_deduction_mode',
  'payroll.late_count_to_absent',
  'payroll.late_deduction_amount',
  'payroll.late_deduction_mode',
  'payroll.period_type',
  'payroll.unpaid_leave_deduction_enabled',
];

const STORE = SETTINGS.filter(
  (entry) =>
    entry.module !== 'website' && entry.module !== 'stock' && !PAYROLL_RUN_KEYS.includes(entry.key),
);

// Design D3 — the fourteen entries, and attendance.default_radius_meters of add-branch-management,
// which merged after this change (design D3 note · add-branch-management design D5), and
// schedule.cross_branch_gap_minutes of add-schedule-patterns (task 1.4 · Schedule & leave).
describe('add-settings-store · settings · The settings of this change and their defaults', () => {
  it('holds the keys of design D3, its notes and add-schedule-patterns in AD-SET-01 group order, by key inside a module', () => {
    expect(STORE.map((entry) => `${entry.module} ${entry.key}`)).toStrictEqual([
      'booking booking.advance_window_days',
      // add-public-booking-modal task 1.2 — Part 3 §10, by key (not client-readable).
      'booking booking.customer_change_cutoff_minutes',
      'booking booking.public_max_services',
      'booking booking.public_rate_limit_per_hour',
      'booking booking.slot_interval_minutes',
      'booking home_service.transport_fee_amount',
      'booking home_service.travel_minutes',
      'schedule schedule.cross_branch_gap_minutes',
      // add-availability-lookup task 1.4 — the half-day cut-off (owner LR5), in the Schedule & leave group.
      'leave leave.half_day_cutoff_time',
      'sales receipt.auto_print',
      'sales receipt.printer_width_mm',
      'sales receipt.thank_you_text',
      // add-discount-codes design D12 — the rounding unit of a percent discount (P4 §12 · owner B6).
      'sales sales.discount_round_to_amount',
      'sales sales.service_charge_enabled',
      'sales sales.service_charge_rate',
      'sales sales.tax_enabled',
      'sales sales.tax_rate',
      'closing closing.cash_difference_tolerance_amount',
      // add-daily-closing task 1.3 — Part 7 §13 (branch-overridable, not client-readable).
      'closing closing.opening_float_amount',
      // add-salaries-pay-tab task 1.6 — Part 5 §17: the manual allocation shares; Payroll group first (screen groups by module run).
      'payroll payroll.manual_allocation',
      // add-attendance-clock task 1.4 — Part 5 §17: the clock switches and limits, by key, before the radius.
      'attendance attendance.gps_required',
      'attendance attendance.max_gps_accuracy_meters',
      'attendance attendance.qr_required',
      'attendance payroll.late_grace_minutes',
      // add-attendance-records task 1.3 — Part 5 §17 (AR1 ★): the automatic clock-out, off by default.
      'attendance attendance.auto_clock_out_after_shift_minutes',
      'attendance attendance.default_radius_meters',
      'dashboard dashboard.show_own_earnings_all',
      'system system.default_language',
      'system system.maintenance',
      'system system.upload_max_mb',
      // add-customer-management design D9 — appended (Part 3 §10).
      'customer customer.preferred_barber_min_visits',
      'customer customer.preferred_barber_window',
    ]);
  });

  it('the twelve keys of the old DEFAULT_SETTINGS keep their values; the new ones their defaults', () => {
    expect(Object.fromEntries(STORE.map((entry) => [entry.key, entry.default]))).toStrictEqual({
      'booking.slot_interval_minutes': 15,
      'booking.advance_window_days': 14,
      'booking.public_max_services': 5, // add-public-booking-modal · owner PB2 ★
      'booking.public_rate_limit_per_hour': 10, // owner PB-E = A
      'booking.customer_change_cutoff_minutes': 120, // owner PB-E = A
      'sales.discount_round_to_amount': 100, // owner B6 — the nearest 100 Ks
      'sales.tax_enabled': false, // D-PAY-08 — OFF
      'sales.service_charge_enabled': false, // D-PAY-08 — OFF
      'sales.service_charge_rate': 0, // add-tax-service-charge D6 — a rate of 0 charges nothing
      'sales.tax_rate': 0,
      'closing.cash_difference_tolerance_amount': 0,
      'closing.opening_float_amount': 0, // OPEN-05 A
      'home_service.transport_fee_amount': 0, // 0 = the shop pays (D-SVC-06)
      'system.default_language': 1, // 1 MY (D-PLT-03)
      'system.upload_max_mb': 10,
      'receipt.printer_width_mm': 58, // D-PAY-07
      'receipt.auto_print': false, // REC-37
      'dashboard.show_own_earnings_all': false, // D-DSH-03
      'home_service.travel_minutes': 30, // D-SCH-03
      'schedule.cross_branch_gap_minutes': 60, // D-SCH-02 (add-schedule-patterns)
      'leave.half_day_cutoff_time': '13:00', // D-LV-05 (add-availability-lookup)
      // New in this change: no thank-you line (owner SS1); maintenance off (D-PLT-08).
      'receipt.thank_you_text': null,
      'system.maintenance': { enabled: false },
      // add-branch-management design D5 — Part 5 §17; a new branch's radius (P1.BR.02).
      'attendance.default_radius_meters': 100,
      // add-attendance-clock task 1.4 — owner AC2 ★ (grace 0 = every minute counts), owner AC-S2 = A.
      'attendance.gps_required': true,
      'attendance.max_gps_accuracy_meters': 100,
      'attendance.qr_required': true,
      'payroll.late_grace_minutes': 0,
      // add-attendance-records task 1.3 — D-ATT-04 ★ (0 = off).
      'attendance.auto_clock_out_after_shift_minutes': 0,
      'payroll.manual_allocation': {}, // add-salaries-pay-tab — no shares stored yet
      // add-customer-management design D9 — 3 of the last 5 (D-CUS-08 · owner #6).
      'customer.preferred_barber_min_visits': 3,
      'customer.preferred_barber_window': 5,
    });
  });

  it('Scenario: The client-readable set — the ten keys of P1.SET.02 and the half-day cut-off (v1.8 · owner LR5)', () => {
    expect(
      STORE.filter((entry) => entry.client_readable)
        .map((entry) => entry.key)
        .sort(),
    ).toStrictEqual(
      [
        'booking.slot_interval_minutes',
        'booking.advance_window_days',
        'sales.tax_enabled',
        'sales.service_charge_enabled',
        'closing.cash_difference_tolerance_amount',
        'home_service.transport_fee_amount',
        'system.default_language',
        'system.upload_max_mb',
        'receipt.printer_width_mm',
        'receipt.auto_print',
        'leave.half_day_cutoff_time',
      ].sort(),
    );
  });

  it('Scenario: Which keys allow a branch override — the three of Part 2 / 4 and closing.opening_float_amount', () => {
    expect(
      STORE.filter((entry) => entry.scope === 'branch').map((entry) => entry.key),
    ).toStrictEqual([
      'home_service.transport_fee_amount',
      'home_service.travel_minutes',
      'receipt.printer_width_mm',
      'closing.opening_float_amount',
    ]);
  });

  it('read-only: system.maintenance (P1.SYS.03) and the manual allocation shares (P5.EPY.05); the tax and service-charge switches are writable (add-tax-service-charge D6)', () => {
    expect(
      STORE.filter((entry) => 'read_only' in entry && entry.read_only).map((entry) => entry.key),
    ).toStrictEqual(['payroll.manual_allocation', 'system.maintenance']);
  });

  it('an impact note on the slot interval, the advance window, the transport fee, the four tax and service-charge keys and the tolerance', () => {
    expect(
      STORE.filter((entry) => entry.impact_key !== null).map((entry) => entry.key),
    ).toStrictEqual([
      'booking.advance_window_days',
      'booking.slot_interval_minutes',
      'home_service.transport_fee_amount', // owner SS3 = C, 02/Nov/2026
      'sales.discount_round_to_amount', // add-discount-codes D12
      // add-tax-service-charge D6 — owner texts of 26/Nov/2026.
      'sales.service_charge_enabled',
      'sales.service_charge_rate',
      'sales.tax_enabled',
      'sales.tax_rate',
      'closing.cash_difference_tolerance_amount',
      'closing.opening_float_amount',
    ]);
  });

  it('the limits of owner SS3 and the choices of D-BKG-07, D-PAY-07 and D-PLT-03', () => {
    expect(Object.fromEntries(STORE.map((entry) => [entry.key, entry.validation]))).toStrictEqual({
      'booking.advance_window_days': { unit: 'days', min: 0 },
      'booking.customer_change_cutoff_minutes': { unit: 'minutes', min: 0 },
      'booking.public_max_services': { min: 1, max: 100 },
      'booking.public_rate_limit_per_hour': { min: 1 },
      'booking.slot_interval_minutes': { unit: 'minutes', choices: [5, 10, 15, 30] },
      'home_service.transport_fee_amount': { unit: 'MMK', min: 0 },
      'home_service.travel_minutes': { unit: 'minutes', min: 0 },
      'schedule.cross_branch_gap_minutes': { unit: 'minutes', min: 0 },
      'leave.half_day_cutoff_time': {},
      'receipt.auto_print': {},
      'receipt.printer_width_mm': { unit: 'mm', choices: [58, 80] },
      'receipt.thank_you_text': { max_length: 200, nullable: true },
      'sales.discount_round_to_amount': { unit: 'MMK', choices: [1, 50, 100, 500] },
      'sales.service_charge_enabled': {},
      'sales.service_charge_rate': { unit: '%', min: 0, max: 100 },
      'sales.tax_enabled': {},
      'sales.tax_rate': { unit: '%', min: 0, max: 100 },
      'closing.cash_difference_tolerance_amount': { unit: 'MMK', min: 0 },
      'closing.opening_float_amount': { unit: 'MMK', min: 0 },
      'attendance.default_radius_meters': { min: 10, max: 2000 },
      'attendance.gps_required': {},
      'attendance.max_gps_accuracy_meters': { unit: 'meters', min: 10, max: 2000 },
      'attendance.qr_required': {},
      'payroll.late_grace_minutes': { unit: 'minutes', min: 0 },
      'attendance.auto_clock_out_after_shift_minutes': { unit: 'minutes', min: 0 },
      'payroll.manual_allocation': {},
      'dashboard.show_own_earnings_all': {},
      'system.default_language': { choices: [1, 2] },
      'system.maintenance': {},
      'system.upload_max_mb': { unit: 'MB', min: 1, max: 10 },
      // owner CM3 — whole numbers ≥ 1, no maximum, min ≤ window.
      'customer.preferred_barber_min_visits': {
        min: 1,
        max_key: 'customer.preferred_barber_window',
      },
      'customer.preferred_barber_window': {
        min: 1,
        min_key: 'customer.preferred_barber_min_visits',
      },
    });
  });

  // add-discount-codes task 1.7 — "The rounding unit is a company setting": company scope, choice 1 / 50 /
  // 100 / 500, default 100, not client-readable, writable; 75 is refused by the validation (D12).
  it('sales.discount_round_to_amount: company, default 100, not client-readable, writable', () => {
    const entry = SETTINGS.find((setting) => setting.key === 'sales.discount_round_to_amount');
    expect(entry).toMatchObject({ scope: 'company', client_readable: false, default: 100 });
    expect(entry).not.toHaveProperty('read_only');
  });

  it('Scenario: A value outside the choices — 75 is refused, 1 / 50 / 100 / 500 are not', () => {
    const entry = (value: number) =>
      withEntry('sales.discount_round_to_amount', { default: value });
    expect(settingDefinitionProblems(entry(75))).toStrictEqual([
      'sales.discount_round_to_amount: the default 75 fails its validation',
    ]);
    for (const value of [1, 50, 100, 500]) {
      expect(settingDefinitionProblems(entry(value))).toStrictEqual([]);
    }
  });

  it('Scenario: The two rates are company settings of whole percent from 0 to 100, not client-readable (D6)', () => {
    for (const key of ['sales.service_charge_rate', 'sales.tax_rate'] as const) {
      const entry = SETTINGS.find((candidate) => candidate.key === key);
      expect(entry).toMatchObject({
        module: 'sales',
        type: 'number',
        default: 0,
        scope: 'company',
        client_readable: false,
        validation: { unit: '%', min: 0, max: 100 },
        impact_key: `settings.${key}.impact`,
      });
      expect(entry).not.toHaveProperty('read_only');
    }
    for (const key of ['sales.service_charge_enabled', 'sales.tax_enabled'] as const) {
      const entry = SETTINGS.find((candidate) => candidate.key === key);
      expect(entry).not.toHaveProperty('read_only');
      expect(entry).toMatchObject({ client_readable: true, impact_key: `settings.${key}.impact` });
    }
  });

  it('a default is handed out as a copy, so a caller cannot change it', () => {
    const value = settingDefault('system.maintenance') as { enabled: boolean };
    value.enabled = true;
    expect(settingDefault('system.maintenance')).toStrictEqual({ enabled: false });
  });
});

// add-website-management task 1.3 — spec "The nine `site.*` keys are settings written only through the
// website" (Part 8 §17 · P8-RULE-11 · D-PLT-16 · design D3 · proposal reading 2): module website,
// company scope, not client-readable, read-only for P1.SET.03 / 04, the §17 defaults and bounds.
// change-home-page-design task 1.2 — spec "The thirteen `site.*` keys …" (Part 8 §17 v1.8 · design D1): the
// four About and gallery entries join the nine, with the same scope, read-only rule and label keys.
describe('add-website-management · website · The thirteen site.* keys', () => {
  const site = SETTINGS.filter((entry) => entry.module === 'website');

  it('holds the thirteen keys after Stock and before Dashboard (AD-SET-01), by key', () => {
    // AD-SET-01: Payroll & attendance, Stock (add-product-lines), Website, Dashboard.
    const modules = SETTINGS.map((entry) => entry.module);
    expect(modules.indexOf('website')).toBe(modules.lastIndexOf('stock') + 1);
    expect(modules.lastIndexOf('website') + 1).toBe(modules.indexOf('dashboard'));
    expect(
      site.map((entry) => [entry.key, entry.type, entry.default, entry.validation]),
    ).toStrictEqual([
      ['site.about_attachment_id', 'uuid', null, { nullable: true }],
      ['site.about_text', 'text_mm_en', { mm: '', en: null }, { max_length: 1000, min_length: 0 }],
      ['site.about_title', 'text_mm_en', { mm: '', en: null }, { max_length: 80, min_length: 0 }],
      ['site.announcement', 'json', null, {}],
      ['site.cover_attachment_id', 'uuid', null, { nullable: true }],
      ['site.gallery', 'json', [], {}],
      [
        'site.hero_subtitle',
        'text_mm_en',
        { mm: '', en: null },
        { max_length: 160, min_length: 0 },
      ],
      ['site.hero_title', 'text_mm_en', { mm: '', en: null }, { max_length: 80, min_length: 0 }],
      [
        'site.seo_description',
        'text_mm_en',
        null,
        { max_length: 160, min_length: 0, nullable: true },
      ],
      ['site.seo_title', 'text_mm_en', null, { max_length: 70, min_length: 0, nullable: true }],
      ['site.share_image_attachment_id', 'uuid', null, { nullable: true }],
      ['site.show_barbers', 'boolean', false, {}],
      ['site.show_prices', 'boolean', false, {}],
    ]);
  });

  it('company scope, not client-readable, read-only, a label and no help or impact text', () => {
    for (const entry of site) {
      expect(entry).toMatchObject({
        scope: 'company',
        client_readable: false,
        read_only: true,
        label_key: `settings.${entry.key}.label`,
        help_key: null,
        impact_key: null,
      });
    }
  });

  it('a site default is handed out as a copy', () => {
    expect(settingDefault('site.hero_title')).toStrictEqual({ mm: '', en: null });
    expect(settingDefault('site.show_prices')).toBe(false);
    expect(settingDefault('site.gallery')).toStrictEqual([]);
    expect(settingDefault('site.about_title')).toStrictEqual({ mm: '', en: null });
  });
});

// add-attendance-clock task 1.4 — spec "Four company settings control the clock" (Part 5 §17 · Part 1 §8 ·
// P1-RULE-08 · D-PLT-16 · owner AC2 ★ · AC-S2 = A): company scope only (a branch override is refused as
// `setting_scope`), none client-readable (the clock screen gets its mode from P5.ATT.01).
// add-attendance-records task 1.3 — spec "The automatic clock-out is a company setting, off by default" (Part 5 §17
// · P5-RULE-14 · D-ATT-04 ★ · AR1 ★): company scope, not client-readable, default 0 (off), minutes from 0 with
// no maximum; the values are in values.test.ts.
describe('add-attendance-records · attendance · The automatic clock-out is a company setting, off by default', () => {
  const entry = SETTINGS.find(
    (candidate) => candidate.key === 'attendance.auto_clock_out_after_shift_minutes',
  );

  it('is a company-only number in the Payroll & attendance group, default 0, not client-readable', () => {
    expect(entry).toMatchObject({
      module: 'attendance',
      type: 'number',
      default: 0,
      scope: 'company',
      client_readable: false,
      validation: { unit: 'minutes', min: 0 },
      label_key: 'settings.attendance.auto_clock_out_after_shift_minutes.label',
      help_key: 'settings.attendance.auto_clock_out_after_shift_minutes.help',
      impact_key: null,
    });
    expect(entry !== undefined && 'max' in entry.validation).toBe(false);
  });
});

describe('add-attendance-clock · attendance · Four company settings control the clock', () => {
  const clock = SETTINGS.filter((entry) =>
    [
      'attendance.qr_required',
      'attendance.gps_required',
      'attendance.max_gps_accuracy_meters',
      'payroll.late_grace_minutes',
    ].includes(entry.key),
  );

  it('holds the four entries in the Payroll & attendance group, company scope, not client-readable', () => {
    expect(clock.map((entry) => entry.key)).toStrictEqual([
      'attendance.gps_required',
      'attendance.max_gps_accuracy_meters',
      'attendance.qr_required',
      'payroll.late_grace_minutes',
    ]);
    for (const entry of clock) {
      expect(entry).toMatchObject({
        module: 'attendance',
        scope: 'company',
        client_readable: false,
        impact_key: null,
        label_key: `settings.${entry.key}.label`,
        help_key: `settings.${entry.key}.help`,
      });
      expect('read_only' in entry).toBe(false);
    }
  });

  it('none of the four is a branch setting', () => {
    expect(clock.filter((entry) => entry.scope === 'branch')).toStrictEqual([]);
  });

  it('every key has its label and help text in my and en', () => {
    expect(
      settingTextProblems(clock, { my: settingsTexts('my'), en: settingsTexts('en') }),
    ).toStrictEqual([]);
  });
});

// add-salaries-pay-tab task 1.6 — spec "The shares of all employees live in one company setting" (Part 5
// §17 · D-PLT-16 · design D5): module payroll, json, default {}, company scope, not client-readable,
// read-only (P1.SET.03 / 04 answer 400 setting_scope), a label and a help text in both languages.
describe('add-salaries-pay-tab · payroll · payroll.manual_allocation', () => {
  const entry = SETTINGS.find((candidate) => candidate.key === 'payroll.manual_allocation');

  it('is defined as a company-scope read-only json setting that no client reads', () => {
    expect(entry).toMatchObject({
      module: 'payroll',
      type: 'json',
      default: {},
      scope: 'company',
      client_readable: false,
      read_only: true,
      help_key: 'settings.payroll.manual_allocation.help',
      impact_key: null,
    });
  });

  it('has its texts in my and en', () => {
    expect(
      settingTextProblems(SETTINGS, { my: settingsTexts('my'), en: settingsTexts('en') }),
    ).toStrictEqual([]);
  });
});

// add-product-lines task 1.3 — spec "The refund write-off reason is a company setting" (Part 6 §13 ·
// P1-RULE-08 · D-STK-05 · AD-SET-01 · PL8 ★ · design D3): the key, its type and default, its place.
describe('add-product-lines · settings · stock.refund_damaged_reason_id', () => {
  const entry = SETTINGS.find((candidate) => candidate.key === 'stock.refund_damaged_reason_id');

  it('is defined as the spec says', () => {
    expect(entry).toStrictEqual({
      key: 'stock.refund_damaged_reason_id',
      module: 'stock',
      type: 'ref:stock_adjustment_reasons',
      default: REFUND_DAMAGED_REASON_ID,
      scope: 'company',
      client_readable: false,
      validation: {},
      label_key: 'settings.stock.refund_damaged_reason_id.label',
      help_key: 'settings.stock.refund_damaged_reason_id.help',
      impact_key: null,
    });
  });

  it('the default is the seeded write-off reason and a UUID (Scenario: The admin sees the default)', () => {
    expect(settingDefault('stock.refund_damaged_reason_id')).toBe(REFUND_DAMAGED_REASON_ID);
    expect(
      valueSchema(settingEntry('stock.refund_damaged_reason_id')).safeParse(entry?.default),
    ).toMatchObject({ success: true });
  });

  it('sits after attendance.default_radius_meters and before the website keys and the dashboard key', () => {
    const keys = SETTING_KEYS;
    const at = keys.indexOf('stock.refund_damaged_reason_id');
    expect(keys[at - 1]).toBe('attendance.default_radius_meters');
    expect(keys.indexOf('dashboard.show_own_earnings_all')).toBeGreaterThan(at);
  });

  it('is not client-readable, so /me.settings never carries it (Scenario: Not for the client)', () => {
    expect(
      SETTINGS.filter((candidate) => candidate.client_readable).map((candidate) => candidate.key),
    ).not.toContain('stock.refund_damaged_reason_id');
  });
});

// add-payroll-runs task 1.4 — settings spec "Ten payroll rules are company settings with the defaults of
// Part 5" (API Part 5 §17 · D-PAYR-01 · D-PAYR-05 · D-PAYR-08): module payroll, company scope only (a branch
// write is 400 `setting_scope`), not client-readable, label and help keys of their own key.
describe('add-payroll-runs · settings · Ten payroll rules are company settings', () => {
  const PAYROLL = SETTINGS.filter((entry) => PAYROLL_RUN_KEYS.includes(entry.key));
  const valueOf = (key: SettingKey) => valueSchema(settingEntry(key), {});

  it('Scenario: Defaults — the ten keys and their values', () => {
    expect(Object.fromEntries(PAYROLL.map((entry) => [entry.key, entry.default]))).toStrictEqual({
      'payroll.absent_daily_rate_basis': 1,
      'payroll.absent_deduction_enabled': false,
      'payroll.branch_allocation_basis': 1,
      'payroll.early_leave_deduction_amount': 0,
      'payroll.early_leave_deduction_mode': 0,
      'payroll.late_count_to_absent': 0,
      'payroll.late_deduction_amount': 0,
      'payroll.late_deduction_mode': 0,
      'payroll.period_type': 1,
      'payroll.unpaid_leave_deduction_enabled': false,
    });
  });

  it('Scenario: No branch override — company scope, server-side only, texts of the key', () => {
    for (const entry of PAYROLL) {
      expect(entry).toMatchObject({
        scope: 'company',
        client_readable: false,
        label_key: `settings.${entry.key}.label`,
        help_key: `settings.${entry.key}.help`,
        impact_key: null,
      });
      expect(entry).not.toHaveProperty('read_only');
    }
  });

  it('the choice sets and the amount limits of Part 5 §17', () => {
    expect(Object.fromEntries(PAYROLL.map((entry) => [entry.key, entry.validation]))).toStrictEqual(
      {
        'payroll.absent_daily_rate_basis': { choices: [1, 2, 3] },
        'payroll.absent_deduction_enabled': {},
        'payroll.branch_allocation_basis': { choices: [1, 2, 3] },
        'payroll.early_leave_deduction_amount': { unit: 'MMK', min: 0 },
        'payroll.early_leave_deduction_mode': { choices: [0, 1, 2] },
        'payroll.late_count_to_absent': { min: 0 },
        'payroll.late_deduction_amount': { unit: 'MMK', min: 0 },
        'payroll.late_deduction_mode': { choices: [0, 1, 2] },
        'payroll.period_type': { choices: [1, 2, 3, 4] },
        'payroll.unpaid_leave_deduction_enabled': {},
      },
    );
  });

  it('Scenario: Invalid values — 5, -1 and 1.5 are refused, the valid ones pass', () => {
    expect(valueOf('payroll.period_type').safeParse(5).success).toBe(false);
    expect(valueOf('payroll.late_deduction_amount').safeParse(-1).success).toBe(false);
    expect(valueOf('payroll.late_count_to_absent').safeParse(1.5).success).toBe(false);
    expect(valueOf('payroll.late_deduction_mode').safeParse(3).success).toBe(false);
    expect(valueOf('payroll.period_type').safeParse(2).success).toBe(true);
    expect(valueOf('payroll.late_deduction_amount').safeParse(100).success).toBe(true);
    expect(valueOf('payroll.late_count_to_absent').safeParse(3).success).toBe(true);
  });
});
