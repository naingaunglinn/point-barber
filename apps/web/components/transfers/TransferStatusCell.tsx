'use client';

import { useTranslations } from 'next-intl';

import { type TransferListItem, StockTransferStatus } from '@point/shared';
import { FlagChip, StatusBadge } from '@point/ui';

// The status of a transfer in a list (AD-CMP-05 · AD-STK-04): the badge — DRAFT neutral, SENT "In transit" info,
// RECEIVED success, CANCELLED muted — and, on a RECEIVED transfer, the warning flag "Short N" / "Over N". The
// list item carries the flags and the two sums, not a count per flag: with one flag N is the whole difference;
// with both (a short line and an over line) the sums cannot say how many of each, so the row says so in words
// and the page shows the count of every line.

export function TransferStatusCell({ item }: Readonly<{ item: TransferListItem }>) {
  const t = useTranslations('transfers.list');
  const short = item.flags.includes('short');
  const over = item.flags.includes('over');
  const net = Math.abs((item.quantity_sent ?? 0) - (item.quantity_received ?? 0));
  return (
    <span className="flex flex-wrap items-center gap-2" data-testid={`transfer-status-${item.id}`}>
      <StatusBadge table="stock_transfers" code={item.status} />
      {item.status === StockTransferStatus.RECEIVED && short && !over ? (
        <FlagChip flag="transfer_short" count={net} />
      ) : null}
      {item.status === StockTransferStatus.RECEIVED && over && !short ? (
        <FlagChip flag="transfer_over" count={net} />
      ) : null}
      {item.status === StockTransferStatus.RECEIVED && over && short ? (
        <span className="text-xs font-semibold">{t('mixed')}</span>
      ) : null}
    </span>
  );
}
