'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { type BondedPrinter, ShellPrintError } from '@point/shared';
import { Button, DataText, EmptyState, PageHeader, Skeleton, useGuardedRouter } from '@point/ui';

import { PrintWarning, canBluetoothPrint } from '../../../../components/pos/PrintReceiptButton';
import { targetOfAddress, usePrintReceipt } from '../../../../lib/receipts/use-print-receipt';
import { getShell } from '../../../../lib/shell/get-shell';
import { choosePrinter, usePrinter } from '../../../../lib/shell/printer';
import { printerKeys } from '../../../../lib/shell/printer.keys';

// Receipt printer (add-android-shell design D10 · sales-checkout spec "The Receipt printer page lists the
// paired printers and remembers the choice" · owner AS5 / AS6 / AS7): the phone's paired Bluetooth devices by
// name with *Choose*, Android's Nearby-devices permission asked the first time the list opens, the choice kept
// on this phone and shown as "Printer: <name>". A refused permission shows `printer.permissionDenied` with
// *Open settings* and no list. Without the capability the page only says `printer.unavailable`. When a receipt
// is waiting (`?then=print:<id>`), the choice prints it and the page goes back.

export function PrinterScreen() {
  const t = useTranslations('printer');
  const tAction = useTranslations('common.action');
  const router = useGuardedRouter();
  const search = useSearchParams();
  const capable = canBluetoothPrint();
  const chosen = usePrinter();
  const waiting = targetOfAddress(search.get('then'));
  // The hook needs a target; with none waiting its `print` is never called.
  const { print, printing, failure, clear } = usePrintReceipt(waiting ?? { saleId: '' });

  const list = useQuery({
    queryKey: printerKeys.bonded(),
    queryFn: async () => (await getShell()?.listPrinters?.()) ?? [],
    enabled: capable,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });

  if (!capable) {
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="printer-screen">
        <title>{t('title')}</title>
        <PageHeader title={t('title')} />
        <EmptyState title={t('unavailable')} />
      </div>
    );
  }

  const refused = list.error instanceof ShellPrintError && list.error.code === 'permission';
  const printWaiting = () =>
    void print().then((outcome) => {
      if (outcome === 'printed') router.back();
    });
  const choose = (device: BondedPrinter) => {
    choosePrinter(device);
    // The receipt that sent the user here prints now, with the printer just chosen.
    if (waiting !== null) printWaiting();
  };

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="printer-screen">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {chosen === null ? null : (
        <p className="font-semibold" data-testid="printer-current">
          {t('current', { name: chosen.name })}
        </p>
      )}
      {failure === null ? null : (
        <PrintWarning
          onRetry={() => {
            clear();
            printWaiting();
          }}
          onLater={() => router.back()}
        />
      )}
      {printing || list.isPending ? <Skeleton shape="text" count={3} /> : null}
      {refused ? (
        <div className="grid gap-3" data-testid="printer-permission">
          <p>{t('permissionDenied')}</p>
          <Button
            onClick={() => void getShell()?.openSettings?.()}
            data-testid="printer-open-settings"
          >
            {t('openSettings')}
          </Button>
        </div>
      ) : null}
      {list.isError && !refused ? (
        <EmptyState
          title={t('listFailed')}
          action={{
            label: tAction('retry'),
            onPress: () => void list.refetch(),
            testId: 'printer-reload',
          }}
        />
      ) : null}
      {list.data === undefined ? null : list.data.length === 0 ? (
        <EmptyState title={t('empty')} />
      ) : (
        <ul className="grid gap-2" data-testid="printer-list">
          {list.data.map((device) => (
            <li
              key={device.address}
              className="flex items-center justify-between gap-3 rounded-md border border-border p-3"
            >
              <DataText>{device.name}</DataText>
              <Button
                onClick={() => choose(device)}
                data-testid={`printer-choose-${device.address}`}
              >
                {t('choose')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
