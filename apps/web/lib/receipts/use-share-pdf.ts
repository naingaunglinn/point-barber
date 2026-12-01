'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { shareReceiptPdf } from '../../components/pos/share-receipt';
import { type ScreenProblem, screenProblem } from '../pos/problem';

// "View / share PDF" of a receipt screen (AD-POS-13 · AD-RCPT-02 · add-walkin-visit-checkout task 13.6): the
// PDF is loaded as a blob when the screen shows (the button is busy until then), so the tap shares or opens
// it at once, inside the user's gesture; a tap after a failed load loads it again. Shared by the success
// panel of a sale and the receipt pages of Sales › Receipts.
export function useSharePdf(pdf: UseQueryResult<Blob>, fileName: string) {
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<ScreenProblem | null>(null);
  // The blob URLs handed to a new tab: kept while the screen is open (the tab may still be reading one),
  // revoked when it leaves.
  const opened = useRef<string[]>([]);
  useEffect(() => {
    const urls = opened.current;
    return () => {
      for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    };
  }, []);
  const share = () => {
    setProblem(null);
    if (pdf.data === undefined) {
      setAsked(true);
      void pdf.refetch();
      return;
    }
    // Nothing is awaited before the share sheet or the new tab opens (see share-receipt.ts).
    shareReceiptPdf(pdf.data, fileName, navigator, (url) => {
      opened.current.push(url);
      window.open(url, '_blank', 'noopener');
    }).catch((error: unknown) => setProblem(screenProblem(error)));
  };
  const failed = asked && pdf.isError && !pdf.isFetching ? screenProblem(pdf.error) : null;
  return { sharing: pdf.isFetching, problem: problem ?? failed, share };
}
