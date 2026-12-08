'use client';

import { useTranslations } from 'next-intl';

import { type TransferListItem, StockTransferStatus, formatTime } from '@point/shared';
import { CardList, ErrorState, useGuardedRouter } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { useRealtime } from '../../lib/realtime/use-realtime';
import { useMyTransfers } from '../../lib/transfers/queries';
import { TRANSFERS_REALTIME_MAP } from '../../lib/transfers/transfers-map';
import { useBranchName } from '../../lib/transfers/use-names';

// The "Transfer to receive" cards of Today (add-stock-transfers spec "Today shows the transfers to receive" ·
// AD-TODAY-02 · AD-NTF-03 · AD-STATE-02 · design D11 · task 6.6 · TR1 ★): one card for each SENT transfer that
// `GET /v1/me/stock-transfers` returns — the sending branch, the number of lines and the send time — after "In
// progress" and before the next bookings; a tap opens the transfer page with its receive form. With none, nothing
// is shown (no empty card); while loading, nothing; a failed query shows the error state with Retry.

function TransferCards({ rows }: Readonly<{ rows: readonly TransferListItem[] }>) {
  const t = useTranslations('transfers.today');
  const router = useGuardedRouter();
  const branchName = useBranchName();
  return (
    <section className="grid gap-3" aria-label={t('title')} data-testid="today-transfers">
      <CardList
        rows={rows}
        rowKey={(item) => item.id}
        onRowPress={(item) => router.push(`/stock/transfers/${item.id}`)}
        card={(item) => ({
          fields: [
            <span key="title" data-testid={`today-transfer-${item.id}`}>
              {t('title')}
            </span>,
            t(item.line_count === 1 ? 'lineOne' : 'line', {
              branch: branchName(item.from_branch_id),
              count: item.line_count,
              time: item.sent_at === null ? '' : formatTime(item.sent_at, { locale: 'en' }),
            }),
          ],
        })}
      />
    </section>
  );
}

export function TodayTransfers() {
  useRealtime(TRANSFERS_REALTIME_MAP);
  const mine = useMyTransfers({ status: [StockTransferStatus.SENT] });
  if (mine.data === undefined && mine.isError) {
    const { code, request_id } = screenProblem(mine.error);
    return (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => void mine.refetch()}
      />
    );
  }
  const rows = mine.data ?? [];
  return rows.length === 0 ? null : <TransferCards rows={rows} />;
}
