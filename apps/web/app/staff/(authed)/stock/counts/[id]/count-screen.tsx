'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  CountLimits,
  type StockCount,
  StockCountStatus,
  formatDateTime,
  localized,
} from '@point/shared';
import {
  Button,
  ErrorState,
  FormAlert,
  LockBanner,
  PageHeader,
  ReadOnlyFields,
  ReasonDialog,
  Skeleton,
  StatusBadge,
  Stepper,
} from '@point/ui';

import { AddFoundDialog } from '../../../../../../components/counts/AddFoundDialog';
import { CountEntry } from '../../../../../../components/counts/CountEntry';
import { CountReviewStep } from '../../../../../../components/counts/CountReviewStep';
import { CountTable, type CountTableRow } from '../../../../../../components/counts/CountTable';
import { useCountAccess } from '../../../../../../lib/counts/access';
import { type Refusal, refusalOf } from '../../../../../../lib/counts/problem';
import { COUNTS_REALTIME_MAP } from '../../../../../../lib/counts/counts-map';
import { useCancelCount, useCount } from '../../../../../../lib/counts/queries';
import { useRealtime } from '../../../../../../lib/realtime/use-realtime';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { MainQueryState } from '../../../../../../lib/session/main-query-state';
import { useBranchName } from '../../../../../../lib/transfers/use-names';

// /stock/counts/[id] — one count (add-stock-counts spec "The count screen is a blind entry step" · "The review step
// shows the differences and posts the count" · AD-STK-05 · AD-WIZ-01 · AD-DET-03 · AD-RSN-01 · design D13 · tasks
// 6.4 / 6.5): the steps Count › Review › Post. An IN_PROGRESS count a `stock.count` holder may change is the entry
// step (progress, the lines with empty fields, *Add product found on the shelf*, *Review*, *Cancel count*) and then
// the review step; a POSTED or CANCELLED count shows the lock banner (who and when) and its values as text; a
// reader without `stock.count` sees the lines as text, blind like the count (a barber with `stock.usage`). The
// page never asks the review of a reader — the route needs `stock.count`. A refusal (403, 404) is the page's state.

const STEPS = ['count', 'review', 'post'] as const;
type Step = 'count' | 'review';

function stepsOf(position: 'count' | 'review' | 'done') {
  const at = position === 'count' ? 0 : position === 'review' ? 1 : 3;
  return STEPS.map((key, index) => ({
    key,
    state: index < at ? ('done' as const) : index === at ? ('current' as const) : ('todo' as const),
  }));
}

function CountView({
  count,
  reload,
}: Readonly<{ count: StockCount; reload: () => Promise<StockCount | undefined> }>) {
  const t = useTranslations('stock.counts');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const branchName = useBranchName();
  const access = useCountAccess();
  const cancel = useCancelCount(count.id);
  const [step, setStep] = useState<Step>('count');
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelAlert, setCancelAlert] = useState<Refusal | null>(null);
  const { status } = count;
  const open = status === StockCountStatus.IN_PROGRESS;
  const counter = access.canCount(count.branch_id);

  const lock = (() => {
    if (status === StockCountStatus.POSTED) {
      return t('lock.posted', {
        name: count.posted_by?.display_name ?? '',
        time: count.posted_at === null ? '' : formatDateTime(count.posted_at, { locale: 'en' }),
      });
    }
    if (status === StockCountStatus.CANCELLED) {
      return t('lock.cancelled', {
        time:
          count.cancelled_at === null ? '' : formatDateTime(count.cancelled_at, { locale: 'en' }),
      });
    }
    return null;
  })();

  const cancelNow = async (note: string | null | undefined) => {
    try {
      await cancel.mutateAsync({ reason: note ?? '' });
      setCancelling(false);
      setCancelAlert(null);
    } catch (error) {
      setCancelAlert(refusalOf(error));
    }
  };

  const rows: CountTableRow[] = count.items.map((line) => ({
    key: line.id,
    name: localized(line.product, 'name', locale),
    sku: line.product.sku,
    expected: line.expected_quantity,
    counted: line.counted_quantity,
    difference: line.difference_quantity,
    reason:
      line.adjustment_reason === null ? null : localized(line.adjustment_reason, 'name', locale),
    note: line.note,
  }));

  let body;
  if (open && counter) {
    body =
      step === 'review' ? (
        <CountReviewStep
          count={count}
          onBack={() => setStep('count')}
          onReload={() => void reload()}
        />
      ) : (
        <>
          <CountEntry count={count} onStale={() => void reload()} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAdding(true)} data-testid="count-add">
              {t('addFound')}
            </Button>
            <Button
              variant="primary"
              onClick={() => setStep('review')}
              data-testid="count-review-next"
            >
              {t('reviewNext')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setCancelAlert(null);
                setCancelling(true);
              }}
              data-testid="count-cancel"
            >
              {t('cancel.title')}
            </Button>
          </div>
        </>
      );
  } else {
    body = (
      <>
        <p className="text-lg font-semibold tabular-nums" role="status">
          {t('progress', { counted: count.progress.counted, total: count.progress.total })}
        </p>
        <CountTable
          rows={rows}
          showExpected={count.items.some((line) => line.expected_quantity !== null)}
          testId="count-values"
        />
      </>
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-[960px] gap-6" data-testid="count-page">
      <title>{t('detail.title')}</title>
      <PageHeader title={t('detail.title')} subtitle={branchName(count.branch_id)} />
      {status === StockCountStatus.CANCELLED || (open && !counter) ? null : (
        <Stepper
          steps={stepsOf(open ? step : 'done').map((item) => ({
            key: item.key,
            label: t(`steps.${item.key}`),
            state: item.state,
          }))}
        />
      )}
      {lock === null ? null : <LockBanner message={lock} />}
      {open && counter ? null : (
        <ReadOnlyFields
          fields={[
            {
              label: t('column.status'),
              value: <StatusBadge table="stock_counts" code={status} />,
            },
            ...(count.notes === null
              ? []
              : [{ label: t('startDialog.notes'), value: count.notes }]),
          ]}
        />
      )}
      {body}
      {adding ? (
        <AddFoundDialog
          countId={count.id}
          branchId={count.branch_id}
          onClose={() => setAdding(false)}
        />
      ) : null}
      <ReasonDialog
        open={cancelling}
        title={t('cancel.title')}
        consequence={t('cancel.consequence')}
        source={{ type: 'free' }}
        confirmLabel={t('cancel.title')}
        keepLabel={t('cancel.keep')}
        noteLabel={t('cancel.reason')}
        noteMaxLength={CountLimits.CANCEL_REASON_MAX}
        destructive
        {...(cancelAlert === null ? {} : { alert: <FormAlert problem={cancelAlert} /> })}
        onConfirm={(result) => cancelNow(result.note)}
        onCancel={() => setCancelling(false)}
      />
    </div>
  );
}

export function CountScreen({ id }: Readonly<{ id: string }>) {
  useRealtime(COUNTS_REALTIME_MAP);
  const count = useCount(id);
  const { data, error } = count;
  if (data === undefined && error !== null) {
    const { code, request_id } = screenProblem(error);
    return (
      <MainQueryState error={error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => void count.refetch()}
        />
      </MainQueryState>
    );
  }
  if (data === undefined) return <Skeleton shape="row" count={3} />;
  return <CountView count={data} reload={async () => (await count.refetch()).data} />;
}
