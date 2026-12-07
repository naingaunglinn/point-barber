import { describe, expect, it } from 'vitest';

import { anchorOf, MANIFEST } from './manifest';
import { CATALOGUE_SECTIONS } from './sections';

// ui-foundation "Every shared component has a demo" (AD-IMPL-02 · AD-IMPL-06 · design D12): the 38
// names of AD-IMPL-02 and the 11 supporting names — 49 entries, each with at least one demo (ActionMenu
// and ChoiceGroup added with tasks 11.27–11.31; Switch with add-settings-store task 5.1; UnsavedChanges with
// add-unsaved-changes-guard task 1.9).
const AD_IMPL_02 = [
  'AppShell',
  'BranchSwitcher',
  'BottomNav',
  'PageHeader',
  'FilterBar',
  'DataTable',
  'CardList',
  'StatusBadge',
  'FlagChip',
  'EmployeeChip',
  'MoneyInput',
  'MoneyText',
  'PhoneInput',
  'BilingualInput',
  'DateInput',
  'DateText',
  'TimeSlotPicker',
  'OptionPicker',
  'PriceGridEditor',
  'ReasonDialog',
  'ConfirmDialog',
  'Drawer',
  'Sheet',
  'Stepper',
  'EmptyState',
  'ErrorState',
  'LockBanner',
  'OfflineBanner',
  'PermissionGate',
  'can',
  'NotificationBell',
  'ApprovalCard',
  'QrScanner',
  'ReceiptRenderer',
  'AttachmentUploader',
  'KpiTile',
  'BarChart',
  'LineChart',
];
const SUPPORTING = [
  'Button',
  'FormField',
  'Dialog',
  'Skeleton',
  'Toaster',
  'LanguageSwitch',
  'DataText',
  'ActionMenu',
  'ChoiceGroup',
  'CheckboxGroup',
  'Switch',
  'UnsavedChanges',
];

/** Names without a demo yet — none since ReceiptRenderer (task 7.37, owner answers of 12/Oct/2026). */
const PENDING: readonly string[] = [];

describe('catalogue manifest', () => {
  it('Scenario: Every shared component has a demo — 38 + 12 names, each with at least one demo', () => {
    expect(AD_IMPL_02).toHaveLength(38);
    expect(SUPPORTING).toHaveLength(12);
    const expected = [...AD_IMPL_02, ...SUPPORTING].filter((name) => !PENDING.includes(name));
    expect(MANIFEST.map((entry) => entry.name).sort()).toEqual([...expected].sort());
    for (const entry of MANIFEST) expect(entry.demos.length).toBeGreaterThan(0);
  });

  it('every entry sits in a catalogue section and has unique anchors and demo ids', () => {
    const sections = new Set<string>(CATALOGUE_SECTIONS.map((section) => section.id));
    const anchors = MANIFEST.map((entry) => anchorOf(entry.name));
    expect(new Set(anchors).size).toBe(anchors.length);
    for (const entry of MANIFEST) {
      expect(sections.has(entry.section)).toBe(true);
      const ids = entry.demos.map((demo) => demo.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(anchorOf('MoneyInput')).toBe('money-input');
  });
});
