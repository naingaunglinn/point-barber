'use client';

import { useEffect } from 'react';

import { Skeleton, useGuardedRouter } from '@point/ui';

import { leaveDrawerKey } from '../../../../../lib/leave/address';
import { useHasLeaveCode } from '../../../../../lib/leave/access';

// /leave/<id> (add-leave-requests design D10 · AD-NAV-06): a user holding a `leave.*` code lands on the
// drawer of Team › Leave, every other employee on the drawer of My leave. Replaces the entry in the history,
// so Back leaves the redirect behind.

export function LeaveRedirect({ id }: Readonly<{ id: string }>) {
  const router = useGuardedRouter();
  const team = useHasLeaveCode();
  useEffect(() => {
    const page = team ? '/team/leave' : '/me/leave';
    router.replace(`${page}?drawer=${leaveDrawerKey(id)}`);
  }, [router, team, id]);
  return <Skeleton shape="text" count={2} />;
}
