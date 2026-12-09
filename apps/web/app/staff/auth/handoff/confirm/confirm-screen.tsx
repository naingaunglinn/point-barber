'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { Button } from '@point/ui';

import { api } from '../../../../../lib/api/client';

// The confirm step of the installed iPhone app's Google sign-in (owner A+B, 08/Dec/2026 — ADR-005
// Amendment · P1.AUTH.04 / 07): before any session exists the browser asks whether the person just tapped
// *Continue with Google* in the app. Only *Continue* makes the session; *Cancel* drops the flow. The answer
// is bound to this browser by the confirm cookie the API set; the page reads and writes no cookie or web
// storage itself, and each button posts once.

type Decision = 'continue' | 'cancel';
const MAX_DEVICE = 100;

export function ConfirmScreen({ device }: Readonly<{ device: string | undefined }>) {
  const t = useTranslations('auth.handoff');
  const tCommon = useTranslations('common.action');
  const decide = useMutation({
    mutationFn: (decision: Decision) =>
      api<{ status: 'confirmed' | 'cancelled' }>('/auth/handoff/confirm', {
        method: 'POST',
        body: { decision },
        signIn: true,
      }),
  });
  const label = (device ?? '').slice(0, MAX_DEVICE).trim();

  if (decide.data?.status === 'confirmed') {
    return (
      <Screen title={t('title')}>
        <p data-testid="confirm-done">{t('body')}</p>
      </Screen>
    );
  }
  if (decide.data?.status === 'cancelled') {
    return (
      <Screen title={t('cancelled')}>
        <p data-testid="confirm-cancelled">{t('cancelled')}</p>
      </Screen>
    );
  }
  if (decide.isError) {
    return (
      <Screen title={t('expired')}>
        <p role="alert" data-testid="confirm-expired">
          {t('expired')}
        </p>
      </Screen>
    );
  }

  // Both buttons are plain buttons, neither is the default of Enter (the owner's text asks the person to
  // read first).
  return (
    <Screen
      title={t('confirm.title', { device: label === '' ? t('confirm.deviceUnknown') : label })}
    >
      <div className="flex flex-col gap-2">
        <Button
          data-testid="confirm-continue"
          variant="primary"
          fullWidth
          loading={decide.isPending && decide.variables === 'continue'}
          disabled={decide.isPending}
          onClick={() => decide.mutate('continue')}
        >
          {t('confirm.continue')}
        </Button>
        <Button
          data-testid="confirm-cancel"
          variant="secondary"
          fullWidth
          disabled={decide.isPending}
          onClick={() => decide.mutate('cancel')}
        >
          {tCommon('cancel')}
        </Button>
      </div>
    </Screen>
  );
}

function Screen({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-4">
      <title>{title}</title>
      <h1 className="text-xl font-bold" data-testid="confirm-title">
        {title}
      </h1>
      {children}
    </main>
  );
}
