'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { type ReceiptListItemDto, formatTime } from '@point/shared';
import { DataText, useFormat } from '@point/ui';

// One receipt of the day's list (AD-LIST-01 · AD-FMT-10 · add-receipts-list-lookup design D4 / owner RL6): the
// number in tabular digits, the time (`10:42 AM`), the barbers joined with " · " and, for a refund, the badge
// "Refund" — never an amount (AD-PERM-05). The whole row is the link to the receipt page (RL5).

/** `/receipts/sale/<id>` or `/receipts/refund/<id>`. */
export function receiptHref(item: Pick<ReceiptListItemDto, 'kind' | 'sale_id' | 'refund_id'>) {
  return item.kind === 'refund' && item.refund_id !== null
    ? `/receipts/refund/${item.refund_id}`
    : `/receipts/sale/${item.sale_id}`;
}

export function ReceiptRow({ item }: { readonly item: ReceiptListItemDto }) {
  const t = useTranslations('receipts');
  const format = useFormat('ReceiptRow');
  return (
    <li>
      <Link
        href={receiptHref(item)}
        data-testid={`receipt-row-${item.number}`}
        className="flex min-h-14 items-center justify-between gap-3 px-3 py-2 hover:bg-muted"
      >
        <span className="grid min-w-0 gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold tabular-nums break-all">{item.number}</span>
            {item.kind === 'refund' && (
              <span
                data-testid="receipt-refund-badge"
                className="inline-flex items-center rounded-md border border-border px-2 py-0.5 text-xs font-semibold"
              >
                {t('refund')}
              </span>
            )}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <span className="tabular-nums">{formatTime(item.issued_at, format)}</span>
            {item.barbers.length > 0 && (
              <DataText>{item.barbers.join(' · ')}</DataText>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
