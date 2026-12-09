'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ChoiceGroup, PageHeader } from '@point/ui';

import { AddAttendanceDrawer } from '../../../../../components/attendance/AddAttendanceDrawer';
import { ExceptionsView } from '../../../../../components/attendance/ExceptionsView';
import { RecordDrawer } from '../../../../../components/attendance/RecordDrawer';
import { RecordsView } from '../../../../../components/attendance/RecordsView';
import { TodayView } from '../../../../../components/attendance/TodayView';
import { useAttendanceQrAccess } from '../../../../../lib/attendance/access';
import { recordInAddress } from '../../../../../lib/attendance/address';
import { useRecordsAccess } from '../../../../../lib/attendance/records-access';
import { RefusedPage } from '../../../../../lib/session/main-query-state';
import { useBranch } from '../../../../../lib/session/branch';

// /team/attendance — Team › Attendance (add-attendance-records spec "Team › Attendance has Today, Exceptions
// and Records" · AD-ATT-02 / 03 / 04 · AD-NAV-02 · AD-PERM-02 · AD-STATE-04 · design D10): the sub-navigation of
// the views — *Today* (the default) and *Records*, *Exceptions* with part B2 — kept in the address as
// `view=`; the branch is the context chip's. **Add attendance** only for a holder of `attendance.create` for the
// branch. Without an `attendance.*` code the forbidden page, and no request is made.

type View = 'today' | 'exceptions' | 'records';
const VIEWS: readonly View[] = ['today', 'exceptions', 'records'];

function viewOf(value: string | null): View {
  return VIEWS.find((view) => view === value) ?? 'today';
}

function Attendance() {
  const t = useTranslations('attendance');
  const tNav = useTranslations('team.nav');
  const search = useSearchParams();
  const access = useRecordsAccess();
  const qr = useAttendanceQrAccess().any;
  const { startBranch } = useBranch();
  const [view, setView] = useState<View>(() => viewOf(search.get('view')));
  const [drawer, setDrawer] = useState<{ id: string; fromAddress: boolean } | null>(() => {
    const id = recordInAddress(search);
    return id === null ? null : { id, fromAddress: true };
  });
  const [adding, setAdding] = useState(false);
  const choose = (next: string) => {
    const chosen = viewOf(next);
    setView(chosen);
    const params = new URLSearchParams(window.location.search);
    params.set('view', chosen);
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}?${params.toString()}${window.location.hash}`,
    );
  };
  // "Who is in" is one branch's: with "All branches" in the chip it is the branch START uses (AD-NAV-04).
  const todayBranch = access.branch ?? startBranch?.id ?? null;

  return (
    <div className="grid w-full gap-6" data-testid="team-attendance">
      <title>{tNav('attendance')}</title>
      <PageHeader
        title={tNav('attendance')}
        primary={{
          label: t('records.add'),
          allowed: access.creates,
          onPress: () => setAdding(true),
          testId: 'attendance-add',
        }}
        filterBar={
          <div className="flex flex-wrap items-center gap-4">
            <ChoiceGroup
              aria-label={tNav('attendance')}
              data-testid="attendance-views"
              options={[
                { value: 'today', label: t('nav.today'), testId: 'attendance-view-today' },
                {
                  value: 'exceptions',
                  label: t('nav.exceptions'),
                  testId: 'attendance-view-exceptions',
                },
                { value: 'records', label: t('nav.records'), testId: 'attendance-view-records' },
              ]}
              value={view}
              onChange={choose}
            />
            {qr ? (
              <Link
                href="/team/attendance/qr"
                className="font-semibold text-primary underline"
                data-testid="attendance-view-qr"
              >
                {tNav('attendanceQr')}
              </Link>
            ) : null}
          </div>
        }
      />
      {view === 'today' ? (
        <TodayView
          branchId={todayBranch}
          onOpenRecord={(id) => setDrawer({ id, fromAddress: false })}
        />
      ) : view === 'exceptions' ? (
        <ExceptionsView branchId={access.branch} />
      ) : (
        <RecordsView
          branchId={access.branch}
          onOpenRecord={(id) => setDrawer({ id, fromAddress: false })}
        />
      )}
      {drawer === null ? null : (
        <RecordDrawer
          id={drawer.id}
          fromAddress={drawer.fromAddress}
          onClose={() => setDrawer(null)}
        />
      )}
      {adding ? <AddAttendanceDrawer onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

/** The page: without an `attendance.*` code the forbidden page, and no request is made. */
export function TeamAttendanceScreen() {
  const access = useRecordsAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <Attendance />;
}
