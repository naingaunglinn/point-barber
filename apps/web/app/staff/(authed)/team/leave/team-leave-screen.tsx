'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { LeaveStatus } from '@point/shared';
import {
  ALL_BRANCHES,
  ChoiceGroup,
  FilterBar,
  type FilterValue,
  PageHeader,
  filterFromSearch,
  useNow,
} from '@point/ui';
import { todayMmt } from '@point/shared';

import { LeaveList } from '../../../../../components/leave/LeaveList';
import { useLeaveOverlay } from '../../../../../components/leave/LeaveOverlay';
import { useLeaveAccess } from '../../../../../lib/leave/access';
import { leaveInAddress } from '../../../../../lib/leave/address';
import { LEAVE_REALTIME_MAP } from '../../../../../lib/leave/leave-map';
import { useLeaveEmployees, useLeaves } from '../../../../../lib/leave/queries';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { RefusedPage } from '../../../../../lib/session/main-query-state';
import { useBranch } from '../../../../../lib/session/branch';

// /team/leave — Team › Leave (add-leave-requests spec "Team › Leave for holders of a leave code" · AD-LIST-01 ·
// AD-LIST-05 · AD-NAV-02 · AD-STATE-04 · design D10): the leaves of the employees in the user's scope
// (P2.LV.01) — a table from 768 px, cards below. The filters: the status chips (*Pending* on open), the
// employee, a date range, and the branch of the context chip (company-wide with "All branches"); they and
// the drawer are kept in the address. 25 a page. **Request leave for someone** only with `leave.create`.
// Without a leave code the forbidden page, and no request is made.

/** The choice that lifts the employee filter. */
const ALL_EMPLOYEES = 'all';

const STATUS_CODES = [
  LeaveStatus.PENDING,
  LeaveStatus.APPROVED,
  LeaveStatus.REJECTED,
  LeaveStatus.CANCELLED,
];

function Leaves() {
  useRealtime(LEAVE_REALTIME_MAP);
  const t = useTranslations('leave');
  const tNav = useTranslations('team.nav');
  const search = useSearchParams();
  const access = useLeaveAccess();
  const { branchId } = useBranch();
  const today = todayMmt(useNow());
  const [filter, setFilter] = useState<FilterValue>(() => {
    const { status, from, to, preset } = filterFromSearch(new URLSearchParams(search.toString()));
    return {
      status: status ?? [LeaveStatus.PENDING],
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      ...(preset === undefined ? {} : { preset }),
    };
  });
  const [employeeId, setEmployeeId] = useState<string>(() => search.get('employee_id') ?? '');
  // `employee_id` in the address next to the filter bar's own members (AD-LIST-05).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (employeeId === '') params.delete('employee_id');
    else params.set('employee_id', employeeId);
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [employeeId]);
  const branch = branchId === ALL_BRANCHES ? null : branchId;
  const people = useLeaveEmployees(branch, today);
  const list = useLeaves(
    {
      branchId: branch,
      employeeId: employeeId === '' ? null : employeeId,
      status: filter.status ?? [],
      from: filter.from ?? null,
      to: filter.to ?? null,
    },
    access.views,
  );
  const overlay = useLeaveOverlay(leaveInAddress(search));
  const filtered =
    (filter.status ?? []).length > 0 ||
    employeeId !== '' ||
    filter.from !== undefined ||
    filter.to !== undefined;

  return (
    <div className="grid w-full gap-6" data-testid="team-leave">
      <title>{tNav('leave')}</title>
      <PageHeader
        title={tNav('leave')}
        primary={{
          label: t('list.requestFor'),
          allowed: access.creates,
          onPress: () => overlay.request(true),
          testId: 'leave-request',
        }}
        filterBar={
          <div className="flex flex-col gap-3">
            <FilterBar
              value={filter}
              onChange={setFilter}
              presets={['custom']}
              statuses={{ table: 'leaves', codes: STATUS_CODES }}
            />
            <ChoiceGroup
              label={t('field.employee')}
              data-testid="leave-filter-employee"
              options={[
                { value: ALL_EMPLOYEES, label: t('filter.allEmployees') },
                ...(people.data ?? []).map((person) => ({
                  value: person.id,
                  label: person.display_name,
                  testId: `leave-filter-employee-${person.id}`,
                })),
              ]}
              value={employeeId === '' ? ALL_EMPLOYEES : employeeId}
              onChange={(next) => setEmployeeId(next === ALL_EMPLOYEES ? '' : next)}
            />
          </div>
        }
      />
      <LeaveList
        list={list}
        team
        filtered={filtered}
        storageKey="team-leave"
        onOpen={overlay.openLeave}
      />
      {overlay.element}
    </div>
  );
}

/** The page: without a leave code the forbidden page, and no request is made. */
export function TeamLeaveScreen() {
  const access = useLeaveAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <Leaves />;
}
