import { Suspense } from 'react';

import { EmployeeScreen } from './employee-screen';

// /employees/[id] — an employee: the header and the tabs (add-employee-management design D12). The tab is in the
// address (`?tab=`), so the screen renders inside a Suspense boundary (Next.js `useSearchParams`).
export default async function EmployeePage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense>
      <EmployeeScreen id={id} />
    </Suspense>
  );
}
