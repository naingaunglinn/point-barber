import { Suspense } from 'react';

import { RolesScreen } from './roles-screen';

// /roles — Team › Roles, the role list (add-role-permission-matrix design D9). The screen reads `?archived=1` from
// the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function RolesPage() {
  return (
    <Suspense>
      <RolesScreen />
    </Suspense>
  );
}
