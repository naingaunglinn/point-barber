'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  COUNT_REVIEW_FILTERS,
  type CountReviewFilter,
  type StockCount,
  localized,
  moneyFromWire,
} from '@point/shared';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FormAlert,
  MoneyText,
  Skeleton,
  toast,
} from '@point/ui';

import { countKeys } from '../../lib/counts/count.keys';
import { type Refusal, refusalOf } from '../../lib/counts/problem';
import { useCountReview, usePostCount } from '../../lib/counts/queries';
import { useCountWarningSentences } from '../../lib/counts/warnings';
import { screenProblem } from '../../lib/pos/problem';
import { quantityText } from '../../lib/stock/format';
import { useBranchName } from '../../lib/transfers/use-names';
import { CountTable, type CountTableRow } from './CountTable';

// The review step of /stock/counts/[id] (add-stock-counts spec "The review step shows the differences and posts the
// count" · design D13 · AD-STK-05 · AD-CONF-01 / 02 · AD-DET-03 · AD-TOAST-01 · task 6.5): the tabs *All*,
// *Uncounted* and *Different* with the system, counted and difference of each line, the summary, and **Post count**
// only when no line is uncounted. The confirmation names the branch, the number of products and the short and over
// quantities and says it can't be undone; the post carries `expected_updated_at` = the `updated_at` of the count the
// screen loaded. `conflict` reloads the count and its review under a message; `count_incomplete` opens *Uncounted*;
// a 200 shows the toast (the warnings of the post as a warning toast — owner 02/Dec/2026) and the posted lock, which
// the page draws from the count the post returned.

export interface CountReviewStepProps {
  readonly count: StockCount;
  readonly onBack: () => void;
  /** Loads the count again (after a conflict or a refusal that means it changed). */
  readonly onReload: () => void;
}

export function CountReviewStep({ count, onBack, onReload }: CountReviewStepProps) {
  const t = useTranslations('stock.counts');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const client = useQueryClient();
  const branchName = useBranchName();
  const sentences = useCountWarningSentences();
  const post = usePostCount(count.id);
  const [filter, setFilter] = useState<CountReviewFilter>('all');
  const [confirming, setConfirming] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const review = useCountReview(count.id, filter, true);
  const { data, error } = review;

  const reload = () => {
    onReload();
    void client.invalidateQueries({ queryKey: countKeys.reviewOf(count.id) });
  };

  const submit = async () => {
    try {
      const posted = await post.mutateAsync({ expected_updated_at: count.updated_at });
      setConfirming(false);
      const lines = sentences(posted);
      if (lines.length > 0) toast.warning([t('posted'), ...lines].join(' '));
      else toast.success(t('posted'));
    } catch (failure) {
      const refusal = refusalOf(failure);
      setConfirming(false);
      setAlert(refusal);
      if (refusal.code === 'count_incomplete') setFilter('uncounted');
      if (refusal.code === 'conflict' || refusal.code === 'count_incomplete') reload();
    }
  };

  let body;
  if (data === undefined && error !== null) {
    const { code, request_id } = screenProblem(error);
    body = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => void review.refetch()}
      />
    );
  } else if (data === undefined) {
    body = <Skeleton shape="row" count={3} />;
  } else {
    const rows: CountTableRow[] = data.items.map((line) => ({
      key: line.item_id,
      name: localized(line.product, 'name', locale),
      sku: line.product.sku,
      expected: line.expected_quantity,
      counted: line.counted_quantity,
      difference: line.difference_quantity,
      reason:
        line.adjustment_reason === null ? null : localized(line.adjustment_reason, 'name', locale),
      note: line.note,
      cost: line.last_unit_cost_amount,
    }));
    const { summary } = data;
    body = (
      <>
        <dl
          className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border border-border p-3 text-sm sm:grid-cols-5"
          data-testid="count-summary"
        >
          {(
            [
              ['counted', summary.counted],
              ['uncounted', summary.uncounted],
              ['different', summary.different],
              ['short', summary.short_quantity],
              ['over', summary.over_quantity],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="grid gap-0.5">
              <dt className="text-muted-foreground">{t(`summary.${key}`)}</dt>
              <dd className="font-semibold tabular-nums" data-testid={`count-summary-${key}`}>
                {quantityText(value)}
              </dd>
            </div>
          ))}
          {summary.approx_cost_amount === null ? null : (
            <div className="col-span-2 grid gap-0.5 sm:col-span-5">
              <dt className="text-muted-foreground">{t('summary.approxCost')}</dt>
              <dd className="font-semibold tabular-nums" data-testid="count-summary-approxCost">
                <MoneyText amount={moneyFromWire(summary.approx_cost_amount)} />
              </dd>
            </div>
          )}
        </dl>
        {rows.length === 0 ? (
          <EmptyState title={t('review.empty')} />
        ) : (
          <CountTable
            rows={rows}
            showExpected
            showCost={summary.approx_cost_amount !== null || rows.some((row) => row.cost !== null)}
            testId="count-review-table"
          />
        )}
        {summary.uncounted > 0 ? (
          <p role="status" className="text-sm font-semibold" data-testid="count-uncounted-left">
            {t('uncountedLeft', { count: summary.uncounted })}
          </p>
        ) : null}
        <ConfirmDialog
          open={confirming}
          title={t('post.title')}
          consequence={t('post.body', {
            branch: branchName(count.branch_id),
            products: summary.different,
            short: summary.short_quantity,
            over: summary.over_quantity,
          })}
          confirmLabel={t('post.title')}
          onConfirm={submit}
          onCancel={() => setConfirming(false)}
        />
      </>
    );
  }

  return (
    <section className="grid gap-4" data-testid="count-review">
      {alert === null ? null : <FormAlert problem={alert} data-testid="count-review-alert" />}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('steps.review')}>
        {COUNT_REVIEW_FILTERS.map((value) => (
          <Button
            key={value}
            role="tab"
            variant={filter === value ? 'primary' : 'secondary'}
            aria-selected={filter === value}
            onClick={() => setFilter(value)}
            data-testid={`count-tab-${value}`}
          >
            {t(`tab.${value}`)}
          </Button>
        ))}
      </div>
      {body}
      <div className="flex flex-wrap gap-2">
        <Button onClick={onBack} data-testid="count-back">
          {t('back')}
        </Button>
        {data !== undefined && data.summary.uncounted === 0 ? (
          <Button
            variant="primary"
            onClick={() => {
              setAlert(null);
              setConfirming(true);
            }}
            data-testid="count-post"
          >
            {t('post.title')}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
