'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';

import { SegmentedControl, SingleSelect, Switch } from '@point/ui';

import type { CalendarView } from '../../lib/calendar/url-state';

// The view switch of the calendar header (add-booking-calendar-views design D2 · AD-CMP-03 · AD-CAL-06): Day,
// Week and List as one segmented control; in the Week view and in the Barber view the employee select; and, with an
// employee chosen, the switch "All branches" that turns the Barber view on (one employee across all branches).

export function ViewSwitch({
  view,
  onView,
  employees,
  employee,
  onEmployee,
  barberView,
  onBarberView,
}: Readonly<{
  view: CalendarView;
  onView: (view: CalendarView) => void;
  /** The pickable employees in `employee_code` order; null while they load. */
  employees: readonly { readonly id: string; readonly name: string }[] | null;
  /** The chosen employee, or null. */
  employee: string | null;
  onEmployee: (id: string) => void;
  barberView: boolean;
  onBarberView: (on: boolean) => void;
}>) {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const switchLabel = useId();
  const choosing = view === 'week' || barberView;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="calendar-view-switch">
      <SegmentedControl
        aria-label={t('title')}
        value={view}
        onChange={onView}
        options={[
          { value: 'day', label: t('view.day'), testId: 'view-day' },
          { value: 'week', label: t('view.week'), testId: 'view-week' },
          { value: 'list', label: t('view.list'), testId: 'view-list' },
        ]}
      />
      {choosing && employees !== null ? (
        <SingleSelect
          label={t('filter.employee')}
          value={employee}
          onChange={onEmployee}
          options={employees.map((entry) => ({
            value: entry.id,
            label: entry.name,
            testId: `employee-${entry.id}`,
          }))}
          data-testid="calendar-employee"
        />
      ) : null}
      {employee !== null && choosing ? (
        <span className="inline-flex items-center gap-2">
          <Switch
            checked={barberView}
            onChange={onBarberView}
            aria-labelledby={switchLabel}
            data-testid="calendar-scope-all"
          />
          <span id={switchLabel} className="text-sm">
            {tCommon('branch.all')}
          </span>
        </span>
      ) : null}
    </div>
  );
}
