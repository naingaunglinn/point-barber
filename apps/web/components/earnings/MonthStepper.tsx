'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@point/ui';

// Previous and next month of My earnings (CE2): the month is `YYYY-MM`; Next is not offered beyond the current month
// (it is absent, not disabled — AD-PERM-02 spirit).
function step(month: string, by: -1 | 1): string {
  const [year = 0, mon = 1] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + by;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function MonthStepper({
  month,
  current,
  onChange,
}: Readonly<{ month: string; current: string; onChange: (month: string) => void }>) {
  const t = useTranslations('earnings.month');
  return (
    <div className="flex items-center justify-between gap-2" data-testid="earnings-month-stepper">
      <Button
        variant="ghost"
        iconOnly
        icon={<ChevronLeft aria-hidden />}
        aria-label={t('previous')}
        data-testid="earnings-previous"
        onClick={() => onChange(step(month, -1))}
      />
      <span className="font-numeric font-semibold" data-testid="earnings-month-label">
        {month}
      </span>
      {month >= current ? (
        <span className="size-10" aria-hidden />
      ) : (
        <Button
          variant="ghost"
          iconOnly
          icon={<ChevronRight aria-hidden />}
          aria-label={t('next')}
          data-testid="earnings-next"
          onClick={() => onChange(step(month, 1))}
        />
      )}
    </div>
  );
}
