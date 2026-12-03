'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type BranchAssignment,
  type BusinessDate,
  BranchStatus,
  localized,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  DateInput,
  DateText,
  ErrorState,
  FormAlert,
  FormField,
  Skeleton,
  toast,
  useNow,
} from '@point/ui';

import { holdsForEmployee } from '../../lib/employees/access';
import { activeBranchIds, isOpen, openFirst } from '../../lib/employees/assignments';
import {
  useAssignBranch,
  useEmployeeBranches,
  useEndAssignment,
} from '../../lib/employees/queries';
import type { EmployeeTabProps } from '../../lib/employees/registry';
import { type FutureBooking, futureBookingsOf } from '../../lib/employees/warnings';
import { useBranches } from '../../lib/branches/queries';
import { screenProblem } from '../../lib/pos/problem';
import { useCan } from '../../lib/session/grants';
import { FutureBookings } from './FutureBookings';

// The Branches tab (add-employee-management spec "The Branches tab shows the whole assignment history and adds
// or ends an assignment" · AD-EMP-02 · AD-PERM-02 / 04 · D-EMP-01 · P1.EMP.06 / 07 / 08 · task 10.3): every
// assignment, the open ones first, as "B3 · 01/Sep/2026 – 30/Sep/2026". A holder of `employee.branch_assign`
// sees *Add branch* — a select of the ACTIVE branches the grant covers where the employee has no open
// assignment, and a *From* date defaulting to today — and, on each open row whose branch the grant covers,
// *End* with a *Last day* date (default today). After ending, the `future_bookings` of the answer are listed
// under the row. Without the code the history is text and no control is shown (hide, not disable). The caller's
// scope is decided by the API on every request; the screen only mirrors it.

const CODE = 'employee.branch_assign';
/** Between the first and the last day of a row: "01/Sep/2026 – 30/Sep/2026". */
const RANGE_DASH = ' – ';

function Row({
  assignment,
  today,
  canEnd,
  employeeId,
  bookings,
  onEnded,
}: Readonly<{
  assignment: BranchAssignment;
  today: BusinessDate;
  canEnd: boolean;
  employeeId: string;
  bookings: readonly FutureBooking[];
  onEnded: (assignmentId: string, bookings: readonly FutureBooking[]) => void;
}>) {
  const t = useTranslations('employee');
  const tAction = useTranslations('common.action');
  const [ending, setEnding] = useState(false);
  const [lastDay, setLastDay] = useState<BusinessDate | null>(today);
  const end = useEndAssignment(employeeId);
  const submit = () => {
    if (lastDay === null) return;
    end.mutate(
      { assignmentId: assignment.id, body: { effective_to: lastDay } },
      {
        onSuccess: (answer) => {
          setEnding(false);
          toast.success(t('toast.saved'));
          onEnded(assignment.id, futureBookingsOf(answer.warnings));
        },
      },
    );
  };
  return (
    <li className="grid gap-2 py-3" data-testid={`branch-row-${assignment.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-semibold">{assignment.branch.code}</span>
          {' · '}
          <DateText value={assignment.effective_from} />
          {RANGE_DASH}
          {assignment.effective_to === null ? null : <DateText value={assignment.effective_to} />}
        </span>
        {canEnd && !ending ? (
          <Button
            onClick={() => {
              end.reset();
              setLastDay(today);
              setEnding(true);
            }}
            data-testid={`branch-end-${assignment.id}`}
          >
            {t('branches.end')}
          </Button>
        ) : null}
      </div>
      {ending ? (
        <div className="grid gap-3 sm:max-w-sm">
          <FormField label={t('status.lastDay')}>
            {(control) => (
              <DateInput
                {...control}
                value={lastDay}
                min={assignment.effective_from}
                onChange={setLastDay}
              />
            )}
          </FormField>
          {end.error === null ? null : <FormAlert problem={screenProblem(end.error)} />}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setEnding(false)}>{tAction('cancel')}</Button>
            <Button
              variant="primary"
              onClick={submit}
              data-testid={`branch-end-save-${assignment.id}`}
            >
              {t('branches.end')}
            </Button>
          </div>
        </div>
      ) : null}
      <FutureBookings bookings={bookings} testId={`branch-warnings-${assignment.id}`} />
    </li>
  );
}

function AddBranch({
  employeeId,
  today,
  options,
}: Readonly<{
  employeeId: string;
  today: BusinessDate;
  options: readonly { id: string; label: string }[];
}>) {
  const t = useTranslations('employee');
  const tAction = useTranslations('common.action');
  const [open, setOpen] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState<BusinessDate | null>(today);
  const assign = useAssignBranch(employeeId);
  if (options.length === 0) return null;
  if (!open) {
    return (
      <div>
        <Button
          onClick={() => {
            assign.reset();
            setBranchId(options[0]?.id ?? '');
            setFrom(today);
            setOpen(true);
          }}
          data-testid="branch-add"
        >
          {t('branches.add')}
        </Button>
      </div>
    );
  }
  const submit = () => {
    if (branchId === '') return;
    assign.mutate(
      { branch_id: branchId, ...(from === null ? {} : { effective_from: from }) },
      {
        onSuccess: () => {
          setOpen(false);
          toast.success(t('toast.saved'));
        },
      },
    );
  };
  return (
    <div
      className="grid gap-3 rounded-md border border-border p-3 sm:max-w-sm"
      data-testid="branch-add-form"
    >
      <ChoiceGroup
        label={t('branches.branch')}
        value={branchId === '' ? null : branchId}
        onChange={setBranchId}
        options={options.map((option) => ({
          value: option.id,
          label: option.label,
          testId: `branch-add-option-${option.id}`,
        }))}
        data-testid="branch-add-select"
      />
      <FormField label={t('branches.from')}>
        {(control) => <DateInput {...control} value={from} onChange={setFrom} />}
      </FormField>
      {assign.error === null ? null : <FormAlert problem={screenProblem(assign.error)} />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setOpen(false)}>{tAction('cancel')}</Button>
        <Button variant="primary" onClick={submit} data-testid="branch-add-save">
          {tAction('save')}
        </Button>
      </div>
    </div>
  );
}

export function BranchesTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('employee');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const can = useCan();
  const today = todayMmt(useNow());
  const assignments = useEmployeeBranches(employee.id);
  const branches = useBranches();
  const [warned, setWarned] = useState<Readonly<Record<string, readonly FutureBooking[]>>>({});

  if (assignments.data === undefined) {
    if (assignments.isError) {
      const { code, request_id } = screenProblem(assignments.error);
      return (
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => assignments.refetch()}
        />
      );
    }
    return (
      <div aria-busy="true" data-testid="employee-branches-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  }

  const rows = openFirst(assignments.data);
  const active = activeBranchIds(assignments.data, today);
  // The two locked texts of P1.EMP.07: the grant covers the target branch (the options below) and reaches the
  // employee — company scope, or a branch scope that overlaps his active branches.
  const mayAssign = holdsForEmployee(can, CODE, active);
  const taken = new Set(rows.filter(isOpen).map((row) => row.branch.id));
  const options = !mayAssign
    ? []
    : (branches.data ?? [])
        .filter(
          (branch) =>
            branch.status === BranchStatus.ACTIVE &&
            !taken.has(branch.id) &&
            can(CODE, { branchId: branch.id }),
        )
        .map((branch) => ({ id: branch.id, label: localized(branch, 'name', locale) }));

  return (
    <div className="grid gap-4" data-testid="employee-branches">
      {rows.length === 0 ? (
        <p className="text-muted-foreground" data-testid="employee-branches-empty">
          {t('branches.empty')}
        </p>
      ) : (
        <ul className="grid divide-y divide-border rounded-md border border-border px-3">
          {rows.map((assignment) => (
            <Row
              key={assignment.id}
              assignment={assignment}
              today={today}
              canEnd={isOpen(assignment) && can(CODE, { branchId: assignment.branch.id })}
              employeeId={employee.id}
              bookings={warned[assignment.id] ?? []}
              onEnded={(id, bookings) => setWarned((current) => ({ ...current, [id]: bookings }))}
            />
          ))}
        </ul>
      )}
      <AddBranch employeeId={employee.id} today={today} options={options} />
    </div>
  );
}
