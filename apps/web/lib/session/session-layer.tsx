'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useEffect, useState, type ReactNode } from 'react';

import { LOCALE_COOKIE, localeCookieUpdate, resolveLocale, type Locale } from '@point/i18n';
import { type MeResponse, ScopeType } from '@point/shared';
import {
  ALL_BRANCHES,
  AppShell,
  BranchSwitcher,
  ClockProvider,
  LanguageSwitch,
  Skeleton,
  UnsavedChangesProvider,
  useGuardedRouter,
} from '@point/ui';

import { UserMenu } from '../../components/employees/UserMenu';
import { canBluetoothPrint } from '../../components/pos/PrintReceiptButton';
import { WithOfflineHelp } from '../../components/pos/OfflineHelp';
import { StaffBottomNav, useStaffRail } from '../../components/pos/StaffBottomNav';
import { BookingDrawerHost } from '../../components/booking/BookingDrawerHost';
import { GlobalSearch, GlobalSearchButton } from '../../components/search/GlobalSearch';
import { NotificationBellContainer } from '../notifications/NotificationBellContainer';
import { api, setApiHandlers } from '../api/client';
import { InboxCountsProvider } from '../inbox/counts';
import { useInstallListener } from '../pwa/use-install-capability';
import { RealtimeProvider } from '../realtime/provider';
import { clearRecentSearches } from '../search/recent';
import { BranchProvider, initialBranchId, startBranchOf } from './branch';
import { GrantsProvider, useCan } from './grants';
import {
  MaintenanceBanner,
  MaintenanceNotice,
  type MaintenanceState,
  maintenanceOf,
} from './maintenance';
import { navigation } from './navigate';
import { loginUrl } from './return-to';
import { beginSignOut } from './signing-out';
import { ME_QUERY_KEY, useMe } from './use-me';

// The session boundary of the signed-in staff area (AD-AUTH-01 · AD-PERM-03 · AD-L10N-06 · AD-NAV-04 ·
// AD-NAV-07 · design D13 · D17). It loads `/me`, installs the one 401 handler (to the login screen with
// the reason and the page to come back to) and the one 403 handler (refetch `/me`), makes the page
// language follow the account — the cookie `point_locale` only mirrors it — and frames the page in the
// AppShell fed by `/me`. A 503 `maintenance` from any call, `/me` included, replaces everything with the
// maintenance notice until "Try again" loads `/me` with a 200 (AD-NAV-08 · API-AUTH-06 · add-settings-store
// design D10); a user who passes sees the banner while `/me.system.maintenance` is true. The unsaved-changes
// guard (add-unsaved-changes-guard design D2) wraps the whole layer, so the 401 handler below can disarm it
// (UG4) and Sign out can ask first (UG3).

/** The value of a cookie of `document.cookie`. */
export function documentCookie(name: string): string | undefined {
  return document.cookie
    .split(';')
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

/** The account's language: `ui_language`, else the system default — never the previous cookie. */
export function localeOf(me: MeResponse): Locale {
  return resolveLocale({
    session: { uiLanguage: me.user.ui_language },
    systemDefault: me.system.default_language,
  });
}

/**
 * The language switch of the signed-in area (P1.ME.02 · AD-L10N-06): the cached `/me` takes the new
 * value at once — so the layer's cookie sync agrees with the switch's cookie — then `PATCH /v1/me`
 * saves it on the account and `/me` is loaded again.
 */
export function useSetLanguage(): (locale: Locale) => void {
  const client = useQueryClient();
  return (locale) => {
    const uiLanguage = locale === 'en' ? 2 : 1;
    client.setQueryData<MeResponse>(ME_QUERY_KEY, (me) =>
      me === undefined ? me : { ...me, user: { ...me.user, ui_language: uiLanguage } },
    );
    void api('/me', { method: 'PATCH', body: { ui_language: uiLanguage } }).finally(() =>
      client.invalidateQueries({ queryKey: ME_QUERY_KEY }),
    );
  };
}

/** `POST /v1/auth/logout` → the login screen with "You signed out". */
export async function signOut(): Promise<void> {
  // From here a 401 is expected: a query still in flight (Today refreshes its visits) would otherwise send
  // the browser to the login screen without the reason, before "You signed out" (e2e of 28/Oct/2026).
  setApiHandlers({});
  // The realtime `session.revoked` of this very sign-out must not send the browser to the login screen first.
  beginSignOut();
  // The recent searches of this tab hold customer names and phones: gone before the session ends (GS-B).
  clearRecentSearches();
  await api('/auth/logout', { method: 'POST', signIn: true }).catch(() => undefined);
  navigation.assign(loginUrl({ reason: 1 }));
}

/**
 * Sign out (the user menu and the More screen): asks "Discard changes?" first while a form holds unsaved
 * edits; *Discard* signs out with the guard disarmed, so the browser does not ask a second time (UG3).
 */
export function useSignOut(): () => void {
  const guard = useGuardedRouter();
  return () => guard.leave(() => void signOut());
}

export function SessionLayer({
  locale,
  statusUrl,
  children,
}: Readonly<{ locale: Locale; statusUrl?: string; children: ReactNode }>) {
  return (
    <UnsavedChangesProvider>
      <SessionBoundary locale={locale} statusUrl={statusUrl}>
        {children}
      </SessionBoundary>
    </UnsavedChangesProvider>
  );
}

function SessionBoundary({
  locale,
  statusUrl,
  children,
}: Readonly<{ locale: Locale; statusUrl?: string; children: ReactNode }>) {
  const me = useMe();
  const client = useQueryClient();
  const router = useRouter();
  const guard = useGuardedRouter();
  const [maintenance, setMaintenance] = useState<MaintenanceState | null>(null);
  // Keeps Chrome's `beforeinstallprompt` for the install guide and the first-login tip (add-pwa-install
  // design D6); above the early returns, so the event is not lost while `/me` loads.
  useInstallListener();

  useEffect(
    () =>
      setApiHandlers({
        // A lost session goes to the login screen without either question: the edits cannot be saved
        // any more (UG4 · AD-AUTH-01).
        onUnauthorized: (problem) => {
          guard.bypass(() =>
            navigation.assign(
              loginUrl({
                ...(problem.code === 'session_revoked' && problem.reason !== undefined
                  ? { reason: problem.reason }
                  : {}),
                returnTo: `${window.location.pathname}${window.location.search}`,
              }),
            ),
          );
        },
        onForbidden: () => {
          void client.invalidateQueries({ queryKey: ME_QUERY_KEY });
        },
        onMaintenance: (problem) => setMaintenance(maintenanceOf(problem)),
      }),
    [client, guard],
  );

  // After `/me`: the page is in the account's language; the cookie follows it, and the server
  // components render again when it changed (a shared phone never keeps the previous user's language).
  const data = me.data;
  useEffect(() => {
    if (data === undefined) return;
    const update = localeCookieUpdate(localeOf(data), documentCookie(LOCALE_COOKIE));
    if (update === null) return;
    document.cookie = update;
    router.refresh();
  }, [data, router]);

  if (maintenance !== null) {
    return (
      <MaintenanceNotice
        state={maintenance}
        statusUrl={statusUrl}
        onRetry={async () => {
          const result = await me.refetch();
          if (result.isSuccess) setMaintenance(null);
        }}
      />
    );
  }
  if (data === undefined) {
    return (
      <main className="p-4" aria-busy="true">
        <Skeleton shape="text" />
      </main>
    );
  }
  return (
    <ClockProvider now={data.system.server_time}>
      <GrantsProvider me={data}>
        {/* One socket for the signed-in page (ADR-008 · add-realtime-gateway design D10). */}
        <RealtimeProvider>
          {/* The counts of the approvals tabs for the rail and the bottom navigation (add-notifications-inbox D12). */}
          <InboxCountsProvider>
            <StaffShell me={data} locale={locale}>
              {children}
            </StaffShell>
          </InboxCountsProvider>
        </RealtimeProvider>
      </GrantsProvider>
    </ClockProvider>
  );
}

/**
 * The AppShell of the signed-in area: the branch switcher, the language, the user menu and — from
 * add-walkin-visit-checkout — the bottom navigation and the branch context (AD-NAV-04 default).
 */
function StaffShell({
  me,
  locale,
  children,
}: Readonly<{ me: MeResponse; locale: Locale; children: ReactNode }>) {
  const tMe = useTranslations('me.nav');
  const tNav = useTranslations('nav');
  const tPrinter = useTranslations('printer');
  const can = useCan();
  const company = me.grants.some((grant) => grant.scope_type === ScopeType.COMPANY);
  const [branch, setBranch] = useState<string>(() => initialBranchId(me));
  const setLanguage = useSetLanguage();
  const signOutNow = useSignOut();
  const rail = useStaffRail();
  return (
    <BranchProvider
      value={{ branchId: branch, setBranchId: setBranch, startBranch: startBranchOf(me, branch) }}
    >
      <AppShell
        nav={rail.nav}
        {...(rail.activeKey === undefined ? {} : { activeKey: rail.activeKey })}
        {...(rail.activeItemKey === undefined ? {} : { activeItemKey: rail.activeItemKey })}
        bottomNav={<StaffBottomNav />}
        branchSwitcher={
          me.branches_in_scope.length > 0 ? (
            <BranchSwitcher
              branches={me.branches_in_scope}
              value={branch}
              userId={me.user.id}
              allowAll={company}
              onChange={setBranch}
            />
          ) : undefined
        }
        bell={<NotificationBellContainer />}
        search={<GlobalSearch />}
        mobileSearch={<GlobalSearchButton />}
        language={<LanguageSwitch value={locale} onChange={setLanguage} />}
        userMenu={
          <UserMenu
            me={me}
            onSignOut={signOutNow}
            links={[
              // Me › My schedule, My leave, Clock in/out, My attendance (AD-NAV-02 · AD-NAV-07; add-schedule-patterns
              // D9, add-leave-requests D10, add-attendance-clock D10): every signed-in employee.
              { label: tMe('schedule'), href: '/me/schedule', testId: 'user-menu-my-schedule' },
              { label: tMe('leave'), href: '/me/leave', testId: 'user-menu-my-leave' },
              { label: tMe('clock'), href: '/me/clock', testId: 'user-menu-clock' },
              {
                label: tMe('attendance'),
                href: '/me/attendance',
                testId: 'user-menu-my-attendance',
              },
              // Me › My earnings (add-commission-estimate task 3.7 · AD-NAV-07 · CE3): hidden, never disabled, while the
              // own-earnings flag is OFF.
              ...(can('earnings.view_own')
                ? [
                    {
                      label: tNav('my_earnings'),
                      href: '/me/earnings',
                      testId: 'user-menu-my-earnings',
                    },
                  ]
                : []),
              // Receipt printer (add-android-shell design D10 · AS5): only where the shell can print.
              ...(canBluetoothPrint()
                ? [{ label: tPrinter('title'), href: '/printer', testId: 'user-menu-printer' }]
                : []),
            ]}
          />
        }
      >
        {me.system.maintenance ? <MaintenanceBanner /> : null}
        <WithOfflineHelp>{children}</WithOfflineHelp>
        {/* The booking drawer, opened by `?drawer=booking:new` on any page (add-staff-booking design D12). */}
        <Suspense fallback={null}>
          <BookingDrawerHost />
        </Suspense>
      </AppShell>
    </BranchProvider>
  );
}
