'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';

import { type PrintFailureCode, ShellPrintError } from '@point/shared';
import { toast } from '@point/ui';

import { apiBlob } from '../api/client';
import { getShell } from '../shell/get-shell';
import { readPrinter } from '../shell/printer';

// Print receipt (add-android-shell design D10 · sales-checkout spec "Print sends the stored receipt image to
// the chosen printer" · owner AS7): the stored 1-bit PNG of the sale or the refund (`format=png`) goes, as
// base64, to `shell.print` for the printer chosen on this phone. The outcome is a value, never a throw: a
// printer error leaves the sale as it is and the screen shows its non-blocking warning (D-PAY-07 · AD-RCPT-02).

export type PrintTarget = { readonly saleId: string } | { readonly refundId: string };

export type PrintOutcome = 'printed' | 'no_printer' | 'failed';

const pathOf = (target: PrintTarget): string =>
  'saleId' in target
    ? `/sales/${target.saleId}/receipt?format=png`
    : `/refunds/${target.refundId}/receipt?format=png`;

/** The id the printer page carries in `?then=print:<id>` (a refund's id is `refund:<id>`). */
export const printAddress = (target: PrintTarget): string =>
  'saleId' in target ? `print:${target.saleId}` : `print:refund:${target.refundId}`;

/** The target a `?then=` value names, or null. */
export function targetOfAddress(value: string | null): PrintTarget | null {
  if (value === null || !value.startsWith('print:')) return null;
  const rest = value.slice('print:'.length);
  if (rest.startsWith('refund:')) {
    const refundId = rest.slice('refund:'.length);
    return refundId === '' ? null : { refundId };
  }
  return rest === '' ? null : { saleId: rest };
}

/** Base64 of a blob, in chunks so a long image does not overflow the call stack. */
async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const CHUNK = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCodePoint(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

export function usePrintReceipt(target: PrintTarget) {
  const t = useTranslations('printer');
  const [printing, setPrinting] = useState(false);
  const [failure, setFailure] = useState<PrintFailureCode | null>(null);
  const key = 'saleId' in target ? target.saleId : target.refundId;
  const refund = 'refundId' in target;

  const print = useCallback(async (): Promise<PrintOutcome> => {
    const shell = getShell();
    const printer = readPrinter();
    if (shell === null) return 'failed';
    if (printer === null) return 'no_printer';
    setPrinting(true);
    setFailure(null);
    try {
      const image = await toBase64(
        await apiBlob(pathOf(refund ? { refundId: key } : { saleId: key })),
      );
      await shell.print({ image, printer: { address: printer.address } });
      toast.success(t('printed'));
      return 'printed';
    } catch (error) {
      setFailure(error instanceof ShellPrintError ? error.code : 'failed');
      return 'failed';
    } finally {
      setPrinting(false);
    }
  }, [key, refund, t]);

  return { print, printing, failure, clear: () => setFailure(null) };
}
