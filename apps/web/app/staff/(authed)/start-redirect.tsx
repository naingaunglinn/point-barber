'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

import { useHomeVariant } from '../../../lib/dashboard/access';

// `/` opens Home for a user who holds a tile code and Today for everyone else (add-dashboards owner DS1 ★ · AD-NAV-01 ·
// AD-NAV-03; before this change it was always Today — add-walkin-visit-checkout task 10.1). The grants are known only to
// the signed-in area, so the choice is made here and not on the server. The query is kept: `/?branch=B3` opens
// `/home?branch=B3` or `/today?branch=B3`.
export function StartRedirect() {
  const router = useRouter();
  const search = useSearchParams().toString();
  const target = useHomeVariant() === 'overview' ? '/home' : '/today';
  useEffect(() => {
    router.replace(search === '' ? target : `${target}?${search}`);
  }, [router, search, target]);
  return null;
}
