'use client';

import { CircleCheck, Clock, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';

import {
  formatTime,
  formatWeekday,
  localized,
  openStatus,
  type OpenStatus as OpenStatusResult,
  type PublicClosure,
  type PublicHoursRow,
} from '@point/shared';
import { useFormat } from '@point/ui';

import { useMmtNow } from '../../lib/site/use-mmt-now';

// The status line of a branch (FE-CMP-07 · FE-BR-02 · FE-HOME-02 · owner PS6 ★): icon + text + tone, computed in
// the browser, in Myanmar Time, from the branch's hours and closures and a fresh server time, and recomputed
// every minute. The server HTML has no status — a cached page can never show a stale "open now" — only room for
// it, so the page does not jump. A branch without hours shows nothing.
const TONE = {
  open: { Icon: CircleCheck, className: 'text-success' },
  closed: { Icon: Clock, className: 'text-muted-foreground' },
  closed_today: { Icon: TriangleAlert, className: 'text-warning' },
} as const;

export function OpenStatus({
  hours,
  closures,
}: Readonly<{ hours: readonly PublicHoursRow[]; closures: readonly PublicClosure[] }>) {
  const t = useTranslations('site.status');
  const { locale } = useFormat('OpenStatus');
  const now = useMmtNow();
  if (hours.length === 0) return null;
  if (now === null) return <p aria-hidden className="min-h-6" data-slot="open-status" />;

  const status = openStatus({ hours, closures, now });
  if (status.kind === 'unknown') return null;
  const tone = TONE[status.kind];
  return (
    <p
      data-slot="open-status"
      data-status={status.kind}
      className={`flex items-center gap-2 text-base font-medium ${tone.className}`}
    >
      <tone.Icon aria-hidden className="size-5 shrink-0" />
      <span>{text(status, t, locale)}</span>
    </p>
  );
}

function text(
  status: Exclude<OpenStatusResult, { kind: 'unknown' }>,
  t: ReturnType<typeof useTranslations<'site.status'>>,
  locale: 'my' | 'en',
): string {
  switch (status.kind) {
    case 'open':
      return t('open_now', { time: formatTime(status.closesAt, { locale }) });
    case 'closed_today':
      return t('closed_today', {
        notice: localized(
          { notice_mm: status.notice.mm, notice_en: status.notice.en },
          'notice',
          locale,
        ),
      });
    case 'closed': {
      if (status.opensAt === undefined || status.opensDay === undefined) {
        return t('closed_today_plain');
      }
      const day =
        status.opensDay === 'today'
          ? t('today')
          : status.opensDay === 'tomorrow'
            ? t('tomorrow')
            : formatWeekday(status.opensDay, { locale });
      return t('closed_now', { time: formatTime(status.opensAt, { locale }), day });
    }
  }
}
