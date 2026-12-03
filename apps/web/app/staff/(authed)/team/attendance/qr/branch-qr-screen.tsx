'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { useAttendanceQrAccess } from '../../../../../../lib/attendance/access';
import { RefusedPage } from '../../../../../../lib/session/main-query-state';

// /team/attendance/qr — Team › Attendance › Branch QR (add-attendance-clock design D10): the 403 page for a
// caller without an `attendance_qr.*` code (AD-PERM-02 · AD-STATE-04). The code, its history and the two actions
// come with part B2 (task 6.2).
export function BranchQrScreen() {
  const t = useTranslations('attendance.qr');
  const access = useAttendanceQrAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return (
    <div className="grid w-full max-w-3xl gap-6" data-testid="branch-qr-screen">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
    </div>
  );
}
