'use client';

import { useTranslations } from 'next-intl';

import type { Messages } from '@point/i18n';

import { BRANCH_CODES } from '../../lib/branches/access';
import { ADJUSTMENT_REASON_CODES } from '../../lib/adjustment-reasons/access';
import { CANCEL_REASON_CODES } from '../../lib/cancel-reasons/access';
import { ELIGIBILITY_CODES } from '../../lib/eligibility/access';
import { LEAVE_TYPE_CODES } from '../../lib/leave-types/access';
import { NOTIFICATION_TYPE_CODES } from '../../lib/notification-types/access';
import { PRICE_CODES } from '../../lib/prices/access';
import { SERVICE_CODES } from '../../lib/services/access';
import { useCan } from '../../lib/session/grants';
import { seesCompany } from './company-access';

// The Settings menu (AD-NAV-02 · AD-NAV-03 · add-company-profile design D8 and "Shared pieces" — the
// first Dev 1 wave-1 change to merge creates it, the others add their screen): one list of screens,
// in the order of AD-NAV-02's Settings row, read by the rail's Settings module (last, from 768 px)
// and by the Settings list of the More screen (phone). A screen is shown only to a user whose grants
// reach it (AD-NAV-02 · AD-PERM-02 — hidden, never disabled); with no screen shown, Settings itself
// is hidden. Each screen's label is `settings.nav.<key>`.

type Can = ReturnType<typeof useCan>;

/** The item keys of `settings.nav` — every key but the menu's own title. */
export type SettingsScreenKey = Exclude<keyof Messages['settings']['nav'], 'title'>;

interface SettingsScreenEntry {
  readonly key: SettingsScreenKey;
  readonly href: string;
  /** Whether the user's grants show the screen (can() — AD-PERM-03). */
  readonly visible: (can: Can) => boolean;
}

/** The screens of Settings, in AD-NAV-02 order. Each change adds its own entry here. */
const SCREENS: readonly SettingsScreenEntry[] = [
  // add-company-profile — any `company.*` code (AD-NAV-02 · design D8).
  { key: 'company', href: '/settings/company', visible: seesCompany },
  // add-branch-management — Settings › Branches for a holder of any branch.* code at any scope
  // (branch.view⁺ — AD-PERM-03 · design D9).
  {
    key: 'branches',
    href: '/settings/branches',
    visible: (can) => BRANCH_CODES.some((code) => can(code)),
  },
  // add-service-catalogue — Settings › Services & categories for a holder of any service.* code at any
  // scope (service.view⁺ — AD-NAV-02 · AD-PERM-03 · design D11), after Branches.
  {
    key: 'services',
    href: '/settings/services',
    visible: (can) => SERVICE_CODES.some((code) => can(code)),
  },
  // add-settings-store — Additional settings for any `settings.*` code (settings.view⁺, mixed — design
  // D10); Maintenance mode for company-scope settings.update only (P1.SYS.03 · AD-NAV-08), last.
  {
    key: 'additional',
    href: '/settings/additional',
    visible: (can) => can('settings.view') || can('settings.update'),
  },
  // add-service-eligibility — Settings › Eligibility for a holder of any eligibility.* code (eligibility.view⁺
  // — AD-NAV-02 · AD-PERM-03 · design D6): after the catalogue screens, before the master lists.
  {
    key: 'eligibility',
    href: '/settings/eligibility',
    visible: (can) => ELIGIBILITY_CODES.some((code) => can(code)),
  },
  // add-service-prices — Settings › Prices for a holder of any price.* code at some branch (price.view⁺ —
  // AD-NAV-02 · AD-PERM-03 · owner SP7), after Eligibility.
  {
    key: 'prices',
    href: '/settings/prices',
    visible: (can) => PRICE_CODES.some((code) => can(code)),
  },
  // add-leave-types — Settings › Leave types for a holder of any leave_type.* code (leave_type.view⁺ —
  // AD-NAV-02 · AD-PERM-03 · design D9), after Additional settings in AD-NAV-02's order.
  {
    key: 'leaveTypes',
    href: '/settings/leave-types',
    visible: (can) => LEAVE_TYPE_CODES.some((code) => can(code)),
  },
  // add-booking-cancel-reasons — Settings › Cancel reasons for a holder of any booking_cancel_reason.*
  // code (booking_cancel_reason.view⁺ — AD-NAV-02 · AD-PERM-03 · design D9).
  {
    key: 'cancelReasons',
    href: '/settings/cancel-reasons',
    visible: (can) => CANCEL_REASON_CODES.some((code) => can(code)),
  },
  // add-product-catalogue — Settings › Stock adjustment reasons for a holder of any stock_adjustment_reason.*
  // code (stock_adjustment_reason.view⁺ — AD-NAV-02 · AD-PERM-03 · design D11).
  {
    key: 'stock_adjustment_reasons',
    href: '/settings/stock-adjustment-reasons',
    visible: (can) => ADJUSTMENT_REASON_CODES.some((code) => can(code)),
  },
  // add-notifications-inbox — Settings › Notification types for a holder of any notification.* code at any scope
  // (notification.view⁺ — AD-NAV-02 · AD-PERM-03 · design D12), before Maintenance mode.
  {
    key: 'notificationTypes',
    href: '/settings/notification-types',
    visible: (can) => NOTIFICATION_TYPE_CODES.some((code) => can(code)),
  },
  {
    key: 'maintenance',
    href: '/settings/maintenance',
    visible: (can) => can('settings.update', { level: 'company' }),
  },
];

export interface SettingsScreen {
  readonly key: SettingsScreenKey;
  /** Translated. */
  readonly label: string;
  readonly href: string;
}

/** The Settings screens the signed-in user may open, in menu order. */
export function useSettingsScreens(): readonly SettingsScreen[] {
  const t = useTranslations('settings.nav');
  const can = useCan();
  return SCREENS.filter((screen) => screen.visible(can)).map((screen) => ({
    key: screen.key,
    label: t(screen.key),
    href: screen.href,
  }));
}

/** The screen the path belongs to (`/settings/company` and below), if any. */
export function settingsScreenOf(
  screens: readonly SettingsScreen[],
  pathname: string,
): SettingsScreen | undefined {
  return screens.find(
    (screen) => pathname === screen.href || pathname.startsWith(`${screen.href}/`),
  );
}
