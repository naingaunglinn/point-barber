'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type Leave, type Problem } from '@point/shared';
import { ApprovalCard, ErrorState, FormAlert } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useLeaveText } from '../../lib/leave/format';
import { useLeaveInbox } from '../../lib/leave/inbox';
import { useApproveLeave, useRejectLeave } from '../../lib/leave/queries';
import { screenProblem } from '../../lib/pos/problem';

// The list of the *Leave* tab (add-leave-requests spec "Pending leaves appear in the approvals inbox" ·
// AD-NTF-04 · AD-RSN-01 · design D10): one `ApprovalCard` per pending leave with **Approve** and **Reject**
// in place — the same two calls as the drawer (P2.LV.07 / 08). The note of a rejection is required: an empty
// one is refused here, as the field error `required`, and never reaches the API. A refusal of the API
// (`leave_not_pending`, `self_approval`, `payroll_finalized`, a stale list) shows under the card; the lists
// load again after every write, so the card of a leave someone else decided goes away. No branch is shown: the
// leave carries none (design D10).

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const REQUIRED: Refusal = { code: 'required', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

function LeaveInboxCard({ leave }: Readonly<{ leave: Leave }>) {
  const t = useTranslations('leave');
  const text = useLeaveText();
  const approve = useApproveLeave(leave.id);
  const reject = useRejectLeave(leave.id);
  const [alert, setAlert] = useState<Refusal | null>(null);
  return (
    <li className="grid gap-2" data-testid={`inbox-leave-${leave.id}`}>
      <ApprovalCard
        title={text.typeName(leave)}
        requester={{ name: text.employeeName(leave) }}
        branch=""
        facts={[
          { label: t('field.dates'), value: text.dates(leave) },
          { label: t('field.portion'), value: text.portion(leave.day_portion) },
        ]}
        reason={leave.reason ?? ''}
        requestedAt={leave.created_at}
        canDecide
        onApprove={async () => {
          setAlert(null);
          try {
            await approve.mutateAsync({});
          } catch (error) {
            setAlert(refusalOf(error));
          }
        }}
        onReject={async (note) => {
          setAlert(null);
          if (note === '') {
            setAlert(REQUIRED);
            return;
          }
          try {
            await reject.mutateAsync({ decision_note: note });
          } catch (error) {
            setAlert(refusalOf(error));
          }
        }}
      />
      {alert === null ? null : (
        <FormAlert problem={alert} data-testid={`inbox-leave-alert-${leave.id}`} />
      )}
    </li>
  );
}

export function LeaveInboxList() {
  const query = useLeaveInbox();
  if (query.data === undefined) {
    if (!query.isError) return null;
    return <ErrorState problem={screenProblem(query.error)} onRetry={() => void query.refetch()} />;
  }
  return (
    <ul className="grid gap-3" data-testid="inbox-leave-list">
      {query.data.map((leave) => (
        <LeaveInboxCard key={leave.id} leave={leave} />
      ))}
    </ul>
  );
}
