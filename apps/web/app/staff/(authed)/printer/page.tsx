import { Suspense } from 'react';

import { PrinterScreen } from './printer-screen';

// /printer — Receipt printer (add-android-shell design D10 · AD-NAV-07). `?then=print:<id>` is the receipt
// that waits for the choice; `useSearchParams` needs the Suspense boundary.
export default function PrinterPage() {
  return (
    <Suspense>
      <PrinterScreen />
    </Suspense>
  );
}
