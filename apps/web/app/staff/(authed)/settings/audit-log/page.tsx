import { Suspense } from 'react';

import { AuditLogScreen } from './audit-log-screen';

// /settings/audit-log — Settings › Audit log (add-audit-log-screen design D8). The screen reads its filters and
// the drawer from the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function AuditLogPage() {
  return (
    <Suspense>
      <AuditLogScreen />
    </Suspense>
  );
}
