'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { ClockInFlow } from '../../../../../components/attendance/ClockInFlow';

// /me/clock — Me › Clock in/out (AD-ATT-01 · AD-LAY-06 · add-attendance-clock spec "The clock-in screen
// explains, scans and answers" · design D10): the flow of `ClockInFlow`; `?start=1` — the Today chip's
// **Clock in** — starts it at once. The page title is the screen's name (WCAG 2.4.2 · AD-A11Y-01).
export function ClockScreen() {
  const t = useTranslations('attendance.clock');
  const start = useSearchParams().get('start') === '1';
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="clock-screen">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <ClockInFlow autoStart={start} />
    </div>
  );
}
