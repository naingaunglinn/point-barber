'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type Leave, LeaveLimits, type Problem } from '@point/shared';
import { FormAlert, ReasonDialog } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useLeaveText } from '../../lib/leave/format';
import { useCancelLeave } from '../../lib/leave/queries';

// "Cancel leave" (add-leave-requests spec "Who may cancel a leave depends on its status" · AD-RSN-01 ·
// AD-CONF-02 · design D10): the consequence in words — the time can be booked again and a cancellation is
// final — an optional note (audit only) and the verb on the button. A refusal (403, 422 `leave_not_pending`,
// 423 `payroll_finalized`) stays in the dialog with the note kept.

type Refusal = Pick<Problem, 'code' | 'request_id'>;

export function LeaveCancelDialog({
  leave,
  onClose,
}: Readonly<{ leave: Leave; onClose: () => void }>) {
  const t = useTranslations('leave');
  const text = useLeaveText();
  const cancel = useCancelLeave(leave.id);
  const [alert, setAlert] = useState<Refusal | null>(null);
  return (
    <ReasonDialog
      open
      destructive
      title={t('cancel.title')}
      consequence={t('cancel.consequence', {
        name: text.employeeName(leave),
        dates: text.dates(leave),
      })}
      source={{ type: 'free' }}
      note="optional"
      noteLabel={t('field.decisionNote')}
      noteMaxLength={LeaveLimits.NOTE_MAX}
      confirmLabel={t('action.cancel')}
      keepLabel={t('cancel.keep')}
      alert={
        alert === null ? undefined : <FormAlert problem={alert} data-testid="leave-cancel-alert" />
      }
      onCancel={onClose}
      onConfirm={async ({ note }) => {
        setAlert(null);
        try {
          await cancel.mutateAsync(note === null || note === undefined ? {} : { note });
          onClose();
        } catch (error) {
          setAlert(
            error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' },
          );
        }
      }}
    />
  );
}
