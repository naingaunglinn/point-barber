'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type EmployeeDto,
  EmployeeStatus,
  type Problem,
  formatDate,
  localized,
  todayMmt,
} from '@point/shared';
import {
  type Action,
  Button,
  DateInput,
  Dialog,
  FormAlert,
  FormField,
  ReasonDialog,
  toast,
  useNow,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { holdsForEmployee } from '../../lib/employees/access';
import { activeBranchIds } from '../../lib/employees/assignments';
import { type FutureBooking, futureBookingsOf } from '../../lib/employees/warnings';
import { useSetEmployeeStatus } from '../../lib/employees/writes';
import { useCan } from '../../lib/session/grants';
import { FutureBookings } from './FutureBookings';

// The status changes of the employee page header (add-employee-management spec "Status changes ask first, show
// the consequence and then list the future bookings" · AD-EMP-03 · AD-RSN-01 · AD-CONF-02 · AD-PERM-02 ·
// D-EMP-04 · P1.EMP.05 · tasks 10.4 / 10.5): for a holder of `employee.delete` in the employee's scope — company
// scope, or a branch that covers one of his active branches — an ACTIVE employee has *Deactivate*, *Resign* and
// *Terminate* behind the header's ⋮ and any other status a visible *Re-activate*; with no code there is nothing.
// A leaving action opens the shared reason dialog: the date *Last day* (default today), the consequence text with
// the person and the date, an optional note of at most 500 characters (the reason, which goes to the audit row)
// and the verb; a 409 `last_admin` stays inside the dialog. After the request the same dialog shows the
// `future_bookings` of the answer, "08/Oct/2026 10:00 AM · Ma Su", and nothing is cancelled — the bookings stay
// where they are (D-BKG-19). Re-activation acts at once, with the toast `employee.toast.reactivated`. The list
// before the confirmation comes with add-booking-list (task 12b.1).

const NOTE_MAX = 500;

/** The leaving actions of the ⋮ menu: the status each one sets, and its label key under `employee.action`. */
const LEAVING = [
  { key: 'deactivate', status: EmployeeStatus.INACTIVE },
  { key: 'resign', status: EmployeeStatus.RESIGNED },
  { key: 'terminate', status: EmployeeStatus.TERMINATED },
] as const;
type Leaving = (typeof LEAVING)[number];

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' };

export interface StatusActions {
  /** The header's secondary actions; the destructive ones go behind its ⋮ menu. */
  readonly actions: readonly Action[];
  /** The dialog of a leaving action. */
  readonly dialog: ReactNode;
  /** A refused re-activation, for the top of the page. */
  readonly alert: ReactNode;
}

export function useStatusActions(employee: EmployeeDto): StatusActions {
  const t = useTranslations('employee');
  const tCommon = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const can = useCan();
  const today = todayMmt(useNow());
  const setStatus = useSetEmployeeStatus(employee.id);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [lastDay, setLastDay] = useState(today);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [listed, setListed] = useState<readonly FutureBooking[] | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);

  const allowed = holdsForEmployee(
    can,
    'employee.delete',
    activeBranchIds(employee.branches, today),
  );
  const active = employee.status === EmployeeStatus.ACTIVE;
  const name = localized(employee, 'name', locale);

  const open = (action: Leaving) => {
    setRefusal(null);
    setLastDay(today);
    setLeaving(action);
  };
  const close = () => {
    setLeaving(null);
    setListed(null);
  };

  const actions: Action[] = !allowed
    ? []
    : active
      ? LEAVING.map((action) => ({
          label: t(`action.${action.key}`),
          destructive: true,
          onPress: () => open(action),
          testId: `employee-status-${action.key}`,
        }))
      : [
          {
            label: t('action.reactivate'),
            testId: 'employee-reactivate',
            onPress: async () => {
              setAlert(null);
              try {
                await setStatus.mutateAsync({ status: EmployeeStatus.ACTIVE });
                toast.success(t('toast.reactivated'));
              } catch (error) {
                setAlert(refusalOf(error));
              }
            },
          },
        ];

  const confirm = async ({ note }: { readonly note?: string | null }) => {
    if (leaving === null) return;
    setRefusal(null);
    try {
      const answer = await setStatus.mutateAsync({
        status: leaving.status,
        effective_date: lastDay,
        ...(note === null || note === undefined ? {} : { reason: note }),
      });
      const bookings = futureBookingsOf(answer.warnings);
      if (bookings.length === 0) close();
      else setListed(bookings);
    } catch (error) {
      setRefusal(refusalOf(error));
    }
  };

  const title = leaving === null ? '' : t(`action.${leaving.key}`);
  let dialog: ReactNode = null;
  if (leaving !== null && listed === null) {
    dialog = (
      <ReasonDialog
        open
        title={title}
        consequence={t('status.consequence', {
          name,
          date: formatDate(lastDay, { locale }),
        })}
        source={{ type: 'free' }}
        note="optional"
        noteMaxLength={NOTE_MAX}
        confirmLabel={title}
        destructive
        alert={refusal === null ? undefined : <FormAlert problem={refusal} />}
        onConfirm={confirm}
        onCancel={close}
      >
        <FormField label={t('status.lastDay')}>
          {(control) => (
            <DateInput
              {...control}
              value={lastDay}
              onChange={(next) => setLastDay(next ?? today)}
            />
          )}
        </FormField>
      </ReasonDialog>
    );
  } else if (leaving !== null) {
    // The request is done: the same dialog lists the bookings that still need another barber.
    dialog = (
      <Dialog
        open
        onOpenChange={(next) => (next ? undefined : close())}
        role="alertdialog"
        title={title}
        footer={
          <Button variant="primary" onClick={close} data-testid="employee-status-done">
            {tCommon('close')}
          </Button>
        }
      >
        <FutureBookings bookings={listed ?? []} />
      </Dialog>
    );
  }
  return {
    actions,
    dialog,
    alert: alert === null ? null : <FormAlert problem={alert} />,
  };
}
