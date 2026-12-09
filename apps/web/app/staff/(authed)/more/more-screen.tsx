'use client';

import {
  CalendarClock,
  CalendarDays,
  CalendarOff,
  ChartColumn,
  ChevronRight,
  ClipboardCheck,
  Clock,
  QrCode,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useId } from 'react';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';
import { Button, LanguageSwitch, PageHeader } from '@point/ui';

import { useMoneyScreens } from '../../../../components/commission/money-nav';
import { useSettingsScreens } from '../../../../components/settings/settings-nav';
import { useStockScreens } from '../../../../components/stock/stock-nav';
import { useHasReports } from '../../../../lib/reports/access';
import { useWebsiteScreens } from '../../../../components/website/website-nav';
import { useAttendanceQrAccess } from '../../../../lib/attendance/access';
import { holdsAnyBooking } from '../../../../lib/calendar/access';
import { useCustomerAccess } from '../../../../lib/customers/access';
import { useHasEmployeeCode } from '../../../../lib/employees/access';
import { useHasRoleCode } from '../../../../lib/roles/access';
import { useHasLeaveCode } from '../../../../lib/leave/access';
import { useScheduleAccess } from '../../../../lib/schedule/access';
import { useSetLanguage, useSignOut } from '../../../../lib/session/session-layer';
import { useCan } from '../../../../lib/session/grants';
import { useMe } from '../../../../lib/session/use-me';

// More — the last item of the phone's bottom navigation (AD-NAV-01 · AD-LAY-03 · AD-NAV-07 ·
// add-walkin-visit-checkout task 10.1, owner 28/Oct/2026): the items of the user menu that exist now — who
// is signed in, the MM / EN switch (saved on the account, AD-L10N-06) and Sign out. On a phone the top bar
// has no user menu, so this is where they live; the modules of later changes join this menu. The Sales
// section (add-receipts-list-lookup owner RL4) holds Receipts, open to everyone (no code), above Settings. The
// Settings list (AD-NAV-02 · add-company-profile design D8 · proposal reading 13) holds the Settings screens the
// user may open; it is not shown when there is none. The Website list (add-website-management — owner
// WM1 ★: on a phone Website sits in More) works the same way. Customers (add-customer-management design D11 ·
// AD-NAV-02) has its entry here for every holder of a `customer.*` code. Team › Leave (add-leave-requests
// design D10) is there for every holder of a `leave.*` code, and *My leave* for everyone. Team › Employees
// (add-employee-management design D12 · AD-NAV-02) is there for every holder of an `employee.*` code.
// The Money list (add-commission-plans design D9 · AD-NAV-02) holds Commission plans for a company-scope holder
// of a `commission.*` code. Calendar (add-booking-calendar design D7 · owner CAL-3 ★) is the first entry after
// the user's name for every holder of a `booking.*` code — the way to it for those whose bottom navigation has
// no Calendar item.
/** Between a module and its screen: "Team › Schedule". */
const BREADCRUMB = ' › ';

export function MoreScreen() {
  const tCommon = useTranslations('common.action');
  const t = useTranslations('auth.landing');
  const tSettings = useTranslations('settings.nav');
  const tWebsite = useTranslations('website.nav');
  const tStock = useTranslations('stock.nav');
  const tMoney = useTranslations('money.nav');
  const tReports = useTranslations('reports.nav');
  const tCustomer = useTranslations('customer.nav');
  const tToday = useTranslations('today.nav');
  const tBooking = useTranslations('booking.nav');
  const tTeam = useTranslations('team.nav');
  const tMe = useTranslations('me.nav');
  const tNav = useTranslations('nav');
  const tCalendar = useTranslations('calendar');
  const can = useCan();
  const calendar = holdsAnyBooking(can);
  const tReceipts = useTranslations('receipts');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const me = useMe().data;
  const setLanguage = useSetLanguage();
  const signOut = useSignOut();
  const settings = useSettingsScreens();
  const customers = useCustomerAccess().any;
  const team = useScheduleAccess().any;
  const attendanceQr = useAttendanceQrAccess().any;
  const teamLeave = useHasLeaveCode();
  const teamEmployees = useHasEmployeeCode();
  const teamRoles = useHasRoleCode();
  const website = useWebsiteScreens();
  const stock = useStockScreens();
  const money = useMoneyScreens();
  const reports = useHasReports();
  const salesHeading = useId();
  if (me === undefined) return null;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="more">
      {/* The page title is the screen's name (WCAG 2.4.2 · AD-A11Y-01 — task 13.8). */}
      <title>{tCommon('more')}</title>
      <PageHeader title={tCommon('more')} />
      <section className="grid gap-1">
        <p className="text-sm text-muted-foreground">{t('signedInAs')}</p>
        <Link
          href="/profile"
          className="w-fit text-xl font-semibold underline-offset-4 hover:underline"
          data-testid="more-name"
        >
          {localized(me.employee, 'name', locale)}
        </Link>
      </section>
      {calendar ? (
        <nav aria-label={tCalendar('title')} className="grid gap-1" data-testid="more-calendar-nav">
          <MoreLink
            href="/calendar"
            testId="more-calendar"
            label={tCalendar('title')}
            icon={<CalendarDays aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
          />
        </nav>
      ) : null}
      <nav aria-labelledby={salesHeading} className="grid gap-1" data-testid="more-sales">
        <h2 id={salesHeading} className="text-sm text-muted-foreground">
          {tToday('sales')}
        </h2>
        <ul className="grid divide-y divide-border rounded-md border border-border">
          <li>
            <Link
              href="/bookings"
              data-testid="more-sales-bookings"
              className="flex min-h-12 items-center justify-between gap-2 px-3 font-semibold break-words hover:bg-muted"
            >
              <span>{tBooking('title')}</span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
          <li>
            <Link
              href="/receipts"
              data-testid="more-sales-receipts"
              className="flex min-h-12 items-center justify-between gap-2 px-3 font-semibold break-words hover:bg-muted"
            >
              <span>{tReceipts('title')}</span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        </ul>
      </nav>
      {customers ? (
        <nav
          aria-label={tCustomer('title')}
          className="grid gap-1"
          data-testid="more-customers-nav"
        >
          <Link
            href="/customers"
            data-testid="more-customers"
            className="flex min-h-12 items-center justify-between gap-2 rounded-md border border-border px-3 font-semibold break-words hover:bg-muted"
          >
            <span className="flex items-center gap-2">
              <Users aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              {tCustomer('title')}
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        </nav>
      ) : null}
      {team || teamLeave || teamEmployees || teamRoles || attendanceQr ? (
        <nav aria-label={tTeam('title')} className="grid gap-1" data-testid="more-team-nav">
          {team ? (
            <MoreLink
              href="/team/schedule"
              testId="more-team-schedule"
              label={[tTeam('title'), tTeam('schedule')].join(BREADCRUMB)}
            />
          ) : null}
          {teamLeave ? (
            <MoreLink
              href="/team/leave"
              testId="nav-team-leave"
              label={[tTeam('title'), tTeam('leave')].join(BREADCRUMB)}
            />
          ) : null}
          {attendanceQr ? (
            <MoreLink
              href="/team/attendance/qr"
              testId="more-team-attendance-qr"
              label={[tTeam('title'), tTeam('attendance'), tTeam('attendanceQr')].join(BREADCRUMB)}
              icon={<QrCode aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
            />
          ) : null}
          {teamEmployees ? (
            <Link
              href="/employees"
              data-testid="more-team-employees"
              className="flex min-h-12 items-center justify-between gap-2 rounded-md border border-border px-3 font-semibold break-words hover:bg-muted"
            >
              <span>{[tTeam('title'), tTeam('employees')].join(BREADCRUMB)}</span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          ) : null}
          {teamRoles ? (
            <MoreLink
              href="/roles"
              testId="more-team-roles"
              label={[tTeam('title'), tTeam('roles')].join(BREADCRUMB)}
            />
          ) : null}
        </nav>
      ) : null}
      <nav aria-label={tMe('schedule')} className="grid gap-1" data-testid="more-me-nav">
        <MoreLink
          href="/me/schedule"
          testId="more-my-schedule"
          label={tMe('schedule')}
          icon={<CalendarClock aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
        />
        <MoreLink
          href="/me/leave"
          testId="nav-me-leave"
          label={tMe('leave')}
          icon={<CalendarOff aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
        />
        <MoreLink
          href="/me/clock"
          testId="more-clock"
          label={tMe('clock')}
          icon={<Clock aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
        />
        <MoreLink
          href="/me/attendance"
          testId="more-my-attendance"
          label={tMe('attendance')}
          icon={<ClipboardCheck aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
        />
        {can('earnings.view_own') ? (
          <MoreLink
            href="/me/earnings"
            testId="more-my-earnings"
            label={tNav('my_earnings')}
            icon={<Wallet aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
          />
        ) : null}
      </nav>
      <ScreenList heading={tMoney('title')} screens={money} testId="more-money" />
      <ScreenList heading={tStock('title')} screens={stock} testId="more-stock" />
      {reports ? (
        <nav aria-label={tReports('title')} className="grid gap-1" data-testid="more-reports-nav">
          <MoreLink
            href="/reports"
            testId="more-reports"
            label={tReports('title')}
            icon={<ChartColumn aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
          />
        </nav>
      ) : null}
      <ScreenList heading={tWebsite('title')} screens={website} testId="more-website" />
      <ScreenList heading={tSettings('title')} screens={settings} testId="more-settings" />
      <LanguageSwitch value={locale} onChange={setLanguage} />
      <Button fullWidth data-testid="more-sign-out" onClick={signOut}>
        {t('signOut')}
      </Button>
    </div>
  );
}

/** One link of the More screen: the label, an optional icon, the chevron. */
function MoreLink({
  href,
  label,
  testId,
  icon,
}: Readonly<{ href: string; label: string; testId: string; icon?: ReactNode }>) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className="flex min-h-12 items-center justify-between gap-2 rounded-md border border-border px-3 font-semibold break-words hover:bg-muted"
    >
      <span className="flex items-center gap-2">
        {icon}
        {label}
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

/** One menu's screens as a list of links; nothing when the user may open none of them. */
function ScreenList({
  heading,
  screens,
  testId,
}: Readonly<{
  heading: string;
  screens: readonly { key: string; label: string; href: string }[];
  testId: string;
}>) {
  const headingId = useId();
  if (screens.length === 0) return null;
  return (
    <nav aria-labelledby={headingId} className="grid gap-1" data-testid={testId}>
      <h2 id={headingId} className="text-sm text-muted-foreground">
        {heading}
      </h2>
      <ul className="grid divide-y divide-border rounded-md border border-border">
        {screens.map((screen) => (
          <li key={screen.key}>
            <Link
              href={screen.href}
              data-testid={`${testId}-${screen.key}`}
              className="flex min-h-12 items-center justify-between gap-2 px-3 font-semibold break-words hover:bg-muted"
            >
              <span>{screen.label}</span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
