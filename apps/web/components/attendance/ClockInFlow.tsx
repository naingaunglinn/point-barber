'use client';

import { CircleCheck, CircleX, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { Locale } from '@point/i18n';
import { type AttendanceRecord, formatDate, todayMmt } from '@point/shared';
import { Button, Skeleton, useNow } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useAttendanceRealtime } from '../../lib/attendance/attendance-map';
import { tokenOfClockAddress } from '../../lib/attendance/clock-address';
import { type ClockMessages, useClockMessages } from '../../lib/attendance/clock-messages';
import {
  type ClockPosition,
  PositionError,
  currentPosition,
  permissionState,
} from '../../lib/attendance/position';
import { useAttendanceStatus, useClockIn, useClockOut } from '../../lib/attendance/queries';
import { type ScreenProblem, screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { ClockScanner } from './ClockScanner';

// The clock screen (AD-ATT-01 · AD-LAY-06 · AD-STATE-01 · AD-L10N-01 · owner AC4 = A · add-attendance-clock
// design D10): *Clock out* for an open record of today, *Clock in* otherwise. Clock in explains first
// whenever the camera or the location permission is not granted or unknown, then scans the poster's code
// (or takes the token the poster address gave), takes the position ONCE and sends both; Clock out is a
// button and the position, no QR. The position is a local of one function and is dropped when the call
// ends — nothing is written to the browser's storage. Times are the server's; the client sends none.

/** What *Try again* does: scan again, or take the position again for the same action. */
type Retry =
  | { readonly kind: 'scan' }
  | { readonly kind: 'run'; readonly action: 'in' | 'out'; readonly token?: string };

type Step =
  | { readonly kind: 'idle'; readonly notClockedIn?: true }
  | { readonly kind: 'explain' }
  | { readonly kind: 'scan' }
  | { readonly kind: 'working'; readonly phase: 'locating' | 'sending' }
  | { readonly kind: 'done'; readonly action: 'in' | 'out'; readonly record: AttendanceRecord }
  | { readonly kind: 'refused'; readonly problem: ScreenProblem; readonly retry: Retry }
  | { readonly kind: 'locationDenied'; readonly retry: Retry }
  | { readonly kind: 'cameraDenied' };

/** A code the scanner read that is not of this app: refused without a request (spec "A foreign code"). */
const FOREIGN_CODE: ScreenProblem = { code: 'qr_invalid', request_id: '' };
/** No usable position (a timeout, no signal): the precision refusal's wording is the one that fits. */
const NO_POSITION: ScreenProblem = { code: 'gps_inaccurate', request_id: '' };
/** After these the scanned token cannot work again: scan another code. */
const TOKEN_REFUSED = new Set(['qr_invalid', 'qr_revoked']);

export function ClockInFlow({
  token,
  autoStart = false,
}: Readonly<{
  /** The token of the poster address: the scanner is skipped. */
  token?: string;
  /** Start Clock in at once (the poster address, the Today chip). */
  autoStart?: boolean;
}>) {
  const t = useTranslations('attendance.clock');
  const status = useAttendanceStatus();
  useAttendanceRealtime();
  const clockIn = useClockIn();
  const clockOut = useClockOut();
  const messages = useClockMessages();
  const now = useNow();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [autoPending, setAutoPending] = useState(autoStart);
  const started = useRef(false);

  const open = status.data?.open_record ?? null;
  const openToday = open !== null && open.business_date === todayMmt(now);

  /** One position, one request: the position is a local of this call and goes nowhere else. */
  const run = async (action: 'in' | 'out', qrToken?: string) => {
    setStep({ kind: 'working', phase: 'locating' });
    if ((await permissionState('geolocation')) === 'denied') {
      setStep({
        kind: 'locationDenied',
        retry: { kind: 'run', action, ...(qrToken === undefined ? {} : { token: qrToken }) },
      });
      return;
    }
    let position: ClockPosition;
    try {
      position = await currentPosition();
    } catch (failure) {
      const retry: Retry = {
        kind: 'run',
        action,
        ...(qrToken === undefined ? {} : { token: qrToken }),
      };
      setStep(
        failure instanceof PositionError && failure.kind === 'denied'
          ? { kind: 'locationDenied', retry }
          : { kind: 'refused', problem: NO_POSITION, retry },
      );
      return;
    }
    setStep({ kind: 'working', phase: 'sending' });
    try {
      const record =
        action === 'in'
          ? await clockIn.mutateAsync({ qr_token: qrToken ?? '', ...position })
          : await clockOut.mutateAsync(position);
      setStep({ kind: 'done', action, record });
    } catch (failure) {
      const problem = screenProblem(failure);
      if (action === 'out' && failure instanceof ApiProblem && problem.code === 'not_clocked_in') {
        // A retry after the 120 s replay window: the status is read again and shows Clock in.
        await status.refetch();
        setStep({ kind: 'idle', notClockedIn: true });
        return;
      }
      const again = action === 'in' && (qrToken === undefined || TOKEN_REFUSED.has(problem.code));
      setStep({
        kind: 'refused',
        problem,
        retry: again
          ? { kind: 'scan' }
          : { kind: 'run', action, ...(qrToken === undefined ? {} : { token: qrToken }) },
      });
    }
  };

  const proceed = () => {
    if (token === undefined) setStep({ kind: 'scan' });
    else void run('in', token);
  };

  /** AC4: the explanation unless both permissions are granted. */
  const begin = async () => {
    const [camera, location] = await Promise.all([
      permissionState('camera'),
      permissionState('geolocation'),
    ]);
    if (camera === 'granted' && location === 'granted') proceed();
    else setStep({ kind: 'explain' });
  };

  // The poster address and the Today chip start Clock in once the status says it may (spec "The poster
  // address opens the clock-in with its token"); an effect event reads the latest `token` and handlers.
  const autoBegin = useEffectEvent(() => {
    if (status.data?.mode.manual_only === true) return;
    if (token === undefined && openToday) return;
    void begin();
  });
  useEffect(() => {
    if (!autoPending || status.data === undefined || started.current) return;
    started.current = true;
    setAutoPending(false);
    autoBegin();
  }, [autoPending, status.data]);

  const retry = (what: Retry) => {
    if (what.kind === 'scan') setStep({ kind: 'scan' });
    else void run(what.action, what.token);
  };

  if (step.kind === 'scan') {
    return (
      <ClockScanner
        source="camera"
        hint={t('scanHint')}
        onResult={(text) => {
          const scanned = tokenOfClockAddress(text, window.location.origin);
          if (scanned === null) {
            setStep({ kind: 'refused', problem: FOREIGN_CODE, retry: { kind: 'scan' } });
          } else void run('in', scanned);
        }}
        onError={(kind) => {
          if (kind === 'permission_denied') setStep({ kind: 'cameraDenied' });
        }}
        onClose={() => setStep({ kind: 'idle' })}
      />
    );
  }

  let body;
  if (step.kind !== 'idle') {
    body = (
      <StepView
        step={step}
        messages={messages}
        onContinue={proceed}
        onRetry={retry}
        onBack={() => setStep({ kind: 'idle' })}
      />
    );
  } else if (autoPending && !status.isError) {
    body = <Skeleton shape="text" count={2} />;
  } else {
    body = (
      <MainQueryState error={status.data === undefined ? status.error : null}>
        <IdleView
          status={status}
          messages={messages}
          openToday={openToday}
          notClockedIn={step.notClockedIn === true}
          onClockIn={() => begin()}
          onClockOut={() => run('out')}
        />
      </MainQueryState>
    );
  }
  return (
    <div className="grid max-w-xl gap-4" data-testid="clock-flow">
      {body}
    </div>
  );
}

type StatusQuery = ReturnType<typeof useAttendanceStatus>;

/** Where the caller stands: the clock-out, or the clock-in with the stale-record reminder (AD-ATT-01). */
function IdleView({
  status,
  messages,
  openToday,
  notClockedIn,
  onClockIn,
  onClockOut,
}: Readonly<{
  status: StatusQuery;
  messages: ClockMessages;
  openToday: boolean;
  notClockedIn: boolean;
  onClockIn: () => Promise<unknown>;
  onClockOut: () => Promise<unknown>;
}>) {
  const t = useTranslations('attendance');
  const tCommon = useTranslations('common.action');
  const tError = useTranslations('error');
  const locale = useLocale() as Locale;
  const data = status.data;
  if (data === undefined) {
    return status.isError ? (
      <div role="alert" className="grid gap-3" data-testid="clock-error">
        <p>{messages.problemText(screenProblem(status.error))}</p>
        <Button onClick={() => status.refetch()}>{tCommon('retry')}</Button>
      </div>
    ) : (
      <Skeleton shape="text" count={2} />
    );
  }
  if (data.mode.manual_only) {
    return (
      <p role="status" data-testid="clock-manual-only">
        {tError('manual_only_mode')}
      </p>
    );
  }
  const open = data.open_record;
  return (
    <>
      {notClockedIn ? (
        <p role="status" data-testid="clock-not-clocked-in">
          {tError('not_clocked_in')}
        </p>
      ) : null}
      {open !== null && openToday ? (
        <>
          <p className="text-lg font-semibold" data-testid="clock-open">
            {t('chip.in', {
              time: messages.time(open.clock_in_at),
              branch: messages.branchName(open.branch_id),
            })}
          </p>
          <Button variant="primary" fullWidth onClick={onClockOut} data-testid="clock-out">
            {t('clock.clockOut')}
          </Button>
        </>
      ) : (
        <>
          {open === null ? null : (
            <p role="status" data-testid="clock-stale-open">
              {t('clock.staleOpen', { date: formatDate(open.business_date, { locale }) })}
            </p>
          )}
          <Button variant="primary" fullWidth onClick={onClockIn} data-testid="clock-in">
            {t('clock.clockIn')}
          </Button>
        </>
      )}
    </>
  );
}

/** Every other step: the explanation, the work in progress, the result and the refusals. */
function StepView({
  step,
  messages,
  onContinue,
  onRetry,
  onBack,
}: Readonly<{
  step: Exclude<Step, { kind: 'idle' | 'scan' }>;
  messages: ClockMessages;
  onContinue: () => void;
  onRetry: (retry: Retry) => void;
  onBack: () => void;
}>) {
  const t = useTranslations('attendance.clock');
  switch (step.kind) {
    case 'explain':
      return (
        <section className="grid gap-3" data-testid="clock-explain">
          <h2 className="text-lg font-semibold">{t('explain.title')}</h2>
          <p>{t('explain.body')}</p>
          <Button variant="primary" fullWidth onClick={onContinue}>
            {t('explain.continue')}
          </Button>
        </section>
      );
    case 'working':
      return step.phase === 'locating' ? (
        <p role="status" aria-busy="true" data-testid="clock-locating">
          {t('locating')}
        </p>
      ) : (
        <div aria-busy="true" data-testid="clock-sending">
          <Skeleton shape="text" count={2} />
        </div>
      );
    case 'done': {
      const at =
        step.action === 'in'
          ? step.record.clock_in_at
          : (step.record.clock_out_at ?? step.record.updated_at);
      const warnings = messages.warningTexts(step.record.warnings);
      return (
        <section className="grid gap-3" data-testid="clock-done">
          <p role="status" className="flex items-center gap-2 text-lg font-semibold">
            <CircleCheck aria-hidden className="size-6 shrink-0 text-success" />
            <span>
              {t(step.action === 'in' ? 'inDone' : 'outDone', {
                time: messages.time(at),
                branch: messages.branchName(step.record.branch_id),
              })}
            </span>
          </p>
          {warnings.length === 0 ? null : (
            <ul className="grid gap-2" data-testid="clock-warnings">
              {warnings.map((text) => (
                <li
                  key={text}
                  className="flex items-center gap-2 rounded-md border border-warning p-2 text-sm"
                >
                  <TriangleAlert aria-hidden className="size-5 shrink-0" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      );
    }
    case 'refused':
      return (
        <section
          role="alert"
          className="grid gap-3"
          data-testid="clock-refused"
          data-code={step.problem.code}
        >
          <p className="flex items-center gap-2">
            <CircleX aria-hidden className="size-6 shrink-0 text-destructive" />
            <span>{messages.problemText(step.problem)}</span>
          </p>
          <Button variant="primary" fullWidth onClick={() => onRetry(step.retry)}>
            {t('tryAgain')}
          </Button>
        </section>
      );
    case 'locationDenied':
      return (
        <section role="alert" className="grid gap-3" data-testid="clock-location-denied">
          <p>{t('locationDenied')}</p>
          <ul
            className="grid gap-1 text-sm text-muted-foreground"
            data-testid="clock-location-steps"
          >
            <li>{t('locationSteps.android')}</li>
            <li>{t('locationSteps.iphone')}</li>
          </ul>
          <Button variant="primary" fullWidth onClick={() => onRetry(step.retry)}>
            {t('tryAgain')}
          </Button>
        </section>
      );
    case 'cameraDenied':
      return (
        <section role="alert" className="grid gap-3" data-testid="clock-camera-denied">
          <p>{t('cameraDenied')}</p>
          <Button variant="primary" fullWidth onClick={onBack}>
            {t('tryAgain')}
          </Button>
        </section>
      );
  }
}
