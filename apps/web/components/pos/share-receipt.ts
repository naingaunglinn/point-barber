// "View / share PDF" (AD-POS-13 · AD-RCPT-02 · AD-PWA-02 · add-walkin-visit-checkout task 13.6): the PDF
// fetched as a blob (same origin, session cookie) goes to the Web Share sheet when the device can share
// files, and otherwise opens in a new tab (printing is `PrintReceiptButton`'s). Both need the user's
// gesture — Safari refuses `navigator.share` after an awaited fetch (`NotAllowedError`) and a late
// `window.open` can be blocked without a word — so the caller has the blob already and calls this in the
// tap itself: the share sheet or the tab is opened synchronously, before anything is awaited. The blob URL
// of a new tab is handed to `open`; its owner revokes it when the screen leaves.

import type { ShellBridge } from '@point/shared';

import { getShell } from '../../lib/shell/get-shell';

export interface ShareTarget {
  readonly canShare?: (data: { files: File[] }) => boolean;
  readonly share?: (data: { files: File[]; title?: string }) => Promise<void>;
}

export type ShareOutcome = 'shared' | 'opened' | 'cancelled';

export async function shareReceiptPdf(
  pdf: Blob,
  fileName: string,
  target: ShareTarget = navigator,
  open: (url: string) => void = (url) => window.open(url, '_blank', 'noopener'),
  shell: ShellBridge | null = getShell(),
): Promise<ShareOutcome> {
  // Inside the Android app the shell's own share sheet comes first (owner AS-B = A · design D11).
  if (shell?.shareFile !== undefined && shell.capabilities().share?.files === true) {
    try {
      await shell.shareFile({ name: fileName, mime: 'application/pdf', data: pdf });
      return 'shared';
    } catch (error) {
      // The share plug-in rejects with "Share canceled" when the sheet is closed: nothing to report.
      if (error instanceof Error && /cancel/i.test(error.message)) return 'cancelled';
      throw error;
    }
  }
  const file = new File([pdf], fileName, { type: 'application/pdf' });
  if (target.share !== undefined && target.canShare?.({ files: [file] }) === true) {
    try {
      await target.share({ files: [file], title: fileName });
      return 'shared';
    } catch (error) {
      // The user closed the share sheet: nothing to report.
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      throw error;
    }
  }
  open(URL.createObjectURL(file));
  return 'opened';
}
