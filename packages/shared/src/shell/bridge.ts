// The one surface through which a staff page reaches the phone or the computer (ADR-003 action item 3 ·
// AD-PWA-02 · API-AUD-02 · add-android-shell design D5). The Android app implements it with Capacitor,
// the Windows app (add-windows-shell) with its own injected object; a browser has none and
// `getShell()` is `null` there. A page never calls a native function by any other way.

export type ShellClient = 'android-shell' | 'windows-shell';

export interface ShellCapabilities {
  /** Receipts can be printed to a Bluetooth printer from here. */
  readonly print: { readonly bluetooth: boolean };
  /** What the `X-Client` header of every API request says (API-AUD-02). */
  readonly client: ShellClient;
  /** `shareFile` works (owner AS-B = A); absent where the page's own download is used. */
  readonly share?: { readonly files: boolean };
}

/** What `shareFile` takes: a `Blob` (the loaded receipt PDF) or anything that reads like one. */
export interface ShareableFile {
  readonly type: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Why a print failed: the printer is off or out of range, the permission was refused, or anything else. */
export type PrintFailureCode = 'not_connected' | 'permission' | 'failed';

/** What `print` rejects with; the page shows its warning and offers *Retry* and *Print later*. */
export class ShellPrintError extends Error {
  constructor(readonly code: PrintFailureCode) {
    super(code);
    this.name = 'ShellPrintError';
  }
}

/** A Bluetooth device the phone has paired, as the receipt printer page lists it. */
export interface BondedPrinter {
  readonly name: string;
  readonly address: string;
}

export interface ShellBridge {
  capabilities(): ShellCapabilities;
  /** `image` is the stored 1-bit PNG of the receipt as base64; the printer is a paired device's address. */
  print(input: {
    readonly image: string;
    readonly printer: { readonly address: string };
  }): Promise<void>;
  /** Opens an `https:` address outside the app (Custom Tabs); any other scheme is refused. */
  openExternal(url: string): Promise<void>;
  /** Calls `handler` with the address of every `point://` link the app is opened by; returns the remover. */
  onDeepLink(handler: (url: string) => void): () => void;
  /**
   * The paired Bluetooth devices, for the *Receipt printer* page (design D10). Asks Android's Nearby-devices
   * permission the first time; rejects with `ShellPrintError('permission')` when it is refused.
   */
  listPrinters?(): Promise<readonly BondedPrinter[]>;
  /** Opens the app's own settings page, where a refused permission can be allowed (`printer.openSettings`). */
  openSettings?(): Promise<void>;
  /** Hands a file (the receipt PDF) to the system's share sheet. */
  shareFile?(input: {
    readonly name: string;
    readonly mime: string;
    readonly data: ShareableFile;
  }): Promise<void>;
}

/** The deep link that ends a system-browser Google sign-in (P1.AUTH.04): the page polls at once on it. */
export const HANDOFF_DEEP_LINK_PREFIX = 'point://auth/handoff';
export const HANDOFF_DEEP_LINK = `${HANDOFF_DEEP_LINK_PREFIX}?done=1`;
