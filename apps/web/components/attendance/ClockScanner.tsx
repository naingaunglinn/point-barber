'use client';

import dynamic from 'next/dynamic';

// The clock-in scanner, loaded after the page is interactive and never on the server (add-attendance-clock
// design D9 · CG-PERF): the shared `QrScanner` of @point/ui — the browser's `BarcodeDetector`, else the ZXing
// ponyfill whose WebAssembly file the app serves from its own origin — so no second decoder is added.
export const ClockScanner = dynamic(
  () => import('@point/ui').then((module) => ({ default: module.QrScanner })),
  { ssr: false },
);
