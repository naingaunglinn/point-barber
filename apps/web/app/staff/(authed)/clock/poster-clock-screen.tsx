'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { PageHeader } from '@point/ui';

import { ClockInFlow } from '../../../../components/attendance/ClockInFlow';
import { isClockToken } from '../../../../lib/attendance/clock-address';

// /clock?t=<token> — "The poster address opens the clock-in with its token" (P5-RULE-17 · AD-QR-02 · AD-ATT-01 ·
// design D8): the token is read once, dropped from the address with `history.replaceState` BEFORE anything
// is sent — so a later request, a reload and the history hold no token (CG-OBS-03) — and the flow starts
// with it, no scanner. A token of the wrong shape is "not valid" at once, without a request.
type Token =
  { readonly state: 'reading' } | { readonly state: 'read'; readonly token: string | null };

export function PosterClockScreen() {
  const t = useTranslations('attendance.clock');
  const tError = useTranslations('error');
  const [read, setRead] = useState<Token>({ state: 'reading' });
  useEffect(() => {
    const found = new URLSearchParams(window.location.search).get('t');
    window.history.replaceState(null, '', window.location.pathname);
    setRead({ state: 'read', token: found });
  }, []);

  let body = null;
  if (read.state === 'read') {
    body =
      read.token === null ? (
        <ClockInFlow />
      ) : isClockToken(read.token) ? (
        <ClockInFlow token={read.token} autoStart />
      ) : (
        <>
          <p role="alert" data-testid="clock-poster-invalid">
            {tError('qr_invalid')}
          </p>
          <ClockInFlow />
        </>
      );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="clock-poster">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {body}
    </div>
  );
}
