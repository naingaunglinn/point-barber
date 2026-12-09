'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { isLocale } from '@point/i18n';
import { type MeResponse, localized } from '@point/shared';
import { ActionMenu, useGuardedRouter } from '@point/ui';

import { PrimaryRoleLabel } from '../roles/PrimaryRoleLabel';

// The user menu of the top bar (add-employee-management spec "The top-bar name opens the signed-in user's own
// profile page" · AD-NAV-07 v1.8 · AD-LAY-01 · owner EM5 · task 9.1): the name is a link to `/profile`
// (`user-menu-name`), the ▾ beside it (`user-menu-toggle`) opens the menu (admin-panel.md "user menu | Me"
// row): the `links` the features give (My schedule, My leave, Clock in/out, My attendance), then *My devices*
// and *Sign out* (`user-menu-sign-out`). The language switch stays in the bar. Under the name sits the primary role
// (`user-menu-role`, add-role-permission-matrix).

export interface UserMenuLink {
  readonly label: string;
  readonly href: string;
  readonly testId: string;
}

export function UserMenu({
  me,
  onSignOut,
  links = [],
}: Readonly<{ me: MeResponse; onSignOut: () => void; links?: readonly UserMenuLink[] }>) {
  const t = useTranslations('profile');
  const tOut = useTranslations('auth.landing');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const router = useGuardedRouter();
  return (
    <div className="flex items-center gap-2">
      <div className="flex min-w-0 flex-col">
        <Link
          href="/profile"
          className="text-sm font-semibold underline-offset-4 hover:underline"
          data-testid="user-menu-name"
        >
          {localized(me.employee, 'name', locale)}
        </Link>
        <PrimaryRoleLabel employeeId={me.employee.id} />
      </div>
      <ActionMenu
        icon={<ChevronDown />}
        data-testid="user-menu-toggle"
        actions={[
          ...links.map((link) => ({
            label: link.label,
            onPress: () => router.push(link.href),
            testId: link.testId,
          })),
          {
            label: t('devicesLink'),
            onPress: () => router.push('/me/devices'),
            testId: 'user-menu-my-devices',
          },
          { label: tOut('signOut'), onPress: onSignOut, testId: 'user-menu-sign-out' },
        ]}
      />
    </div>
  );
}
