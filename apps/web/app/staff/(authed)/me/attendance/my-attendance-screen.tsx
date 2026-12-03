'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

// /me/attendance — Me › My attendance (add-attendance-clock design D10): every signed-in employee, no code. The
// route and its page title come with the navigation (task 5.1); the list comes with part B2 (task 6.1).
export function MyAttendanceScreen() {
  const t = useTranslations('attendance.my');
  return (
    <div className="grid w-full max-w-3xl gap-6" data-testid="my-attendance">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
    </div>
  );
}
