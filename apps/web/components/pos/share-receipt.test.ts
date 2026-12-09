import { describe, expect, it, vi } from 'vitest';

import type { ShellBridge } from '@point/shared';

import { shareReceiptPdf } from './share-receipt';

// add-android-shell task 4.6 (owner AS-B = A · design D11): inside the Android app "View / share PDF" goes to
// the shell's share sheet first; the Web Share branch and the new tab stay for every browser.
const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
const shellOf = (shareFile: ShellBridge['shareFile'], files = true): ShellBridge => ({
  capabilities: () => ({
    print: { bluetooth: true },
    client: 'android-shell',
    ...(files ? { share: { files: true } } : {}),
  }),
  print: () => Promise.resolve(),
  openExternal: () => Promise.resolve(),
  onDeepLink: () => () => undefined,
  ...(shareFile === undefined ? {} : { shareFile }),
});

describe('shareReceiptPdf in the Android app', () => {
  it('Scenario: the shell shares the file — the Web Share sheet and the new tab are not used', async () => {
    const shareFile = vi.fn<NonNullable<ShellBridge['shareFile']>>().mockResolvedValue(undefined);
    const share = vi.fn();
    const open = vi.fn();
    const outcome = await shareReceiptPdf(
      pdf,
      'B3-2026-OCT-00001.pdf',
      { canShare: () => true, share },
      open,
      shellOf(shareFile),
    );
    expect(outcome).toBe('shared');
    expect(shareFile).toHaveBeenCalledWith({
      name: 'B3-2026-OCT-00001.pdf',
      mime: 'application/pdf',
      data: pdf,
    });
    expect(share).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('Scenario: closing the share sheet is not an error', async () => {
    const shareFile = vi
      .fn<NonNullable<ShellBridge['shareFile']>>()
      .mockRejectedValue(new Error('Share canceled'));
    expect(await shareReceiptPdf(pdf, 'a.pdf', {}, vi.fn(), shellOf(shareFile))).toBe('cancelled');
  });

  it('Scenario: any other failure is reported', async () => {
    const shareFile = vi
      .fn<NonNullable<ShellBridge['shareFile']>>()
      .mockRejectedValue(new Error('disk full'));
    await expect(shareReceiptPdf(pdf, 'a.pdf', {}, vi.fn(), shellOf(shareFile))).rejects.toThrow(
      'disk full',
    );
  });

  it('Scenario: a shell without file sharing leaves the browser path alone', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    const open = vi.fn();
    const outcome = await shareReceiptPdf(pdf, 'a.pdf', {}, open, shellOf(undefined, false));
    expect(outcome).toBe('opened');
    expect(open).toHaveBeenCalledWith('blob:x');
  });
});
