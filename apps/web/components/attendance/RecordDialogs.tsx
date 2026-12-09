'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type AttendanceRecord, type Problem, ErrorCode } from '@point/shared';
import { FormAlert, ReasonDialog } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  useCorrectRecord,
  useManualClockOut,
  useVoidRecord,
} from '../../lib/attendance/records-queries';
import { LateEntryTimeField } from '../pos/LateEntryTimeField';

// The three dialogs of a record (add-attendance-records spec "A forgotten clock-out is closed by hand" · "A
// correction changes times only, with a reason" · "A wrong record is voided, never deleted" · AD-RSN-01 /
// 02 · AD-CONF-01 · AD-ATT-04 · design D10): each is the shared `ReasonDialog` with its consequence in words
// and the verb on the button; the reason is required (400 `reason_required` is also shown inside the dialog).
// A refusal (409, 422, 423) stays in the dialog, the reason and the times kept; a 423 `payroll_finalized`
// is also told to the drawer, which shows the lock banner.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export interface RecordDialogProps {
  readonly record: AttendanceRecord;
  readonly onClose: () => void;
  /** A write answered 423 `payroll_finalized` with its `period`. */
  readonly onLocked: (period: { readonly start: string; readonly end: string } | null) => void;
}

function useRefusal(onLocked: RecordDialogProps['onLocked']) {
  const [alert, setAlert] = useState<Refusal | null>(null);
  const refuse = (error: unknown) => {
    if (!(error instanceof ApiProblem)) {
      setAlert(NO_ANSWER);
      return;
    }
    setAlert(error.problem);
    if (error.problem.code === ErrorCode.PAYROLL_FINALIZED) {
      const period = error.problem.context?.['period'];
      const [start, end] =
        typeof period === 'object' && period !== null && 'start' in period && 'end' in period
          ? [period.start, period.end]
          : [null, null];
      onLocked(typeof start === 'string' && typeof end === 'string' ? { start, end } : null);
    }
  };
  return {
    alert:
      alert === null ? undefined : (
        <FormAlert problem={alert} data-testid="attendance-dialog-alert" />
      ),
    clear: () => setAlert(null),
    refuse,
  };
}

const nameOf = (record: AttendanceRecord): string => record.employee.display_name;

/** P5.ATR.04 — close an open record at the time given, with a required reason. */
export function ClockOutDialog({ record, onClose, onLocked }: RecordDialogProps) {
  const t = useTranslations('attendance');
  const tError = useTranslations('error');
  const write = useManualClockOut(record.id);
  const { alert, clear, refuse } = useRefusal(onLocked);
  const [at, setAt] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  return (
    <ReasonDialog
      open
      title={t('record.clockOut')}
      consequence={t('record.clockOutConsequence', { name: nameOf(record) })}
      source={{ type: 'free' }}
      note="required"
      noteLabel={t('field.reason')}
      confirmLabel={t('record.clockOut')}
      alert={alert}
      onCancel={onClose}
      onConfirm={async ({ note }) => {
        clear();
        if (at === null) {
          setMissing(true);
          return undefined;
        }
        try {
          await write.mutateAsync({ clock_out_at: at, reason: note ?? '' });
          onClose();
        } catch (error) {
          refuse(error);
        }
        return undefined;
      }}
    >
      <LateEntryTimeField
        label={t('field.clockOut')}
        initial={null}
        onChange={(next) => {
          setAt(next);
          setMissing(false);
        }}
        {...(missing ? { error: tError('required') } : {})}
        data-testid="attendance-clock-out-at"
      />
    </ReasonDialog>
  );
}

/** P5.ATR.05 — change the times of a closed record; the open record is never closed by a correction. */
export function CorrectDialog({ record, onClose, onLocked }: RecordDialogProps) {
  const t = useTranslations('attendance');
  const write = useCorrectRecord(record.id);
  const { alert, clear, refuse } = useRefusal(onLocked);
  const [clockIn, setClockIn] = useState<string | null>(record.clock_in_at);
  const [clockOut, setClockOut] = useState<string | null>(record.clock_out_at);
  return (
    <ReasonDialog
      open
      title={t('record.correct')}
      consequence={t('record.correctConsequence', { name: nameOf(record) })}
      source={{ type: 'free' }}
      note="required"
      noteLabel={t('field.reason')}
      confirmLabel={t('record.correct')}
      alert={alert}
      onCancel={onClose}
      onConfirm={async ({ note }) => {
        clear();
        const changedIn = clockIn !== null && clockIn !== record.clock_in_at;
        const changedOut = clockOut !== null && clockOut !== record.clock_out_at;
        try {
          await write.mutateAsync({
            ...(changedIn ? { clock_in_at: clockIn } : {}),
            ...(changedOut ? { clock_out_at: clockOut } : {}),
            correction_reason: note ?? '',
            expected_updated_at: record.updated_at,
          });
          onClose();
        } catch (error) {
          refuse(error);
        }
        return undefined;
      }}
    >
      <LateEntryTimeField
        label={t('field.clockIn')}
        initial={record.clock_in_at}
        onChange={setClockIn}
        data-testid="attendance-correct-in"
      />
      <LateEntryTimeField
        label={t('field.clockOut')}
        initial={record.clock_out_at}
        onChange={setClockOut}
        data-testid="attendance-correct-out"
      />
    </ReasonDialog>
  );
}

/** P5.ATR.06 — void: the record stays in the history and no longer counts. */
export function VoidDialog({ record, onClose, onLocked }: RecordDialogProps) {
  const t = useTranslations('attendance');
  const write = useVoidRecord(record.id);
  const { alert, clear, refuse } = useRefusal(onLocked);
  return (
    <ReasonDialog
      open
      destructive
      title={t('record.void')}
      consequence={t('record.voidConfirm')}
      source={{ type: 'free' }}
      note="required"
      noteLabel={t('field.reason')}
      confirmLabel={t('record.void')}
      alert={alert}
      onCancel={onClose}
      onConfirm={async ({ note }) => {
        clear();
        try {
          await write.mutateAsync({ void_reason: note ?? '' });
          onClose();
        } catch (error) {
          refuse(error);
        }
        return undefined;
      }}
    />
  );
}
