'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@point/ui';

import type { ScreenProblem } from '../../lib/pos/problem';

// The "could not be loaded" state of the earnings tile and page (add-commission-estimate task 3.1 row 20 · AD-STATE-03):
// the owner-approved text, the error id (the first 8 characters of the request id) and Retry; the other items of the
// screen are left alone.
export function EarningsError({
  problem,
  onRetry,
}: Readonly<{ problem: ScreenProblem; onRetry: () => void }>) {
  const t = useTranslations('earnings');
  const tCommon = useTranslations('common');
  return (
    <div
      role="alert"
      className="grid gap-2 rounded-lg border border-border p-4"
      data-testid="earnings-error"
    >
      <p>{t('error.load')}</p>
      {problem.request_id === '' ? null : (
        <p className="font-numeric text-sm text-muted-foreground">
          {tCommon('error.id', { id: problem.request_id.slice(0, 8) })}
        </p>
      )}
      <div>
        <Button onClick={onRetry}>{tCommon('action.retry')}</Button>
      </div>
    </div>
  );
}
