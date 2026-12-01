'use client';

import { CalendarCheck, Globe, Menu, Plus, Settings } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { BottomNav, type ShellModule, useGuardedRouter } from '@point/ui';

import { useOpenVisits } from '../../lib/pos/queries';
import { settingsScreenOf, useSettingsScreens } from '../settings/settings-nav';
import { useWebsiteScreens, websiteScreenOf } from '../website/website-nav';

// The staff navigation of this change (AD-NAV-01 / 02 / 03 · add-walkin-visit-checkout task 10.1): on a
// phone the bottom navigation — Today with the number of open visits as its badge, the centre ＋ Start
// (arrival → START) and More, the last item (owner 28/Oct/2026: the user's name, MM / EN and Sign out,
// which the phone's top bar does not carry); from 768 px the rail's one item, Today, the first screen of
// the Sales group (design D11 reading), and the top bar's user menu. Bookings and Customers come with the
// changes that build them. Settings is the rail's last module (AD-NAV-03 · add-company-profile design
// D8): it opens its first screen the user may see, and its screens are the sub-navigation; it is not
// there when the user may see none. Website (add-website-management — owner WM1 ★) is the module before
// it: it opens its overview, and its sections are the sub-navigation.

/** The rail of the signed-in area, its active module and the active screen of that module. */
export function useStaffRail(): {
  nav: ShellModule[];
  activeKey: string | undefined;
  activeItemKey: string | undefined;
} {
  const t = useTranslations('today');
  const tReceipts = useTranslations('receipts');
  const tSettings = useTranslations('settings.nav');
  const tWebsite = useTranslations('website.nav');
  const pathname = usePathname();
  const count = useOpenVisits().data?.length ?? 0;
  const settings = useSettingsScreens();
  const [firstSetting] = settings;
  const setting = settingsScreenOf(settings, pathname);
  const websites = useWebsiteScreens();
  const [firstWebsite] = websites;
  const website = websiteScreenOf(websites, pathname);
  return {
    nav: [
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
    activeKey:
      pathname.startsWith('/today') || pathname.startsWith('/receipts')
        ? 'today'
        : website !== undefined
          ? 'website'
          : setting !== undefined
            ? 'settings'
            : undefined,
    activeItemKey: pathname.startsWith('/receipts')
      ? 'receipts'
      : pathname.startsWith('/today')
        ? 'today'
        : (website?.key ?? setting?.key),
  };
}

export function StaffBottomNav() {
  const t = useTranslations('today');
  const tAction = useTranslations('common.action');
  const router = useGuardedRouter();
  const pathname = usePathname();
  const open = useOpenVisits();
  const count = open.data?.length ?? 0;
  return (
    <BottomNav
      activeKey={
        pathname.startsWith('/today') ? 'today' : pathname.startsWith('/more') ? 'more' : undefined
      }
      items={[
        {
          key: 'today',
          label: t('title'),
          icon: <CalendarCheck />,
          href: '/today',
          ...(count > 0 ? { badge: count } : {}),
        },
        { key: 'more', label: tAction('more'), icon: <Menu />, href: '/more' },
      ]}
      centre={{ label: t('nav.start'), icon: <Plus />, onPress: () => router.push('/visits/new') }}
    />
  );
}
