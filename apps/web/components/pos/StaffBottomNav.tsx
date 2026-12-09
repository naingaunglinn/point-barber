'use client';

import {
  Banknote,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  ChartColumn,
  Globe,
  Inbox,
  Menu,
  Package,
  Plus,
  Settings,
  Users,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { BottomNav, Button, type ShellModule, Sheet, useGuardedRouter } from '@point/ui';

import { useAttendanceQrAccess } from '../../lib/attendance/access';
import { openBookingDrawer } from '../../lib/booking/open';
import { holdsAnyBooking } from '../../lib/calendar/access';
import { useCustomerAccess } from '../../lib/customers/access';
import { useHasEmployeeCode } from '../../lib/employees/access';
import { useHasRoleCode } from '../../lib/roles/access';
import { useInboxTabs } from '../../lib/inbox/registry';
import { useInboxTotal } from '../../lib/inbox/counts';
import { useHasLeaveCode } from '../../lib/leave/access';
import { useHasReports } from '../../lib/reports/access';
import { useScheduleAccess } from '../../lib/schedule/access';
import { useCan } from '../../lib/session/grants';
import { useOpenVisits } from '../../lib/pos/queries';
import { moneyScreenOf, useMoneyScreens } from '../commission/money-nav';
import { settingsScreenOf, useSettingsScreens } from '../settings/settings-nav';
import { stockScreenOf, useStockScreens } from '../stock/stock-nav';
import { useWebsiteScreens, websiteScreenOf } from '../website/website-nav';

// The staff navigation of this change (AD-NAV-01 / 02 / 03 · add-walkin-visit-checkout task 10.1): on a
// phone the bottom navigation — Today with the number of open visits as its badge, the centre ＋ Start
// (arrival → START) and More, the last item (owner 28/Oct/2026: the user's name, MM / EN and Sign out,
// which the phone's top bar does not carry); from 768 px the rail's one item, Today, the first screen of
// the Sales group (design D11 reading), and the top bar's user menu. Bookings come with the change that
// builds them. Customers (add-customer-management design D11 · AD-NAV-01 / 02 · proposal reading 14) is
// shown to every holder of a `customer.*` code: the rail group after Today, and on a phone the item
// between ＋ Start and More. Settings is the rail's last module (AD-NAV-03 · add-company-profile design
// D8): it opens its first screen the user may see, and its screens are the sub-navigation; it is not
// there when the user may see none. Website (add-website-management — owner WM1 ★) is the module before
// it: it opens its overview, and its sections are the sub-navigation.
// Stock (add-stock-levels-usage design D14 · AD-NAV-02) sits after Customers, shown to every holder of a
// `stock.*` code; its screens are the sub-navigation (Stock levels now, the others with their parts).
// Team (add-schedule-patterns design D9 · AD-NAV-02 · "Shared pieces" — the first of this change and
// add-employee-management to merge creates it) sits before Website, shown to every holder of a `schedule.*`
// code, with Schedule as its item; *My schedule* is in the user menu and More. Leave (add-leave-requests
// design D10 · AD-NAV-02) is its second item, shown to every holder of a `leave.*` code; a user with a
// leave code and no schedule code opens Team on Leave. *My leave* is in the user menu and More. Employees
// (add-employee-management design D12 · AD-NAV-02) is its item for every holder of an `employee.*` code; its
// screens live at `/employees`, outside `/team`, and keep the module highlighted.
// Roles (add-role-permission-matrix design D9 · AD-NAV-02) is its item for every holder of a `role.*` code; its
// screens live at `/roles`, outside `/team`, and keep the module highlighted.
// Money (add-commission-plans design D9 · AD-NAV-02 · "Shared pieces" — the first Money change to merge
// creates it) sits before Website, shown when any of its items is: Commission plans needs a `commission.*`
// code at company scope (P5-RULE-01).
// Calendar (add-booking-list design D7 · "Shared pieces" — the first of #37 / #39 / #87 to merge creates the module)
// is the rail's first module, before Today, for every holder of a `booking.*` code, with *Bookings list* as its
// item; the Calendar screen of #37 and the No-show alarms of #39 add theirs.

/** The rail of the signed-in area, its active module and the active screen of that module. */
export function useStaffRail(): {
  nav: ShellModule[];
  activeKey: string | undefined;
  activeItemKey: string | undefined;
} {
  const t = useTranslations('today');
  const tReceipts = useTranslations('receipts');
  const tSettings = useTranslations('settings.nav');
  const tCustomer = useTranslations('customer.nav');
  const tTeam = useTranslations('team.nav');
  const tBooking = useTranslations('booking.nav');
  const tMoney = useTranslations('money.nav');
  const tWebsite = useTranslations('website.nav');
  const tStock = useTranslations('stock.nav');
  const tReports = useTranslations('reports.nav');
  const tInbox = useTranslations('inbox');
  const tCalendar = useTranslations('calendar');
  const tBookingList = useTranslations('booking.list');
  const pathname = usePathname();
  const calendar = holdsAnyBooking(useCan());
  const count = useOpenVisits().data?.length ?? 0;
  const customers = useCustomerAccess().any;
  const schedules = useScheduleAccess().any;
  const attendanceQr = useAttendanceQrAccess().any;
  const leaves = useHasLeaveCode();
  const employees = useHasEmployeeCode();
  const roles = useHasRoleCode();
  const reports = useHasReports();
  const approvals = useInboxTabs().length > 0;
  const approvalsTotal = useInboxTotal();
  const teamItems = [
    ...(schedules ? [{ key: 'schedule', label: tTeam('schedule'), href: '/team/schedule' }] : []),
    ...(leaves ? [{ key: 'leave', label: tTeam('leave'), href: '/team/leave' }] : []),
    ...(employees ? [{ key: 'employees', label: tTeam('employees'), href: '/employees' }] : []),
    ...(roles ? [{ key: 'roles', label: tTeam('roles'), href: '/roles' }] : []),
    // Team › Attendance › Branch QR (add-attendance-clock design D10 · AD-NAV-02): `attendance_qr.view⁺`.
    ...(attendanceQr
      ? [{ key: 'attendanceQr', label: tTeam('attendanceQr'), href: '/team/attendance/qr' }]
      : []),
  ];
  const [firstTeam] = teamItems;
  const settings = useSettingsScreens();
  const [firstSetting] = settings;
  const setting = settingsScreenOf(settings, pathname);
  const stocks = useStockScreens();
  const [firstStock] = stocks;
  const stock = stockScreenOf(stocks, pathname);
  const moneys = useMoneyScreens();
  const [firstMoney] = moneys;
  const money = moneyScreenOf(moneys, pathname);
  const websites = useWebsiteScreens();
  const [firstWebsite] = websites;
  const website = websiteScreenOf(websites, pathname);
  return {
    nav: [
      ...(calendar
        ? [
            {
              key: 'calendar',
              label: tCalendar('title'),
              icon: <CalendarDays />,
              href: '/bookings/list',
              testId: 'nav-calendar',
              items: [
                { key: 'bookings-list', label: tBookingList('title'), href: '/bookings/list' },
              ],
            },
          ]
        : []),
      {
        key: 'today',
        label: t('nav.sales'),
        icon: <CalendarCheck />,
        href: '/today',
        ...(count > 0 ? { badge: count } : {}),
        items: [
          { key: 'today', label: t('title'), href: '/today' },
          { key: 'receipts', label: tReceipts('title'), href: '/receipts' },
        ],
      },
      // Bookings (add-staff-booking design D12 · AD-NAV-02): every staff user's own bookings, after Today.
      { key: 'bookings', label: tBooking('title'), icon: <CalendarPlus />, href: '/bookings' },
      // Approvals (add-notifications-inbox design D12 · AD-NAV-01 · AD-NTF-05): after Today, only for a user
      // with at least one visible tab; the badge is the sum of the visible tabs' counts.
      ...(approvals
        ? [
            {
              key: 'approvals',
              label: tInbox('nav'),
              icon: <Inbox />,
              href: '/approvals',
              testId: 'nav-approvals',
              ...(approvalsTotal > 0 ? { badge: approvalsTotal } : {}),
            },
          ]
        : []),
      ...(customers
        ? [{ key: 'customers', label: tCustomer('title'), icon: <Users />, href: '/customers' }]
        : []),
      ...(firstTeam === undefined
        ? []
        : [
            {
              key: 'team',
              label: tTeam('title'),
              icon: <Users />,
              href: firstTeam.href,
              items: teamItems,
            },
          ]),
      ...(firstMoney === undefined
        ? []
        : [
            {
              key: 'money',
              label: tMoney('title'),
              icon: <Banknote />,
              href: firstMoney.href,
              items: moneys,
            },
          ]),
      ...(firstStock === undefined
        ? []
        : [
            {
              key: 'stock',
              label: tStock('title'),
              icon: <Package />,
              href: firstStock.href,
              items: stocks,
            },
          ]),
      // Reports (add-reports-sales design D14 · AD-NAV-02 · RS1): shown when P8.RPT.01 returns a report with a
      // screen. AD-NAV-02 order: Customers, Team, Money, Stock, Reports, Website, Settings.
      ...(reports
        ? [{ key: 'reports', label: tReports('title'), icon: <ChartColumn />, href: '/reports' }]
        : []),
      ...(firstWebsite === undefined
        ? []
        : [
            {
              key: 'website',
              label: tWebsite('title'),
              icon: <Globe />,
              href: firstWebsite.href,
              items: websites,
            },
          ]),
      ...(firstSetting === undefined
        ? []
        : [
            {
              key: 'settings',
              label: tSettings('title'),
              icon: <Settings />,
              href: firstSetting.href,
              items: settings,
            },
          ]),
    ],
    activeKey: pathname.startsWith('/bookings/list')
      ? 'calendar'
      : pathname.startsWith('/today') || pathname.startsWith('/receipts')
        ? 'today'
        : pathname.startsWith('/bookings')
          ? 'bookings'
          : pathname.startsWith('/approvals')
            ? 'approvals'
            : pathname.startsWith('/customers')
              ? 'customers'
              : stock !== undefined
                ? 'stock'
                : pathname.startsWith('/team') ||
                    pathname.startsWith('/employees') ||
                    pathname.startsWith('/roles')
                  ? 'team'
                  : pathname.startsWith('/reports')
                    ? 'reports'
                    : money !== undefined
                      ? 'money'
                      : website !== undefined
                        ? 'website'
                        : setting !== undefined
                          ? 'settings'
                          : undefined,
    activeItemKey: pathname.startsWith('/bookings/list')
      ? 'bookings-list'
      : pathname.startsWith('/receipts')
        ? 'receipts'
        : pathname.startsWith('/today')
          ? 'today'
          : pathname.startsWith('/employees')
            ? 'employees'
            : pathname.startsWith('/roles')
              ? 'roles'
              : pathname.startsWith('/team/leave')
                ? 'leave'
                : pathname.startsWith('/team/attendance')
                  ? 'attendanceQr'
                  : pathname.startsWith('/team')
                    ? 'schedule'
                    : (stock?.key ?? money?.key ?? website?.key ?? setting?.key),
  };
}

export function StaffBottomNav() {
  const t = useTranslations('today');
  const tAction = useTranslations('common.action');
  const tCustomer = useTranslations('customer.nav');
  const tBooking = useTranslations('booking.nav');
  const router = useGuardedRouter();
  const pathname = usePathname();
  const open = useOpenVisits();
  const count = open.data?.length ?? 0;
  const customers = useCustomerAccess().any;
  const can = useCan();
  // `booking.create` at any scope: Calendar is item 2 (add-booking-calendar — owner CAL-3), so *Bookings* is in
  // More and ＋ offers Start and New booking; everyone else has *Bookings* as item 2 and ＋ Start alone.
  const creates = can('booking.create');
  const [menu, setMenu] = useState(false);
  const approvals = useInboxTabs().length > 0;
  const approvalsTotal = useInboxTotal();
  const tInbox = useTranslations('inbox');
  const today = {
    key: 'today',
    label: t('title'),
    icon: <CalendarCheck />,
    href: '/today',
    ...(count > 0 ? { badge: count } : {}),
  };
  const bookings = {
    key: 'bookings',
    label: tBooking('title'),
    icon: <CalendarPlus />,
    href: '/bookings',
  };
  const customer = {
    key: 'customers',
    label: tCustomer('title'),
    icon: <Users />,
    href: '/customers',
  };
  // Approvals (add-notifications-inbox design D12 · AD-NAV-01): before More, for a user with a visible tab.
  const approval = {
    key: 'approvals',
    label: tInbox('nav'),
    icon: <Inbox />,
    href: '/approvals',
    testId: 'nav-approvals',
    ...(approvalsTotal > 0 ? { badge: approvalsTotal } : {}),
  };
  const more = { key: 'more', label: tAction('more'), icon: <Menu />, href: '/more' };
  // After Today: *Bookings* for a user without `booking.create`, Customers, Approvals; More last. With ＋ the bar
  // holds four items, so the third of the middle ones (Approvals, the last in the order) is left to the rail.
  const middle = [
    ...(creates ? [] : [bookings]),
    ...(customers ? [customer] : []),
    ...(approvals ? [approval] : []),
  ];
  const [first, second] = middle;
  const items =
    first === undefined
      ? ([today, more] as const)
      : second === undefined
        ? ([today, first, more] as const)
        : ([today, first, second, more] as const);
  return (
    <>
      <BottomNav
        activeKey={
          pathname.startsWith('/bookings/list')
            ? 'more'
            : pathname.startsWith('/today')
              ? 'today'
              : pathname.startsWith('/bookings')
                ? 'bookings'
                : pathname.startsWith('/customers')
                  ? 'customers'
                  : pathname.startsWith('/approvals')
                    ? 'approvals'
                    : pathname.startsWith('/more')
                      ? 'more'
                      : undefined
        }
        items={items}
        centre={{
          label: t('nav.start'),
          icon: <Plus />,
          onPress: creates ? () => setMenu(true) : () => router.push('/visits/new'),
        }}
      />
      {/* ＋ for a holder of `booking.create`: Start and New booking (AD-NAV-01 · add-staff-booking task 8.4). */}
      <Sheet open={menu} onOpenChange={setMenu} side="bottom" title={tBooking('plus')}>
        <div className="grid gap-2" data-testid="plus-menu">
          <Button
            fullWidth
            onClick={() => {
              setMenu(false);
              router.push('/visits/new');
            }}
            data-testid="plus-start"
          >
            {t('nav.start')}
          </Button>
          <Button
            fullWidth
            onClick={() => {
              setMenu(false);
              openBookingDrawer(router, {
                pathname: window.location.pathname,
                search: window.location.search,
              });
            }}
            data-testid="plus-new-booking"
          >
            {tBooking('new')}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
