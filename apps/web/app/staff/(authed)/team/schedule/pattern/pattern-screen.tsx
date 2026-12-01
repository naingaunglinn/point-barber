'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import type { Locale } from '@point/i18n';
import { formatDate, localized, type PatternSet } from '@point/shared';
import {
  ChoiceGroup,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  Switch,
  useFormat,
  useGuardedRouter,
} from '@point/ui';

import { WeeklyPatternEditor } from '../../../../../../components/schedule/WeeklyPatternEditor';
import { useScheduleAccess } from '../../../../../../lib/schedule/access';
import {
  useAssignments,
  useBranchEmployees,
  usePattern,
} from '../../../../../../lib/schedule/queries';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { useBranch } from '../../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../../lib/session/use-me';

// /team/schedule/pattern?branch=&employee= — Team › Schedule › Weekly pattern (add-schedule-patterns spec
// "The weekly pattern editor" · AD-LAY-05 · AD-NAV-04 · AD-FORM-14 · AD-STATE-01 … 04 · design D9 · task 6.2):
// the header holds the branch selector (the branches of the caller's `schedule.*` grants, opening on the
// branch context), the employee combobox (the active employees assigned there), the History switch; the
// editor below holds "From" (tomorrow — owner PT3) and "Until". The address follows the two choices; changing
// one with unsaved edits asks "Discard changes?" first (AD-FORM-08). The entry is hidden — and the page 403 —
// without a `schedule.*` code.

function Failed({
  error,
  onRetry,
}: Readonly<{ error: unknown; onRetry: () => void | Promise<unknown> }>) {
  const { code, request_id } = screenProblem(error);
  return (
    <MainQueryState error={error}>
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={onRetry}
      />
    </MainQueryState>
  );
}

/** Every set of the employee — past, current and scheduled — with its dates (the History switch). */
function History({ sets }: Readonly<{ sets: readonly PatternSet[] }>) {
  const t = useTranslations('schedule.pattern');
  const { locale } = useFormat('PatternHistory');
  return (
    <ul className="grid gap-1 rounded-md border border-border p-3" data-testid="pattern-history">
      {sets.map((set) => (
        <li key={set.effective_from} className="text-sm">
          {t('from')} {formatDate(set.effective_from ?? '', { locale })} · {t('until')}{' '}
          {set.effective_to === null ? t('untilOpen') : formatDate(set.effective_to, { locale })}
        </li>
      ))}
    </ul>
  );
}

export function PatternScreen() {
  const t = useTranslations('schedule.pattern');
  const locale = useLocale() as Locale;
  const access = useScheduleAccess();
  const me = useMe().data;
  const context = useBranch();
  const router = useGuardedRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const historyId = useId();
  const branches = (me?.branches_in_scope ?? []).filter((branch) => access.viewsAt(branch.id));
  const wanted = search.get('branch') ?? context.branchId;
  const [branchId, setBranchId] = useState<string | null>(
    () => branches.find((branch) => branch.id === wanted)?.id ?? branches[0]?.id ?? null,
  );
  const [employeeId, setEmployeeId] = useState<string | null>(search.get('employee'));
  const [history, setHistory] = useState(false);
  const employees = useBranchEmployees(access.any ? branchId : null);
  const pattern = usePattern(access.any ? employeeId : null, history);
  const assignments = useAssignments(access.any ? employeeId : null);

  if (!access.any) return <RefusedPage code="forbidden" />;

  const move = (next: { branch: string | null; employee: string | null }) =>
    router.leave(() => {
      setBranchId(next.branch);
      setEmployeeId(next.employee);
      const query = new URLSearchParams();
      if (next.branch !== null) query.set('branch', next.branch);
      if (next.employee !== null) query.set('employee', next.employee);
      router.replace(`${pathname}?${query.toString()}`);
    });
  const employee = employees.data?.find((item) => item.id === employeeId);
  const employeeName = employee === undefined ? '' : localized(employee, 'name', locale);

  let body;
  if (employeeId === null) {
    body = (
      <EmptyState title={employees.data?.length === 0 ? t('noEmployees') : t('chooseEmployee')} />
    );
  } else if (pattern.data === undefined && pattern.isError) {
    body = <Failed error={pattern.error} onRetry={() => pattern.refetch()} />;
  } else if (assignments.data === undefined && assignments.isError) {
    body = <Failed error={assignments.error} onRetry={() => assignments.refetch()} />;
  } else if (pattern.data === undefined || assignments.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else {
    body = (
      <div className="grid gap-4">
        <WeeklyPatternEditor
          key={employeeId}
          employeeId={employeeId}
          employeeName={employeeName}
          set={pattern.data}
          assignments={assignments.data}
        />
        {history && pattern.data.history !== undefined ? (
          <History sets={pattern.data.history} />
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="pattern-screen">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <div className="grid gap-3 sm:grid-cols-2">
        <ChoiceGroup
          label={t('branch')}
          options={branches.map((branch) => ({
            value: branch.id,
            label: localized(branch, 'name', locale),
            testId: `pattern-branch-${branch.code}`,
          }))}
          value={branchId}
          onChange={(branch) => move({ branch, employee: null })}
          data-testid="pattern-branch"
        />
        {employees.data === undefined && employees.isError ? (
          <Failed error={employees.error} onRetry={() => employees.refetch()} />
        ) : (
          <ChoiceGroup
            label={t('employee')}
            options={(employees.data ?? []).map((item) => ({
              value: item.id,
              label: localized(item, 'name', locale),
              testId: `pattern-employee-${item.employee_code}`,
            }))}
            value={employeeId}
            onChange={(next) => move({ branch: branchId, employee: next })}
            data-testid="pattern-employee"
          />
        )}
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id={historyId}
          checked={history}
          onChange={setHistory}
          aria-label={t('history')}
          data-testid="pattern-history-switch"
        />
        <label htmlFor={historyId} className="text-sm">
          {t('history')}
        </label>
      </div>
      {body}
    </div>
  );
}
