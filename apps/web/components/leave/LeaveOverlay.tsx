'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import type { Leave } from '@point/shared';

import { fetchLeave } from '../../lib/leave/queries';
import { leaveKeys } from '../../lib/leave/leave.keys';
import { LeaveCancelDialog } from './LeaveCancelDialog';
import { LeaveDrawer } from './LeaveDrawer';
import { LeaveRequestForm } from './LeaveRequestForm';

// What a leave screen opens over its list (add-leave-requests design D10): the drawer of one leave
// (`?drawer=leave:<id>`), the request form (new, for someone, or editing a PENDING leave) and the cancel
// dialog. One overlay at a time: **Edit** in the drawer closes it and opens the form; a cancel opens its
// dialog over the drawer it was pressed in. Used by *My leave* and *Team › Leave*.

type Overlay =
  | { readonly kind: 'drawer'; readonly id: string; readonly fromAddress: boolean }
  | { readonly kind: 'form'; readonly leave?: Leave; readonly onBehalf?: boolean };

export interface LeaveOverlay {
  /** Put this next to the list. */
  readonly element: ReactNode;
  readonly openLeave: (id: string) => void;
  readonly request: (onBehalf: boolean) => void;
  readonly edit: (leave: Leave) => void;
  readonly cancel: (leave: Leave) => void;
}

export function useLeaveOverlay(initialId: string | null): LeaveOverlay {
  const client = useQueryClient();
  const [overlay, setOverlay] = useState<Overlay | null>(
    initialId === null ? null : { kind: 'drawer', id: initialId, fromAddress: true },
  );
  const [cancelling, setCancelling] = useState<Leave | null>(null);
  const close = () => setOverlay(null);
  const element = (
    <>
      {overlay?.kind === 'drawer' ? (
        <LeaveDrawer
          id={overlay.id}
          fromAddress={overlay.fromAddress}
          onClose={close}
          onEdit={(leave) => setOverlay({ kind: 'form', leave })}
          onCancel={setCancelling}
        />
      ) : null}
      {overlay?.kind === 'form' ? (
        <LeaveRequestForm
          {...(overlay.leave === undefined ? {} : { leave: overlay.leave })}
          {...(overlay.onBehalf === true ? { onBehalf: true } : {})}
          onClose={close}
          onReload={async () => {
            if (overlay.leave === undefined) return undefined;
            const fresh = await fetchLeave(overlay.leave.id);
            client.setQueryData(leaveKeys.detail(fresh.id), fresh);
            return fresh;
          }}
        />
      ) : null}
      {cancelling === null ? null : (
        <LeaveCancelDialog leave={cancelling} onClose={() => setCancelling(null)} />
      )}
    </>
  );
  return {
    element,
    openLeave: (id) => setOverlay({ kind: 'drawer', id, fromAddress: false }),
    request: (onBehalf) => setOverlay({ kind: 'form', ...(onBehalf ? { onBehalf } : {}) }),
    edit: (leave) => setOverlay({ kind: 'form', leave }),
    cancel: setCancelling,
  };
}
