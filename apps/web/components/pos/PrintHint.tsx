'use client';

import { useTranslations } from 'next-intl';

import { canBluetoothPrint } from './PrintReceiptButton';

// Where nothing can print (a browser, an iPhone's installed app): the hint of AD-POS-13 in place of the
// button — "To print, open this sale on an Android phone" (`printer.printHint`, English locked).
export function PrintHint() {
  const t = useTranslations('printer');
  if (canBluetoothPrint()) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="print-hint">
      {t('printHint')}
    </p>
  );
}
