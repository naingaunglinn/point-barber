'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { Locale } from '@point/i18n';
import { localized, type WebsiteOverview } from '@point/shared';
import { Button, DataText, EmptyState, ErrorState, PageHeader, Skeleton } from '@point/ui';

import { QrCodeSvg } from '../../../../../components/attendance/QrCodeSvg';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useWebsiteAccess } from '../../../../../lib/website/access';
import { useBookingQr, useWebsite } from '../../../../../lib/website/queries';

// /website/qr — Website › Booking QR codes (spec "The booking QR gives the branch booking link built from the site
// origin" and "Team, services, company info and booking QR screens …" · AD-QR-01 · P8.WEB.11 · owner WM8 ★ ·
// design D11 / D15 · task 8.4): one card per branch of the user's grant, each with the QR code of its booking link
// drawn in the browser (nothing is stored or rendered on the server), the address without the scheme, *Copy link*
// with *Copied*, and — on a hidden branch — "Hidden from the website — the link still works". Each card asks for
// its own answer, so one failure leaves the others. Without a website code the 403 page.

/** How long *Copied* stays on the button. */
const COPIED_MS = 2000;

type OverviewBranch = WebsiteOverview['branches'][number];

function QrCard({ branch }: Readonly<{ branch: OverviewBranch }>) {
  const t = useTranslations('website');
  const locale = useLocale() as Locale;
  const qr = useBookingQr(branch.id);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const name = localized(branch, 'name', locale);

  let body;
  if (qr.data === undefined && qr.isError) {
    const { code, request_id } = screenProblem(qr.error);
    body = (
      <MainQueryState error={qr.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => qr.refetch()}
        />
      </MainQueryState>
    );
  } else if (qr.data === undefined) {
    body = (
      <div aria-busy="true">
        <Skeleton shape="text" />
      </div>
    );
  } else {
    const { url, display_url, is_public } = qr.data;
    body = (
      <>
        <QrCodeSvg text={url} label={t('qr.code_label', { branch: name })} />
        <p className="break-all font-semibold" data-testid="qr-display-url">
          <DataText>{display_url}</DataText>
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(url).then(() => setCopied(true));
          }}
        >
          {copied ? t('qr.copied') : t('qr.copy_link')}
        </Button>
        {is_public ? null : (
          <p className="text-sm text-muted-foreground" data-testid="qr-hidden-note">
            {t('qr.hidden_note')}
          </p>
        )}
      </>
    );
  }
  return (
    <li
      className="grid content-start gap-3 rounded-md border border-border p-4"
      data-testid={`qr-card-${branch.code}`}
    >
      <h2 className="text-lg font-semibold">
        <DataText>{branch.code}</DataText> <span className="font-normal">{name}</span>
      </h2>
      {body}
    </li>
  );
}

export function QrScreen() {
  const t = useTranslations('website');
  const access = useWebsiteAccess();
  const overview = useWebsite(access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  let content;
  if (overview.data === undefined && overview.isError) {
    const { code, request_id } = screenProblem(overview.error);
    content = (
      <MainQueryState error={overview.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => overview.refetch()}
        />
      </MainQueryState>
    );
  } else if (overview.data === undefined) {
    content = (
      <div aria-busy="true" data-testid="qr-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  } else if (overview.data.branches.length === 0) {
    content = <EmptyState title={t('overview.no_branches')} />;
  } else {
    content = (
      <ul className="grid gap-4 sm:grid-cols-2" data-testid="qr-cards">
        {overview.data.branches.map((branch) => (
          <QrCard key={branch.id} branch={branch} />
        ))}
      </ul>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="website-qr-screen">
      <title>{t('nav.qr')}</title>
      <PageHeader title={t('nav.qr')} />
      {content}
    </div>
  );
}
