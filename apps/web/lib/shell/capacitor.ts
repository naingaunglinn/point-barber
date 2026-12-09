// What the page may read of Capacitor's injected runtime. Inside the Android app the native layer puts
// `window.Capacitor` into the hosted page; in a browser it is absent. The web bundle carries no
// Capacitor package (add-android-shell design D5): the plug-ins are reached through this one global.

export interface CapacitorHandle {
  remove(): Promise<void>;
}

export interface CapacitorPlugins {
  /** `@capacitor/filesystem` — only `writeFile` into the cache directory is used (receipt PDF to share). */
  readonly Filesystem?: {
    writeFile(options: {
      path: string;
      data: string;
      directory: 'CACHE';
    }): Promise<{ uri: string }>;
  };
  /** `@capacitor/share` — the system share sheet. */
  readonly Share?: { share(options: { title: string; files: string[] }): Promise<unknown> };
  readonly Browser?: { open(options: { url: string }): Promise<void> };
  readonly App?: {
    addListener(
      event: 'appUrlOpen',
      listener: (data: { url: string }) => void,
    ): Promise<CapacitorHandle>;
  };
}

export interface CapacitorRuntime {
  isNativePlatform(): boolean;
  readonly Plugins?: CapacitorPlugins;
}

const isRuntime = (value: unknown): value is CapacitorRuntime =>
  typeof value === 'object' &&
  value !== null &&
  'isNativePlatform' in value &&
  typeof value.isNativePlatform === 'function';

/** The runtime when the page runs inside a Capacitor app; undefined in a browser or on the server. */
export function nativeRuntime(): CapacitorRuntime | undefined {
  // `globalThis` is `window` in a page; on the server there is no `Capacitor` and the answer is undefined.
  const runtime: unknown = Reflect.get(globalThis, 'Capacitor');
  return isRuntime(runtime) && runtime.isNativePlatform() ? runtime : undefined;
}
