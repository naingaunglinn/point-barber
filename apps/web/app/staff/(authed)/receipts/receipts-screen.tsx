'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { type BusinessDate, normalizeReceiptNumber, plusDays, todayMmt } from '@point/shared';
import {
  Button,
  DateInput,
  EmptyState,
  ErrorState,
  FormAlert,
  PageHeader,
  SearchInput,
  Skeleton,
  useGuardedRouter,
  useNow,
} from '@point/ui';

import { StaffOfflineBanner } from '../../../../components/pos/OfflineHelp';
import { ReceiptRow } from '../../../../components/receipts/ReceiptRow';
import { type ScreenProblem, screenProblem } from '../../../../lib/pos/problem';
import { lookupReceipt, useReceiptList } from '../../../../lib/receipts/queries';
import { useBranch } from '../../../../lib/session/branch';

// Sales › Receipts (AD-POS-13 · AD-LIST-01 · AD-NAV-04 · AD-PERM-05 · AD-STATE-01..03 · add-receipts-list-lookup
// tasks 4.2 / 4.3 · owner RL4 – RL6): the branch's receipts of a day, newest first, each with its number, time
// and barbers and never an amount; the chips Today and Yesterday and a date field from today − 7 to today;
// the "Receipt number" search that opens the receipt found, or says there is none at the user's branches; "Load
// more" for 25 more. Open to every signed-in staff member (no code). The branch comes from the context chip —
// with "All branches" chosen, the default branch of AD-NAV-04.

const DAYS_BACK = 7;
const CHIP =
  'inline-flex min-h-11 items-center rounded-full border px-4 text-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground';

export function ReceiptsScreen() {
  const t = useTranslations('receipts');
  const router = useGuardedRouter();
  const now = useNow();
  const { startBranch } = useBranch();
  const today = todayMmt(now);
  const yesterday = plusDays(today, -1);
  // null = today, so the list follows the clock past midnight (D-PLT-15).
  const [chosen, setChosen] = useState<BusinessDate | null>(null);
  const date = chosen ?? today;
  const list = useReceiptList(startBranch?.id, date);
  const [number, setNumber] = useState('');
  const [searching, setSearching] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [searchProblem, setSearchProblem] = useState<ScreenProblem | null>(null);
  const messageId = useId();

  const search = async () => {
    // Trimmed, Myanmar digits read as 0 – 9, upper case — as the server reads it (AD-FMT-10).
    const normalized = normalizeReceiptNumber(number);
    if (normalized === null || searching) return;
    setSearching(true);
    setNotFound(false);
    setSearchProblem(null);
    try {
      const found = await lookupReceipt(normalized);
      if (found === null) setNotFound(true);
      else
        router.push(
          found.kind === 'refund' && found.refund_id !== null
            ? `/receipts/refund/${found.refund_id}`
            : `/receipts/sale/${found.sale_id}`,
        );
    } catch (error) {
      setSearchProblem(screenProblem(error));
    } finally {
      setSearching(false);
    }
  };

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="receipts">
      <title>{t('title')}</title>
      <StaffOfflineBanner />
      <PageHeader title={t('title')} />

      <div className="grid gap-1">
        <SearchInput
          value={number}
          onChange={(value) => {
            setNumber(value);
            setNotFound(false);
            setSearchProblem(null);
          }}
          onSearch={() => void search()}
          placeholder={t('search')}
        />
        {searchProblem !== null && <FormAlert problem={searchProblem} />}
        {notFound && (
          <p
            id={messageId}
            role="alert"
            className="text-sm text-destructive"
            data-testid="receipt-not-found"
          >
            {t('notFound')}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" data-testid="receipts-days">
        <button
          type="button"
          className={CHIP}
          aria-pressed={date === today}
          data-testid="receipts-today"
          onClick={() => setChosen(null)}
        >
          {t('today')}
        </button>
        <button
          type="button"
          className={CHIP}
          aria-pressed={date === yesterday}
          data-testid="receipts-yesterday"
          onClick={() => setChosen(yesterday)}
        >
          {t('yesterday')}
        </button>
        <DateInput
          value={date}
          onChange={(value) => setChosen(value === today ? null : value)}
          min={plusDays(today, -DAYS_BACK)}
          max={today}
          aria-label={t('date')}
        />
      </div>

      {list.isError ? (
        <ErrorState problem={screenProblem(list.error)} onRetry={() => list.refetch()} />
      ) : list.data === undefined ? (
        <div aria-busy="true" className="grid gap-2" data-testid="receipts-loading">
          <Skeleton shape="text" />
          <Skeleton shape="text" />
          <Skeleton shape="text" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} />
      ) : (
        <>
          <ul
            className="grid divide-y divide-border rounded-md border border-border"
            data-testid="receipts-list"
          >
            {items.map((item) => (
              <ReceiptRow key={`${item.kind}-${item.number}`} item={item} />
            ))}
          </ul>
          {list.hasNextPage && (
            <Button
              variant="secondary"
              fullWidth
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
              data-testid="receipts-load-more"
            >
              {t('loadMore')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
