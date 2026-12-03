'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import {
  type Leave,
  LeaveLimits,
  LeaveStatus,
  type LeaveAffectedBooking,
  formatDate,
  formatTime,
  localized,
  type Problem,
} from '@point/shared';
import {
  Button,
  DataText,
  DateText,
  Drawer,
  ErrorState,
  FormAlert,
  FormField,
  ReasonDialog,
  Skeleton,
  StatusBadge,
  TextInput,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useLeaveAccess } from '../../lib/leave/access';
import { leaveDrawerKey } from '../../lib/leave/address';
import { useLeaveText } from '../../lib/leave/format';
import {
  useAffectedBookings,
  useApproveLeave,
  useLeave,
  useRejectLeave,
} from '../../lib/leave/queries';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';

// The leave drawer (add-leave-requests spec "The leave drawer shows the affected bookings and the actions
// the user may take" · AD-LV-02 · AD-LIST-03 / 04 · AD-RSN-01 · AD-CONF-02 · D-BKG-19 · design D10), at
// `?drawer=leave:<id>`: the employee, type, dates and status, the reason, the decision note and when it
// was requested / decided / cancelled, and — for a PENDING or APPROVED leave — the bookings that fall
// inside it, each a link to its page (they are not cancelled; the approver reschedules them there).
// Each action is shown by the rule the API applies (`useLeaveAccess().actions`): **Edit**, **Cancel
// leave**, **Approve** (with an optional note) and **Reject** (the note is required). A refusal stays in
// the drawer; the leave and its bookings load again after every own write.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

export interface LeaveDrawerProps {
  readonly id: string;
  readonly onClose: () => void;
  readonly onEdit: (leave: Leave) => void;
  readonly onCancel: (leave: Leave) => void;
  /**
   * The address already named this drawer when the screen loaded (a notification link): no history entry
   * was added for it, so closing it takes `?drawer=` out of the address itself.
   */
  readonly fromAddress?: boolean;
}

export function LeaveDrawer({
  id,
  onClose,
  onEdit,
  onCancel,
  fromAddress = false,
}: LeaveDrawerProps) {
  const tNav = useTranslations('team.nav');
  const text = useLeaveText();
  const leave = useLeave(id);
  // The drawer closes first — its `?drawer=` entry leaves the history — and then the screen goes on
  // (closes it for good, or hands the leave to the form).
  const [open, setOpen] = useState(true);
  const [then, setThen] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!open) then?.();
  }, [open, then]);
  const finish = (next: () => void) => {
    if (fromAddress) {
      const params = new URLSearchParams(window.location.search);
      params.delete('drawer');
      const rest = params.toString();
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${rest === '' ? '' : `?${rest}`}${window.location.hash}`,
      );
    }
    setThen(() => next);
    setOpen(false);
  };
  const title = leave.data === undefined ? tNav('leave') : text.employeeName(leave.data);
  let body;
  if (leave.data === undefined && leave.isError) {
    const { code, request_id } = screenProblem(leave.error);
    body = (
      <MainQueryState error={leave.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => leave.refetch()}
        />
      </MainQueryState>
    );
  } else if (leave.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else {
    body = (
      <LeaveDetail
        leave={leave.data}
        onEdit={(stored) => finish(() => onEdit(stored))}
        onCancel={onCancel}
      />
    );
  }
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => (next ? undefined : finish(onClose))}
      title={title}
      urlKey={leaveDrawerKey(id)}
    >
      <div className="grid gap-6" data-testid="leave-drawer">
        {body}
      </div>
    </Drawer>
  );
}

function LeaveDetail({
  leave,
  onEdit,
  onCancel,
}: Readonly<{
  leave: Leave;
  onEdit: (leave: Leave) => void;
  onCancel: (leave: Leave) => void;
}>) {
  const t = useTranslations('leave');
  const text = useLeaveText();
  const access = useLeaveAccess();
  const actions = access.actions(leave);
  const approve = useApproveLeave(leave.id);
  const reject = useRejectLeave(leave.id);
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const covers = leave.status === LeaveStatus.PENDING || leave.status === LeaveStatus.APPROVED;

  const doApprove = async () => {
    setAlert(null);
    try {
      await approve.mutateAsync(note.trim() === '' ? {} : { decision_note: note.trim() });
      setNote('');
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  return (
    <>
      {alert === null ? null : <FormAlert problem={alert} data-testid="leave-drawer-alert" />}
      <section className="grid gap-2" data-testid="leave-summary">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">
            <DataText>{text.typeName(leave)}</DataText>
          </span>
          <StatusBadge table="leaves" code={leave.status} />
        </div>
        <p>
          {text.dates(leave)} · {text.portion(leave.day_portion)}
        </p>
        {leave.reason === null ? null : (
          <Detail label={t('field.reason')} testId="leave-reason">
            <DataText>{leave.reason}</DataText>
          </Detail>
        )}
        {leave.decision_note === null ? null : (
          <Detail label={t('field.decisionNote')} testId="leave-decision-note">
            <DataText>{leave.decision_note}</DataText>
          </Detail>
        )}
        <Detail label={t('drawer.requested')}>
          <DateText value={leave.created_at} mode="datetime" />
        </Detail>
        {leave.decided_at === null ? null : (
          <Detail label={t('drawer.decided')}>
            <DateText value={leave.decided_at} mode="datetime" />
          </Detail>
        )}
        {leave.cancelled_at === null ? null : (
          <Detail label={t('drawer.cancelled')}>
            <DateText value={leave.cancelled_at} mode="datetime" />
          </Detail>
        )}
      </section>

      {covers ? <AffectedBookings leave={leave} /> : null}

      {actions.approve || actions.reject ? (
        <section className="grid gap-3" data-testid="leave-decision">
          {actions.approve ? (
            <FormField label={t('field.decisionNote')}>
              {(control) => (
                <TextInput
                  {...control}
                  multiline
                  maxLength={LeaveLimits.NOTE_MAX}
                  value={note}
                  onChange={setNote}
                />
              )}
            </FormField>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {actions.approve ? (
              <Button
                variant="primary"
                loading={approve.isPending}
                onClick={doApprove}
                data-testid="leave-approve"
              >
                {t('action.approve')}
              </Button>
            ) : null}
            {actions.reject ? (
              <Button
                variant="destructive"
                onClick={() => {
                  setAlert(null);
                  setRejecting(true);
                }}
                data-testid="leave-reject"
              >
                {t('action.reject')}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {actions.edit || actions.cancel ? (
        <section className="flex flex-wrap gap-2" data-testid="leave-own-actions">
          {actions.edit ? (
            <Button onClick={() => onEdit(leave)} data-testid="leave-edit">
              {t('action.edit')}
            </Button>
          ) : null}
          {actions.cancel ? (
            <Button
              variant="destructive"
              onClick={() => onCancel(leave)}
              data-testid="leave-cancel"
            >
              {t('action.cancel')}
            </Button>
          ) : null}
        </section>
      ) : null}

      <RejectDialog
        open={rejecting}
        leave={leave}
        onClose={() => setRejecting(false)}
        onRefused={setAlert}
        onReject={(decisionNote) => reject.mutateAsync({ decision_note: decisionNote })}
      />
    </>
  );
}

function Detail({
  label,
  children,
  testId,
}: Readonly<{ label: string; children: React.ReactNode; testId?: string }>) {
  return (
    <p
      className="grid gap-0.5 text-sm"
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </p>
  );
}

/** **Reject** → the note is required (AD-RSN-01): the dialog keeps it open until one is typed. */
function RejectDialog({
  open,
  leave,
  onClose,
  onRefused,
  onReject,
}: Readonly<{
  open: boolean;
  leave: Leave;
  onClose: () => void;
  onRefused: (problem: Refusal) => void;
  onReject: (decisionNote: string) => Promise<unknown>;
}>) {
  const t = useTranslations('leave');
  const text = useLeaveText();
  return (
    <ReasonDialog
      open={open}
      destructive
      title={t('reject.title')}
      consequence={t('reject.consequence', {
        name: text.employeeName(leave),
        dates: text.dates(leave),
      })}
      source={{ type: 'free' }}
      note="required"
      noteLabel={t('field.decisionNote')}
      noteMaxLength={LeaveLimits.NOTE_MAX}
      confirmLabel={t('action.reject')}
      onCancel={onClose}
      onConfirm={async ({ note }) => {
        try {
          await onReject(note ?? '');
        } catch (error) {
          onRefused(refusalOf(error));
        }
        onClose();
      }}
    />
  );
}

/** P2.LV.09 — "10:00 AM · Ma Su · Point 3.0", each a link to the booking page; not cancelled (D-BKG-19). */
function AffectedBookings({ leave }: Readonly<{ leave: Leave }>) {
  const t = useTranslations('leave');
  const text = useLeaveText();
  const me = useMe().data;
  const bookings = useAffectedBookings(leave.id);
  const manyDays = leave.start_date !== leave.end_date;
  const branchName = (branchId: string) => {
    const branch = me?.branches_in_scope.find((item) => item.id === branchId);
    return branch === undefined ? null : localized(branch, 'name', text.locale);
  };
  const line = (booking: LeaveAffectedBooking) =>
    [
      manyDays ? `${formatDate(booking.starts_at, { locale: text.locale })} ` : '',
      formatTime(booking.starts_at, { locale: text.locale }),
    ].join('');
  return (
    <section className="grid gap-2" data-testid="leave-bookings">
      <h3 className="font-semibold">{t('drawer.bookings')}</h3>
      {bookings.data === undefined ? (
        bookings.isError ? (
          <ErrorState
            problem={{ code: screenProblem(bookings.error).code }}
            onRetry={() => bookings.refetch()}
          />
        ) : (
          <Skeleton shape="text" count={2} />
        )
      ) : bookings.data.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="leave-no-bookings">
          {t('drawer.noBookings')}
        </p>
      ) : (
        <>
          <ul className="grid divide-y divide-border rounded-md border border-border">
            {bookings.data.map((booking) => {
              const branch = branchName(booking.branch_id);
              return (
                <li key={booking.booking_id}>
                  <Link
                    href={`/bookings/${booking.booking_id}`}
                    data-testid={`leave-affected-${booking.booking_id}`}
                    className="flex min-h-12 items-center px-3 hover:bg-muted"
                  >
                    {line(booking)}
                    {' · '}
                    <DataText>{booking.customer_name}</DataText>
                    {branch === null ? null : (
                      <>
                        {' · '}
                        <DataText>{branch}</DataText>
                      </>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-muted-foreground">{t('drawer.bookingsHint')}</p>
        </>
      )}
    </section>
  );
}
