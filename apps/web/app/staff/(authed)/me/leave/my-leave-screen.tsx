'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { LeaveList } from '../../../../../components/leave/LeaveList';
import { useLeaveOverlay } from '../../../../../components/leave/LeaveOverlay';
import { leaveInAddress } from '../../../../../lib/leave/address';
import { LEAVE_REALTIME_MAP } from '../../../../../lib/leave/leave-map';
import { useMyLeaves } from '../../../../../lib/leave/queries';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';

// /me/leave — Me › My leave (add-leave-requests spec "My leave and the request form" · AD-LV-01 · AD-LIST-02
// · AD-STATE-01 … 04 · design D10): the signed-in employee's own leaves — those they asked for and those a
// manager asked for them — newest first (P2.LV.02): type, `05/Oct/2026`, the day portion and the status,
// as a table from 768 px and as cards on a phone. **Edit** and **Cancel** only on a PENDING row;
// **Request leave** opens the form. A row opens the drawer. It needs no permission code.

export function MyLeaveScreen() {
  useRealtime(LEAVE_REALTIME_MAP);
  const t = useTranslations('leave');
  const tNav = useTranslations('me.nav');
  const search = useSearchParams();
  const list = useMyLeaves();
  const overlay = useLeaveOverlay(leaveInAddress(search));
  return (
    <div className="grid w-full gap-6" data-testid="my-leave">
      <title>{tNav('leave')}</title>
      <PageHeader
        title={tNav('leave')}
        primary={{
          label: t('list.request'),
          onPress: () => overlay.request(false),
          testId: 'leave-request',
        }}
      />
      <LeaveList
        list={list}
        team={false}
        filtered={false}
        storageKey="me-leave"
        onOpen={overlay.openLeave}
        onEdit={overlay.edit}
        onCancel={overlay.cancel}
      />
      {overlay.element}
    </div>
  );
}
