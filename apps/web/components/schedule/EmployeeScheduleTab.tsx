'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import type { Locale } from '@point/i18n';
import { localized } from '@point/shared';
import { ErrorState, Skeleton, Switch } from '@point/ui';

import type { EmployeeTabProps } from '../../lib/employees/registry';
import { screenProblem } from '../../lib/pos/problem';
import { useAssignments, usePattern } from '../../lib/schedule/queries';
import { PatternHistory } from './PatternPanels';
import { WeeklyPatternEditor } from './WeeklyPatternEditor';

// The Schedule tab of the employee page (add-schedule-patterns spec "The weekly pattern editor" · AD-EMP-02 ·
// AD-SCH-01 · AD-PERM-02 · design D9 · tasks 7.1 / 7.2, part B3): the same editor as *Team › Schedule › Weekly
// pattern*, fixed to the employee of the page, with the History switch. Who may see the tab is decided where it
// is registered (`employee-tabs.tsx`: a `schedule.*` code over one of the employee's branches); what the editor
// lets the caller do — save, or read only — it decides itself from `schedule.update` over the branches. The
// answers of the API are the last word: a refused or failed read shows the error state with Retry, inside the tab.

/** A failed read inside the tab: the error state with Retry — no page-level 403 / 404 (the page decided those). */
function TabFailed({
  error,
  onRetry,
}: Readonly<{ error: unknown; onRetry: () => void | Promise<unknown> }>) {
  const { code, request_id } = screenProblem(error);
  return (
    <ErrorState
      problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
      onRetry={onRetry}
    />
  );
}

export function EmployeeScheduleTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('schedule.pattern');
  const locale = useLocale() as Locale;
  const historyId = useId();
  const [history, setHistory] = useState(false);
  const pattern = usePattern(employee.id, history);
  const assignments = useAssignments(employee.id);

  let body;
  if (pattern.data === undefined && pattern.isError) {
    body = <TabFailed error={pattern.error} onRetry={() => pattern.refetch()} />;
  } else if (assignments.data === undefined && assignments.isError) {
    body = <TabFailed error={assignments.error} onRetry={() => assignments.refetch()} />;
  } else if (pattern.data === undefined || assignments.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else {
    body = (
      <div className="grid gap-4">
        <WeeklyPatternEditor
          employeeId={employee.id}
          employeeName={localized(employee, 'name', locale)}
          set={pattern.data}
          assignments={assignments.data}
        />
        {history && pattern.data.history !== undefined ? (
          <PatternHistory sets={pattern.data.history} />
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-4" data-testid="employee-schedule-tab">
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
