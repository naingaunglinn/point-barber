'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import { type MeResponse, localized } from '@point/shared';
import { ActionMenu, useGuardedRouter } from '@point/ui';

// The user menu of the top bar (add-employee-management spec "The top-bar name opens the signed-in user's own
// profile page" · AD-NAV-07 v1.8 · AD-LAY-01 · owner EM5 · task 9.1): the name is a link to `/profile`
// (`user-menu-name`), the ▾ beside it (`user-menu-toggle`) opens a menu with *My devices* and *Sign out*
// (`user-menu-sign-out`). The language switch stays in the bar; `children` are the other links the bar
// carries (My schedule, My leave).

export function UserMenu({
  me,
  onSignOut,
  children,
}: Readonly<{ me: MeResponse; onSignOut: () => void; children?: ReactNode }>) {
  const t = useTranslations('profile');
  const tOut = useTranslations('auth.landing');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const router = useGuardedRouter();
  return (
    <div className="flex items-center gap-2">
      <Link
        href="/profile"
        className="text-sm font-semibold underline-offset-4 hover:underline"
        data-testid="user-menu-name"
      >
        {localized(me.employee, 'name', locale)}
      </Link>
      <ActionMenu
        icon={<ChevronDown />}
        data-testid="user-menu-toggle"
        actions={[
          {
            label: t('devicesLink'),
            onPress: () => router.push('/me/devices'),
            testId: 'user-menu-my-devices',
          },
          { label: tOut('signOut'), onPress: onSignOut, testId: 'user-menu-sign-out' },
        ]}
      />
      {children}
    </div>
  );
}
