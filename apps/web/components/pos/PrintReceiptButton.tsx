'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Button, useGuardedRouter } from '@point/ui';

import {
  type PrintTarget,
  printAddress,
  usePrintReceipt,
} from '../../lib/receipts/use-print-receipt';
import { getShell } from '../../lib/shell/get-shell';
import { readPrinter } from '../../lib/shell/printer';

// "Print receipt" (add-android-shell design D10 · sales-checkout spec "Print sends the stored receipt image
// to the chosen printer" · "A printer error never blocks the sale" · "Auto-print prints once after FINISH" ·
// owner AS7 / AS8): shown only where the shell reports `print.bluetooth`; with no printer chosen it opens
// *Receipt printer* first; a failed print shows the non-blocking warning with *Retry* and *Print later* and
// leaves the sale as it is. `auto` prints once when the screen shows, only when a printer is already chosen.

export interface PrintReceiptButtonProps {
  readonly target: PrintTarget;
  readonly auto?: boolean;
}

/** True where the page runs inside a shell that can print (the Android app). */
export const canBluetoothPrint = (): boolean => getShell()?.capabilities().print.bluetooth === true;

export function PrintReceiptButton({ target, auto = false }: Readonly<PrintReceiptButtonProps>) {
  const t = useTranslations('printer');
  const router = useGuardedRouter();
  const { print, printing, failure, clear } = usePrintReceipt(target);
  const [later, setLater] = useState(false);
  const capable = canBluetoothPrint();
  const autoDone = useRef(false);

  useEffect(() => {
    // Once per mounted screen: reopening the sale mounts a screen with `auto` false (AS8).
    if (!auto || !capable || autoDone.current || readPrinter() === null) return;
    autoDone.current = true;
    void print();
  }, [auto, capable, print]);

  if (!capable) return null;
  const press = async () => {
    setLater(false);
    if ((await print()) === 'no_printer') router.push(`/printer?then=${printAddress(target)}`);
  };
  return (
    <>
      <Button fullWidth loading={printing} onClick={press} data-testid="print-receipt">
        {t('print')}
      </Button>
      {failure !== null && !later ? (
        <PrintWarning
          onRetry={() => {
            clear();
            void press();
          }}
          onLater={() => setLater(true)}
        />
      ) : null}
    </>
  );
}

/** The non-blocking warning of a failed print (`printer.failed`): the sale is not touched. */
export function PrintWarning({
  onRetry,
  onLater,
}: Readonly<{ onRetry: () => void; onLater: () => void }>) {
  const t = useTranslations('printer');
  const tAction = useTranslations('common.action');
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-warning-subtle p-3"
      data-testid="print-warning"
    >
      <p className="min-w-0 flex-1 text-sm font-semibold">{t('failed')}</p>
      <Button onClick={onRetry} data-testid="print-retry">
        {tAction('retry')}
      </Button>
      <Button variant="secondary" onClick={onLater} data-testid="print-later">
        {t('later')}
      </Button>
    </div>
  );
}
