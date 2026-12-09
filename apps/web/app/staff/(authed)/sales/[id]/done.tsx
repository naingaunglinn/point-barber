'use client';

import { useTranslations } from 'next-intl';

import { type SaleDto, type VisitDto, formatDateTime } from '@point/shared';
import { FormAlert, LockBanner, useFormat, useGuardedRouter } from '@point/ui';

import { FinishedSale } from '../../../../../components/pos/FinishedSale';
import { SaleLines } from '../../../../../components/pos/SaleLines';
import { PrintHint } from '../../../../../components/pos/PrintHint';
import { PrintReceiptButton } from '../../../../../components/pos/PrintReceiptButton';
import { SuccessPanel } from '../../../../../components/pos/SuccessPanel';
import { useReceipt, useReceiptPdf } from '../../../../../lib/pos/queries';
import { useMe } from '../../../../../lib/session/use-me';
import { useSharePdf } from '../../../../../lib/receipts/use-share-pdf';

// The end states of a sale (AD-POS-13 · AD-DET-03 · AD-RCPT-01 / 02 · add-walkin-visit-checkout tasks
// 13.5 – 13.7): right after FINISH the success panel ("Next customer" → Today, no auto-redirect); a
// finished sale opened again by its link the lock banner and the on-screen receipt; both "View / share
// PDF". The PDF is loaded as a blob when the screen shows (the button is busy until then), so the tap
// shares or opens it at once, inside the user's gesture; a tap after a failed load loads it again. A
// Print receipt (add-android-shell design D10) sits next to it in the Android app, the hint elsewhere. A
// CANCELLED sale is read-only with its reason; a product-only sale (no visit — add-product-lines task 7.4)
// shows when it was cancelled — the sale carries no reason or name of its own (the reason is in the audit row).

function useShare(sale: SaleDto) {
  return useSharePdf(useReceiptPdf(sale.id), `${sale.receipt_number ?? sale.id}.pdf`);
}

export function Finished({
  sale,
  justFinished,
}: {
  readonly sale: SaleDto;
  readonly justFinished: boolean;
}) {
  const router = useGuardedRouter();
  const receipt = useReceipt(sale.id, !justFinished);
  const { sharing, problem, share } = useShare(sale);
  // Auto-print (owner AS8): once, right after FINISH, when the company setting is on; reopening never prints.
  const me = useMe().data;
  const autoPrint = justFinished && me?.settings['receipt.auto_print'] === true;
  const print = (
    <>
      <PrintReceiptButton target={{ saleId: sale.id }} auto={autoPrint} />
      <PrintHint />
    </>
  );
  return (
    <div className="grid gap-4">
      {problem !== null && <FormAlert problem={problem} />}
      {justFinished ? (
        <SuccessPanel
          sale={sale}
          sharing={sharing}
          onShare={share}
          onNext={() => router.push('/today')}
          print={print}
        />
      ) : (
        <FinishedSale
          sale={sale}
          receipt={receipt.data}
          sharing={sharing}
          onShare={share}
          print={print}
        />
      )}
    </div>
  );
}

export function Cancelled({
  sale,
  visit,
}: {
  readonly sale: SaleDto;
  readonly visit: VisitDto | undefined;
}) {
  const t = useTranslations('pos.cancelled');
  const tSale = useTranslations('pos.sale.cancel');
  const format = useFormat('Cancelled');
  const at = visit?.incomplete_at ?? sale.cancelled_at;
  return (
    <div className="grid gap-4" data-testid="sale-cancelled">
      {at !== null && (
        <LockBanner
          message={
            visit === undefined
              ? tSale('locked', { datetime: formatDateTime(at, format) })
              : t('locked', {
                  datetime: formatDateTime(at, format),
                  name: visit.incomplete_by?.display_name ?? '',
                  reason: visit.incomplete_reason ?? '',
                })
          }
        />
      )}
      <SaleLines items={sale.items} canEdit={false} onRemove={() => undefined} />
    </div>
  );
}
