import { Suspense } from 'react';

import { EmployeesScreen } from './employees-screen';

// /employees — Team › Employees, the employee list (add-employee-management design D12). The screen reads its
// filters from the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function EmployeesPage() {
  return (
    <Suspense>
      <EmployeesScreen />
    </Suspense>
  );
}
