'use client';

import dynamic from 'next/dynamic';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type AttendanceQr, formatDate } from '@point/shared';
import { DataText, Skeleton } from '@point/ui';

// The staff poster on screen (AD-QR-02 · AC-S3 · add-attendance-clock design D9 / D10): the header "STAFF
// ATTENDANCE — not for customers", the branch name, the issue date and the code drawn from `qr_payload`.
// The drawing component (the encoder) is loaded after the page is interactive and never on the server.

const QrCodeSvg = dynamic(() => import('./QrCodeSvg').then((module) => module.QrCodeSvg), {
  ssr: false,
  loading: () => <Skeleton shape="text" count={4} />,
});

export function AttendanceQrCard({
  active,
  branchName,
}: Readonly<{ active: NonNullable<AttendanceQr['active']>; branchName: string }>) {
  const t = useTranslations('attendance.qr');
  const locale = useLocale() as Locale;
  return (
    <section
      className="grid max-w-sm justify-items-center gap-3 rounded-lg border border-border p-4 text-center"
      data-testid="qr-card"
    >
      <h2 className="text-base font-bold">{t('header')}</h2>
      <p className="text-lg font-semibold" data-testid="qr-card-branch">
        <DataText>{branchName}</DataText>
      </p>
      <QrCodeSvg text={active.qr_payload} label={`${t('header')} · ${branchName}`} />
      <p className="text-sm text-muted-foreground" data-testid="qr-card-issued">
        {t('issued', {
          date: formatDate(active.created_at, { locale }),
          name: active.created_by.display_name,
        })}
      </p>
    </section>
  );
}
