'use client';

import { useTranslations } from 'next-intl';

import { Button, ErrorState, FormAlert, ReceiptRenderer, Skeleton } from '@point/ui';

import { StaffOfflineBanner } from '../../../../components/pos/OfflineHelp';
import { PrintHint } from '../../../../components/pos/PrintHint';
import { PrintReceiptButton } from '../../../../components/pos/PrintReceiptButton';
import { toReceiptView } from '../../../../components/pos/receipt-view';
import { screenProblem } from '../../../../lib/pos/problem';
import { useReceiptPage, useReceiptPagePdf } from '../../../../lib/receipts/queries';
import type { ReceiptKind } from '../../../../lib/receipts/receipts.keys';
import { useSharePdf } from '../../../../lib/receipts/use-share-pdf';
import { MainQueryState } from '../../../../lib/session/main-query-state';

// A receipt opened from Sales › Receipts (D-PAY-06 · D-PAY-07 · AD-RCPT-01 / 02 · AD-POS-13 · add-receipts-list-lookup
// task 4.4 · owner RL5): `/receipts/sale/<id>` and `/receipts/refund/<id>` read only `GET /v1/sales/{id}/receipt`
// or `GET /v1/refunds/{id}/receipt` (operational — any staff in read scope) and never `GET /v1/sales/{id}`, so
// a colleague without `sale.view` sees the receipt, amounts included, with "View / share PDF" — the stored file,
// the same bytes on every reopen. A 404 (another branch, no such row) is the not-found state.
export function ReceiptPage({ kind, id }: { readonly kind: ReceiptKind; readonly id: string }) {
  const t = useTranslations();
  const receipt = useReceiptPage(kind, id);
  const pdf = useReceiptPagePdf(kind, id);
  const { sharing, problem, share } = useSharePdf(pdf, `${receipt.data?.number ?? id}.pdf`);

  if (receipt.isError) {
    return (
      <MainQueryState error={receipt.error}>
        <div>
          <ErrorState problem={screenProblem(receipt.error)} onRetry={() => receipt.refetch()} />
        </div>
      </MainQueryState>
    );
  }
  if (receipt.data === undefined) {
    return (
      <div aria-busy="true">
        <Skeleton shape="text" />
      </div>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="receipt-page">
      <title>{receipt.data.number}</title>
      <h1 className="sr-only">{receipt.data.number}</h1>
      <StaffOfflineBanner />
      {problem !== null && <FormAlert problem={problem} />}
      <ReceiptRenderer receipt={toReceiptView(receipt.data)} />
      <Button fullWidth loading={sharing} onClick={share} data-testid="receipt-share">
        {t('pos.success.share')}
      </Button>
      <PrintReceiptButton target={kind === 'sale' ? { saleId: id } : { refundId: id }} />
      <PrintHint />
    </div>
  );
}
